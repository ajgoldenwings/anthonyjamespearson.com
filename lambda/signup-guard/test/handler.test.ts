import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import { handle, MSG_DISPOSABLE, MSG_FAILED, MSG_MISSING, MSG_UNAVAILABLE } from '../src/handler';

function event(over: Partial<PreSignUpTriggerEvent['request']> = {}, triggerSource = 'PreSignUp_SignUp'): PreSignUpTriggerEvent {
  return {
    triggerSource,
    request: { userAttributes: { email: 'a@example.com' }, validationData: { turnstileToken: 'abc' }, ...over },
    response: {},
  } as unknown as PreSignUpTriggerEvent;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const deps = (fetchFn: () => Promise<Response>) => ({
  getSecret: async () => 's3cret',
  allowedHostnames: ['anthonyjamespearson.com'],
  fetchFn: fetchFn as unknown as typeof fetch,
});
const good = { success: true, hostname: 'anthonyjamespearson.com', action: 'signup' };

describe('signup-guard', () => {
  it('allows a valid response and posts the secret and response', async () => {
    const f = vi.fn(async () => json(good));
    const ev = event();
    expect(await handle(ev, deps(f))).toBe(ev);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const sent = new URLSearchParams(init.body as string);
    expect(sent.get('secret')).toBe('s3cret');
    expect(sent.get('response')).toBe('abc');
    expect(sent.has('remoteip')).toBe(false);
  });

  it('rejects an invalid response', async () => {
    await expect(handle(event(), deps(async () => json({ success: false })))).rejects.toThrow(MSG_FAILED);
  });

  it('rejects a missing response without calling Cloudflare', async () => {
    const f = vi.fn();
    await expect(handle(event({ validationData: {} }), deps(f))).rejects.toThrow(MSG_MISSING);
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects a hostname mismatch', async () => {
    await expect(handle(event(), deps(async () => json({ ...good, hostname: 'evil.example' })))).rejects.toThrow(MSG_FAILED);
  });

  it('rejects an action mismatch', async () => {
    await expect(handle(event(), deps(async () => json({ ...good, action: 'login' })))).rejects.toThrow(MSG_FAILED);
  });

  it('rejects when Cloudflare returns 5xx (fail closed)', async () => {
    await expect(handle(event(), deps(async () => json({}, 503)))).rejects.toThrow(MSG_UNAVAILABLE);
  });

  it('rejects when the network call throws', async () => {
    await expect(
      handle(event(), deps(async () => {
        throw new Error('boom');
      })),
    ).rejects.toThrow(MSG_UNAVAILABLE);
  });

  it('rejects when the secret cannot be read', async () => {
    const d = {
      ...deps(async () => json(good)),
      getSecret: async () => {
        throw new Error('denied');
      },
    };
    await expect(handle(event(), d)).rejects.toThrow(MSG_UNAVAILABLE);
  });

  it('skips the check for admin-created users', async () => {
    const f = vi.fn();
    const ev = event({ validationData: undefined }, 'PreSignUp_AdminCreateUser');
    expect(await handle(ev, deps(f))).toBe(ev);
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects disposable email domains, case-insensitively', async () => {
    const f = vi.fn();
    await expect(handle(event({ userAttributes: { email: 'x@MailInator.com' } }), deps(f))).rejects.toThrow(MSG_DISPOSABLE);
    expect(f).not.toHaveBeenCalled();
  });

  it('does not block gmx.de style providers', async () => {
    await expect(handle(event({ userAttributes: { email: 'x@gmx.de' } }), deps(async () => json(good)))).resolves.toBeDefined();
  });
});
