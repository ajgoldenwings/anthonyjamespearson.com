import { createHash } from 'node:crypto';
import {
  AdminDeleteUserCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider';
import { BatchWriteItemCommand, DynamoDBClient, QueryCommand, ScanCommand, type WriteRequest } from '@aws-sdk/client-dynamodb';

export interface HttpEvent {
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext?: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } };
}
export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}
export interface Deps {
  db: Pick<DynamoDBClient, 'send'>;
  cognito: Pick<CognitoIdentityProviderClient, 'send'>;
  transcriptsTable: string;
  countersTable: string;
  userPoolId: string;
  sleep?: (ms: number) => Promise<void>;
}

type Key = Record<string, { S: string }>;
type Page = { Items?: Key[]; LastEvaluatedKey?: Key };

const reply = (statusCode: number, body: unknown): HttpResult => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});
const hash = (sub: string) => createHash('sha256').update(sub).digest('hex').slice(0, 12);
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
const SUB_RE = /^[A-Za-z0-9-]{8,64}$/;

async function batchDelete(d: Deps, table: string, keys: Key[]): Promise<void> {
  const wait = d.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < keys.length; i += 25) {
    let batch: Record<string, WriteRequest[]> | undefined = {
      [table]: keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } })),
    };
    for (let attempt = 0; batch && Object.keys(batch).length > 0; attempt++) {
      if (attempt > 5) throw new Error('unprocessed_items');
      const out: { UnprocessedItems?: typeof batch } = await d.db.send(new BatchWriteItemCommand({ RequestItems: batch }));
      batch = out.UnprocessedItems;
      if (batch && Object.keys(batch).length > 0) await wait(200 * 2 ** attempt);
    }
  }
}

/** Reads pages with `read`, deleting each page's keys before moving on. Returns the number of items deleted. */
async function drain(d: Deps, table: string, read: (start?: Key) => Promise<Page>): Promise<number> {
  let total = 0;
  let start: Key | undefined;
  do {
    const out = await read(start);
    const keys = out.Items ?? [];
    await batchDelete(d, table, keys);
    total += keys.length;
    start = out.LastEvaluatedKey;
  } while (start);
  return total;
}

const deleteTranscripts = (d: Deps, sub: string) =>
  drain(d, d.transcriptsTable, (start) =>
    d.db.send(new QueryCommand({
      TableName: d.transcriptsTable,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': { S: `USER#${sub}` } },
      ProjectionExpression: 'pk, sk',
      ExclusiveStartKey: start,
    })) as Promise<Page>);

/**
 * Counter keys are LOCK#<sub> and USER#<sub>#MIN|DAY|MONTH#..., in a hash-only table, so there is no Query.
 * shortcut: a filtered Scan reads the whole counters table; fine while it is tiny and TTL-expired, switch to a
 * per-user key layout if it ever grows past a few thousand items.
 */
const deleteCounters = (d: Deps, sub: string) =>
  drain(d, d.countersTable, (start) =>
    d.db.send(new ScanCommand({
      TableName: d.countersTable,
      FilterExpression: 'begins_with(pk, :user) OR pk = :lock',
      ExpressionAttributeValues: { ':user': { S: `USER#${sub}#` }, ':lock': { S: `LOCK#${sub}` } },
      ProjectionExpression: 'pk',
      ExclusiveStartKey: start,
    })) as Promise<Page>);

export async function handle(event: HttpEvent, d: Deps): Promise<HttpResult> {
  // Identity comes only from the JWT authorizer claims, never from the body or path.
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const sub = claims?.sub;
  const username = claims?.username ?? claims?.['cognito:username'];
  if (typeof sub !== 'string' || !SUB_RE.test(sub) || typeof username !== 'string' || !username) {
    return reply(401, { error: 'unauthorized', message: 'Sign in again.' });
  }

  let confirm: unknown;
  try {
    const raw = event.isBase64Encoded && event.body ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    confirm = (JSON.parse(raw || '{}') as { confirm?: unknown } | null)?.confirm;
  } catch {
    confirm = undefined;
  }
  if (confirm !== 'DELETE') {
    return reply(400, { error: 'confirmation_required', message: 'Send {"confirm":"DELETE"} to delete your account.' });
  }

  const id = hash(sub);
  const counts = { transcripts: 0, counters: 0 };
  try {
    counts.transcripts = await deleteTranscripts(d, sub);
    counts.counters = await deleteCounters(d, sub);
    try {
      await d.cognito.send(new AdminDeleteUserCommand({ UserPoolId: d.userPoolId, Username: username }));
    } catch (e) {
      if (!(e instanceof UserNotFoundException)) throw e;
    }
  } catch (e) {
    log({ event: 'account_delete', user: id, outcome: 'error', error: (e as Error).name, ...counts });
    return reply(500, { error: 'delete_failed', message: 'Could not delete your account. Nothing was lost, please try again.' });
  }
  log({ event: 'account_delete', user: id, outcome: 'deleted', ...counts });
  return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
}

let deps: Deps | undefined;
export const handler = (event: HttpEvent) => {
  deps ??= {
    db: new DynamoDBClient({}),
    cognito: new CognitoIdentityProviderClient({}),
    transcriptsTable: process.env.TRANSCRIPTS_TABLE ?? '',
    countersTable: process.env.COUNTERS_TABLE ?? '',
    userPoolId: process.env.USER_POOL_ID ?? '',
  };
  return handle(event, deps);
};
