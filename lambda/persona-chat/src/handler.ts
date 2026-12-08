import { createHash } from 'node:crypto';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { AuthError, resolveIdentity } from './auth';
import { loadConfig, type Config } from './config';
import { createPersonaLoader } from './persona/loader';
import type { PersonaLoader } from './persona/types';
import { buildPrompt } from './prompt';
import { QuotaError, QuotaStore, type Reservation } from './quota';
import { putTranscript } from './transcript';
import { parseRequest, ValidationError } from './validate';

export interface HttpEvent {
  body?: string | null;
  isBase64Encoded?: boolean;
  headers?: Record<string, string | undefined>;
  requestContext?: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } };
}
export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface Deps {
  cfg: Config;
  db: DynamoDBClient;
  bedrock: Pick<BedrockRuntimeClient, 'send'>;
  persona: PersonaLoader;
  quota: QuotaStore;
  cognito?: Parameters<typeof resolveIdentity>[2];
  now?: () => Date;
}

const reply = (statusCode: number, body: unknown, extra: Record<string, string> = {}): HttpResult => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  body: JSON.stringify(body),
});
const err = (statusCode: number, error: string, message: string, extra: object = {}) =>
  reply(statusCode, { error, message, ...extra });

const hash = (sub: string) => createHash('sha256').update(sub).digest('hex').slice(0, 12);
/** Metadata only. Never log message text (spec section 11). */
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

const RESTING = 'Anthony\'s assistant is resting, try tomorrow.';

export async function handle(event: HttpEvent, d: Deps): Promise<HttpResult> {
  const started = Date.now();
  const authz = Object.entries(event.headers ?? {}).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
  const bearer = authz?.replace(/^Bearer\s+/i, '');
  const claims = event.requestContext?.authorizer?.jwt?.claims;

  let sub: string;
  try {
    ({ sub } = await resolveIdentity(claims, bearer, d.cognito));
  } catch (e) {
    if (e instanceof AuthError) {
      return e.status === 401
        ? err(401, 'unauthorized', 'Sign in required.')
        : err(403, 'email_not_verified', 'Verify your email address to use the chat.');
    }
    throw e;
  }
  const who = hash(sub);

  let req;
  try {
    req = parseRequest(event.body, event.isBase64Encoded);
  } catch (e) {
    if (e instanceof ValidationError) {
      log({ outcome: 'invalid_request', user: who });
      return err(400, 'invalid_request', e.message);
    }
    throw e;
  }

  const now = d.now?.() ?? new Date();
  let reservation: Reservation | undefined;
  let locked = false;
  try {
    await d.quota.acquireLock(sub, now);
    locked = true;
    reservation = await d.quota.reserve(sub, now);

    const bundle = await d.persona.load();
    const prompt = buildPrompt(bundle, req.history, req.message);

    const t0 = Date.now();
    const out = await d.bedrock.send(new ConverseCommand({
      modelId: d.cfg.modelId,
      system: prompt.system,
      messages: prompt.messages,
      inferenceConfig: { maxTokens: d.cfg.maxTokens, temperature: d.cfg.temperature },
    }));
    const text = out.output?.message?.content?.map((c) => c.text ?? '').join('').trim();
    if (!text) throw new Error('empty model reply');
    const latencyMs = Date.now() - t0;

    // A transcript write failure must not lose the answer or give the quota back: log it and carry on.
    try {
      await putTranscript(d.db, d.cfg, {
        sub,
        conversationId: req.conversationId,
        turn: req.history.filter((h) => h.role === 'user').length + 1,
        userMessage: req.message,
        reply: text,
        inputTokens: out.usage?.inputTokens ?? 0,
        outputTokens: out.usage?.outputTokens ?? 0,
        latencyMs,
        modelId: d.cfg.modelId,
        personaVersion: bundle.version,
      }, now);
    } catch (e) {
      log({ outcome: 'transcript_write_failed', user: who, error: (e as Error).name });
    }

    log({
      outcome: 'ok', user: who, inputTokens: out.usage?.inputTokens, outputTokens: out.usage?.outputTokens,
      latencyMs, totalMs: Date.now() - started, personaVersion: bundle.version,
    });
    return reply(200, {
      reply: text,
      conversationId: req.conversationId,
      quota: { dailyRemaining: reservation.dailyRemaining, monthlyRemaining: reservation.monthlyRemaining },
    });
  } catch (e) {
    if (e instanceof QuotaError) {
      log({ outcome: e.kind, user: who });
      switch (e.kind) {
        case 'in_flight':
          return err(409, 'request_in_flight', 'Another message is still being answered.');
        case 'global_cap':
          return err(503, 'assistant_resting', RESTING);
        default:
          // `kind` lets the frontend tell a per-user limit from an API Gateway throttle (which has no `error` code).
          return err(429, 'user_quota', e.kind === 'burst' ? 'Too many messages, slow down.' : 'Message limit reached.', {
            kind: e.kind === 'burst' ? 'burst' : e.scope,
            retryAfterSeconds: e.retryAfterSeconds,
          });
      }
    }
    if (reservation) await d.quota.refund(reservation);
    const name = (e as Error).name;
    log({ outcome: 'model_error', user: who, error: name });
    // Bedrock denies InvokeModel once the Budget Action attaches the deny policy (spec section 9).
    if (name === 'AccessDeniedException') return err(503, 'assistant_resting', RESTING);
    return err(502, 'model_error', 'The assistant could not answer. Try again.');
  } finally {
    if (locked) await d.quota.releaseLock(sub, now).catch(() => undefined);
  }
}

let deps: Deps | undefined;
function getDeps(): Deps {
  if (!deps) {
    const cfg = loadConfig();
    const db = new DynamoDBClient({});
    deps = { cfg, db, bedrock: new BedrockRuntimeClient({}), persona: createPersonaLoader(cfg.personaSource), quota: new QuotaStore(db, cfg) };
  }
  return deps;
}

export const handler = (event: HttpEvent): Promise<HttpResult> => handle(event, getDeps());
