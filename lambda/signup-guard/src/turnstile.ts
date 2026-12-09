const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileOptions {
  secret: string;
  allowedHostnames: string[];
  /** When set, the action returned by Cloudflare must match. */
  expectedAction?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export type TurnstileResult = { ok: true } | { ok: false; reason: 'failed' | 'hostname' | 'action' | 'unavailable' };

interface SiteverifyResponse {
  success?: boolean;
  hostname?: string;
  action?: string;
}

/** Fails closed: any network error, non-2xx status or malformed body is "unavailable". Never logs the response value or secret. */
export async function verifyTurnstile(response: string, opts: TurnstileOptions): Promise<TurnstileResult> {
  const doFetch = opts.fetchFn ?? fetch;
  let body: SiteverifyResponse;
  try {
    const res = await doFetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: opts.secret, response }).toString(),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
    });
    if (!res.ok) return { ok: false, reason: 'unavailable' };
    body = (await res.json()) as SiteverifyResponse;
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (body.success !== true) return { ok: false, reason: 'failed' };
  if (!body.hostname || !opts.allowedHostnames.includes(body.hostname.toLowerCase())) return { ok: false, reason: 'hostname' };
  if (opts.expectedAction && body.action !== opts.expectedAction) return { ok: false, reason: 'action' };
  return { ok: true };
}
