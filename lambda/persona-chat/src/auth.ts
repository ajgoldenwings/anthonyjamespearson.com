import { CognitoIdentityProviderClient, GetUserCommand } from '@aws-sdk/client-cognito-identity-provider';

export interface Identity {
  sub: string;
}

export class AuthError extends Error {
  constructor(public readonly status: 401 | 403, public readonly code: string) {
    super(code);
  }
}

type Claims = Record<string, unknown> | undefined;

const isTrue = (v: unknown) => v === true || v === 'true';
const CACHE_MS = 5 * 60_000;
const cache = new Map<string, number>(); // sub -> verified-until

/**
 * The API Gateway JWT authorizer has already validated signature, issuer, expiry and client id.
 * Here: take `sub`, require email_verified. Cognito ACCESS tokens carry no email_verified claim (only ID tokens do),
 * so when the claim is missing we ask Cognito GetUser with the caller's own token (needs no IAM permission).
 * Missing or false -> 403 email_not_verified.
 */
export async function resolveIdentity(
  claims: Claims,
  bearer: string | undefined,
  cognito: Pick<CognitoIdentityProviderClient, 'send'> = new CognitoIdentityProviderClient({}),
  now = Date.now(),
): Promise<Identity> {
  const sub = claims?.sub;
  if (typeof sub !== 'string' || !sub) throw new AuthError(401, 'unauthorized');

  if (claims && 'email_verified' in claims) {
    if (!isTrue(claims.email_verified)) throw new AuthError(403, 'email_not_verified');
    return { sub };
  }

  if ((cache.get(sub) ?? 0) > now) return { sub };
  if (!bearer) throw new AuthError(403, 'email_not_verified');
  try {
    const out = await cognito.send(new GetUserCommand({ AccessToken: bearer }));
    const attrs = out.UserAttributes ?? [];
    if (out.Username === undefined || !isTrue(attrs.find((a) => a.Name === 'email_verified')?.Value)) {
      throw new AuthError(403, 'email_not_verified');
    }
    cache.set(sub, now + CACHE_MS);
    return { sub };
  } catch (e) {
    if (e instanceof AuthError) throw e;
    throw new AuthError(403, 'email_not_verified');
  }
}

export const clearAuthCache = () => cache.clear();
