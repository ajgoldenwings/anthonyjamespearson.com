import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { counterKeys, QuotaError, QuotaStore } from '../src/quota';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { FakeDb } from './helpers';

const setup = (env: NodeJS.ProcessEnv = {}) => {
  const db = new FakeDb();
  const cfg = loadConfig({ COUNTERS_TABLE: 'c', ...env });
  return { db, q: new QuotaStore(db as unknown as DynamoDBClient, cfg) };
};
const T = new Date('2026-12-07T10:00:30Z');
const kind = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof QuotaError ? e.kind : 'other'));

describe('QuotaStore', () => {
  it('defaults match the spec caps', () => {
    const c = loadConfig({});
    expect([c.dailyUserCap, c.monthlyUserCap, c.minuteUserCap, c.globalDailyCap]).toEqual([20, 200, 3, 512]);
  });
  it('clamps MAX_TOKENS to 512 and derives the global cap from it', () => {
    expect(loadConfig({ MAX_TOKENS: '100000' }).maxTokens).toBe(512);
    expect(loadConfig({ MAX_TOKENS: '100' }).globalDailyCap).toBeGreaterThan(512);
    expect(loadConfig({ GLOBAL_DAILY_CAP: '7' }).globalDailyCap).toBe(7);
  });
  it('refunds each counter once when a later step fails with a non-conditional DynamoDB error (no double refund)', async () => {
    const db = new FakeDb();
    const cfg = loadConfig({ COUNTERS_TABLE: 'c', GLOBAL_DAILY_CAP: '1' });
    const q = new QuotaStore(db as unknown as DynamoDBClient, cfg);
    await q.reserve('other', T); // fills the global counter
    const k = counterKeys('u', T);
    db.counters.set(k.minute, { count: 1 }); // a concurrent turn of the same user already holds one count
    db.counters.set(k.month, { count: 1 });
    const real = db.send.bind(db);
    let failed = false;
    db.send = async (cmd: any) => {
      if (!failed && cmd.input.UpdateExpression.includes('- :one') && cmd.input.Key.pk.S === k.day) {
        failed = true;
        throw new Error('ProvisionedThroughputExceeded');
      }
      return real(cmd);
    };
    expect(await kind(q.reserve('u', T))).toBe('global_cap');
    // minute and month went to 2 and were refunded once, back to 1 (a double refund would leave 0)
    expect(db.counters.get(k.minute)!.count).toBe(1);
    expect(db.counters.get(k.month)!.count).toBe(1);
  });
  it('tells daily from monthly user_quota', async () => {
    const d = setup({ MINUTE_USER_CAP: '100', DAILY_USER_CAP: '1' });
    await d.q.reserve('u', T);
    const daily = await d.q.reserve('u', T).catch((e) => e);
    expect(daily).toMatchObject({ kind: 'user_quota', scope: 'daily' });
    const m = setup({ MINUTE_USER_CAP: '100', MONTHLY_USER_CAP: '1' });
    await m.q.reserve('u', T);
    const monthly = await m.q.reserve('u', T).catch((e) => e);
    expect(monthly).toMatchObject({ kind: 'user_quota', scope: 'monthly' });
    expect(monthly.retryAfterSeconds).toBeGreaterThan(86400);
  });
  it('reports remaining quota', async () => {
    const { q } = setup();
    const r = await q.reserve('u', T);
    expect([r.dailyRemaining, r.monthlyRemaining]).toEqual([19, 199]);
  });
  it('rejects the 21st daily message with user_quota', async () => {
    const { q } = setup({ MINUTE_USER_CAP: '100' });
    for (let i = 0; i < 20; i++) await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('user_quota');
  });
  it('rejects the 4th message in a minute as burst', async () => {
    const { q } = setup();
    for (let i = 0; i < 3; i++) await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('burst');
  });
  it('rejects the monthly overflow', async () => {
    const { q } = setup({ MINUTE_USER_CAP: '100', DAILY_USER_CAP: '100', MONTHLY_USER_CAP: '2' });
    await q.reserve('u', T);
    await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('user_quota');
  });
  it('stops at the global daily cap and gives the user counters back', async () => {
    const { q, db } = setup({ GLOBAL_DAILY_CAP: '2' });
    await q.reserve('a', T);
    await q.reserve('b', T);
    expect(await kind(q.reserve('c', T))).toBe('global_cap');
    expect(db.counters.get('USER#c#DAY#2026-12-07')?.count).toBe(0);
  });
  it('refunds a turn', async () => {
    const { q, db } = setup();
    const r = await q.reserve('u', T);
    await q.refund(r);
    expect(db.counters.get('GLOBAL#2026-12-07')?.count).toBe(0);
  });
  it('allows one request in flight per user', async () => {
    const { q } = setup();
    await q.acquireLock('u', T);
    expect(await kind(q.acquireLock('u', T))).toBe('in_flight');
    await q.releaseLock('u', T);
    await q.acquireLock('u', T);
  });
});
