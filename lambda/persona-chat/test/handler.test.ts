import { beforeEach, describe, expect, it } from 'vitest';
import { clearAuthCache } from '../src/auth';
import { handle } from '../src/handler';
import { event, makeDeps } from './helpers';

beforeEach(clearAuthCache);
const json = (r: { body: string }) => JSON.parse(r.body);

describe('handler', () => {
  it('returns reply, quota and writes one transcript with a 90-day TTL', async () => {
    const { deps, db } = makeDeps();
    const r = await handle(event({ message: 'What does Anthony write about?' }), deps);
    expect(r.statusCode).toBe(200);
    expect(json(r)).toMatchObject({ reply: 'hello there', quota: { dailyRemaining: 19, monthlyRemaining: 199 } });
    expect(db.puts).toHaveLength(1);
    const item = db.puts[0]!;
    expect(item.pk.S).toBe('USER#u1');
    expect(item.personaVersion.S).toBe('v1');
    const ttl = Number(item.expiresAt.N) - Date.now() / 1000;
    expect(ttl).toBeGreaterThan(89 * 86400);
    expect(ttl).toBeLessThan(91 * 86400);
    expect(item.userMessage.S).toBe('What does Anthony write about?');
    expect('email' in item).toBe(false);
  });

  it('403 when email_verified is false, and when it is missing and Cognito says unverified', async () => {
    const { deps } = makeDeps();
    expect((await handle(event({ message: 'hi' }, { sub: 'u1', email_verified: false }), deps)).statusCode).toBe(403);
    const cognito = { send: async () => ({ Username: 'u', UserAttributes: [{ Name: 'email_verified', Value: 'false' }] }) };
    const r = await handle(event({ message: 'hi' }, { sub: 'u1' }), { ...deps, cognito } as any);
    expect(r.statusCode).toBe(403);
    expect(json(r).error).toBe('email_not_verified');
  });

  it('accepts an access token whose email is verified according to Cognito GetUser', async () => {
    const { deps } = makeDeps();
    const cognito = { send: async () => ({ Username: 'u', UserAttributes: [{ Name: 'email_verified', Value: 'true' }] }) };
    expect((await handle(event({ message: 'hi' }, { sub: 'u1' }), { ...deps, cognito } as any)).statusCode).toBe(200);
  });

  it('401 without a sub claim', async () => {
    const { deps } = makeDeps();
    expect((await handle(event({ message: 'hi' }, {}), deps)).statusCode).toBe(401);
  });

  it('400 on invalid input before any quota is spent', async () => {
    const { deps, db } = makeDeps();
    const r = await handle(event({ message: 'x'.repeat(501) }), deps);
    expect(r.statusCode).toBe(400);
    expect(db.counters.size).toBe(0);
  });

  it('429 on the 21st message, 503 on the global cap', async () => {
    const a = makeDeps({ env: { MINUTE_USER_CAP: '100' } });
    for (let i = 0; i < 20; i++) expect((await handle(event({ message: 'hi' }), a.deps)).statusCode).toBe(200);
    const r = await handle(event({ message: 'hi' }), a.deps);
    expect(r.statusCode).toBe(429);
    expect(json(r)).toMatchObject({ error: 'user_quota', kind: 'daily' });
    expect(json(r).retryAfterSeconds).toBeGreaterThan(0);

    const b = makeDeps({ env: { GLOBAL_DAILY_CAP: '1' } });
    await handle(event({ message: 'hi' }), b.deps);
    const g = await handle(event({ message: 'hi' }, { sub: 'u2', email_verified: true }), b.deps);
    expect(g.statusCode).toBe(503);
    expect(json(g).error).toBe('assistant_resting');
  });

  it('truncates long history and sends only the 4 most recent entries to the model', async () => {
    const { deps, calls } = makeDeps();
    const history = ['u0', 'a0', 'u1', 'a1', 'u2', 'a2'].map((t, i) => ({ role: i % 2 ? 'assistant' : 'user', text: i === 5 ? 'y'.repeat(4000) : t }));
    const r = await handle(event({ message: 'hi', history }), deps);
    expect(r.statusCode).toBe(200);
    const msgs = calls[0].messages;
    expect(msgs.map((m: any) => m.content[0].text.slice(0, 2))).toEqual(['u1', 'a1', 'u2', 'yy', 'hi']);
    expect(msgs[3].content[0].text).toHaveLength(1000);
  });

  it('Bedrock failure returns 502, refunds quota and stores no transcript', async () => {
    const { deps, db } = makeDeps();
    const failing = { ...deps, bedrock: { send: async () => { throw new Error('boom'); } } } as any;
    const r = await handle(event({ message: 'hi' }), failing);
    expect(r.statusCode).toBe(502);
    expect(db.counters.get('GLOBAL#' + new Date().toISOString().slice(0, 10))?.count).toBe(0);
    expect(db.puts).toHaveLength(0);
    // lock released: the next call is not 409
    expect((await handle(event({ message: 'hi' }), deps)).statusCode).toBe(200);
  });

  it('Bedrock AccessDenied (budget action) maps to 503 assistant_resting', async () => {
    const { deps } = makeDeps();
    const denied = { ...deps, bedrock: { send: async () => { throw Object.assign(new Error('x'), { name: 'AccessDeniedException' }); } } } as any;
    const r = await handle(event({ message: 'hi' }), denied);
    expect([r.statusCode, json(r).error]).toEqual([503, 'assistant_resting']);
  });

  it('409 when a request is already in flight', async () => {
    const { deps } = makeDeps();
    await deps.quota.acquireLock('u1');
    expect((await handle(event({ message: 'hi' }), deps)).statusCode).toBe(409);
  });

  it('logs metadata only, never message text', async () => {
    const { deps } = makeDeps();
    const lines: string[] = [];
    const orig = console.log;
    console.log = (...a: unknown[]) => void lines.push(a.join(' '));
    try { await handle(event({ message: 'SECRET-MESSAGE-TEXT' }), deps); } finally { console.log = orig; }
    expect(lines.join('\n')).not.toContain('SECRET-MESSAGE-TEXT');
    expect(lines.join('\n')).not.toContain('hello there');
    expect(lines.join('\n')).not.toContain('"u1"');
  });
});
