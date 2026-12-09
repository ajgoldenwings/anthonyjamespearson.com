import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { isDisposableEmail } from './disposable-domains';
import { verifyTurnstile, type TurnstileOptions } from './turnstile';

/** Names the frontend uses; keep in sync with website auth.service.ts. */
export const TOKEN_FIELD = 'turnstileToken';
export const EXPECTED_ACTION = 'signup';

// Messages reach the browser inside UserLambdaValidationException. Keep them user-safe.
export const MSG_MISSING = 'Please complete the human verification and try again.';
export const MSG_FAILED = 'Human verification failed. Please try again.';
export const MSG_UNAVAILABLE = 'Human verification is temporarily unavailable. Please try again later.';
export const MSG_DISPOSABLE = 'Please use a permanent email address.';

export interface Deps {
  getSecret: () => Promise<string>;
  allowedHostnames: string[];
  fetchFn?: TurnstileOptions['fetchFn'];
}

export async function handle(event: PreSignUpTriggerEvent, deps: Deps): Promise<PreSignUpTriggerEvent> {
  // Only self sign-up is gated. Admin-created and federated users pass.
  if (event.triggerSource !== 'PreSignUp_SignUp') return event;

  if (isDisposableEmail(event.request.userAttributes?.email)) throw new Error(MSG_DISPOSABLE);

  const answer = event.request.validationData?.[TOKEN_FIELD];
  if (!answer) throw new Error(MSG_MISSING);

  let secret: string;
  try {
    secret = await deps.getSecret();
  } catch {
    console.error('signup-guard: could not read the Turnstile secret');
    throw new Error(MSG_UNAVAILABLE);
  }

  const result = await verifyTurnstile(answer, {
    secret,
    allowedHostnames: deps.allowedHostnames,
    expectedAction: EXPECTED_ACTION,
    fetchFn: deps.fetchFn,
  });
  if (!result.ok) {
    console.warn(`signup-guard: rejected (${result.reason})`);
    throw new Error(result.reason === 'unavailable' ? MSG_UNAVAILABLE : MSG_FAILED);
  }
  return event;
}

const ssm = new SSMClient({});
let cachedSecret: Promise<string> | undefined;

function getSecretCached(): Promise<string> {
  cachedSecret ??= ssm
    .send(new GetParameterCommand({ Name: process.env.TURNSTILE_SECRET_PARAM, WithDecryption: true }))
    .then((r) => {
      if (!r.Parameter?.Value) throw new Error('empty parameter');
      return r.Parameter.Value;
    })
    .catch((e) => {
      cachedSecret = undefined; // do not cache failures
      throw e;
    });
  return cachedSecret;
}

export const handler = (event: PreSignUpTriggerEvent) =>
  handle(event, {
    getSecret: getSecretCached,
    allowedHostnames: (process.env.ALLOWED_HOSTNAMES ?? 'anthonyjamespearson.com')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  });
