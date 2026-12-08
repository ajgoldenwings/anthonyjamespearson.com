import { ConditionalCheckFailedException, PutItemCommand, UpdateItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { loadConfig } from '../src/config';
import { QuotaStore } from '../src/quota';
import type { Deps } from '../src/handler';
import type { PersonaBundle } from '../src/persona/types';

/** In-memory stand-in that understands only the UpdateItem/PutItem shapes quota.ts and transcript.ts send. */
export class FakeDb {
  counters = new Map<string, Record<string, number>>();
  puts: Record<string, any>[] = [];
  async send(cmd: any): Promise<any> {
    if (cmd instanceof PutItemCommand) {
      this.puts.push(cmd.input.Item as any);
      return {};
    }
    if (!(cmd instanceof UpdateItemCommand)) throw new Error('unexpected command');
    const i = cmd.input;
    const pk = i.Key!.pk!.S!;
    const item = this.counters.get(pk) ?? {};
    const v = (k: string) => Number(i.ExpressionAttributeValues![k]!.N);
    const fail = () => new ConditionalCheckFailedException({ message: 'cond', $metadata: {} });
    if (i.UpdateExpression!.includes('lockUntil = :until')) {
      if (item.lockUntil !== undefined && !(item.lockUntil < v(':now'))) throw fail();
      item.lockUntil = v(':until');
    } else if (i.UpdateExpression!.includes('lockUntil = :zero')) {
      item.lockUntil = 0;
    } else if (i.UpdateExpression!.includes('+ :one')) {
      if (item.count !== undefined && !(item.count < v(':max'))) throw fail();
      item.count = (item.count ?? 0) + 1;
    } else {
      if (!((item.count ?? 0) > 0)) throw fail();
      item.count! -= 1;
    }
    this.counters.set(pk, item);
    return { Attributes: { count: { N: String(item.count ?? 0) } } };
  }
}

export const bundle: PersonaBundle = {
  version: 'v1',
  systemPrompt: 'SYSTEM RULES',
  core: 'Anthony writes about AWS.',
  coreTokens: 6,
  tier2: [{ type: 'topic', tags: ['angular'], text: 'Angular opinions', tokens: 4 }],
};

export function makeDeps(over: Partial<Deps> & { env?: NodeJS.ProcessEnv } = {}) {
  const db = new FakeDb();
  const cfg = loadConfig({ COUNTERS_TABLE: 'c', TRANSCRIPTS_TABLE: 't', ...over.env });
  const calls: any[] = [];
  const bedrock = {
    send: async (cmd: any) => {
      calls.push(cmd.input);
      return { output: { message: { content: [{ text: 'hello there' }] } }, usage: { inputTokens: 100, outputTokens: 5 } };
    },
  };
  const deps: Deps = {
    cfg,
    db: db as unknown as DynamoDBClient,
    bedrock: bedrock as any,
    persona: { load: async () => bundle },
    quota: new QuotaStore(db as unknown as DynamoDBClient, cfg),
    ...over,
  };
  return { deps, db, calls };
}

export const event = (body: unknown, claims: Record<string, unknown> = { sub: 'u1', email_verified: true }) => ({
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { authorization: 'Bearer tok' },
  requestContext: { authorizer: { jwt: { claims } } },
});
