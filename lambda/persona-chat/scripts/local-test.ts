/**
 * Calls the real handler logic against real Bedrock, with in-memory counters and transcripts (no DynamoDB, no Cognito).
 * Needs AWS credentials with bedrock:InvokeModel on the model. Run: npm run local -- "your question"
 */
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { loadConfig } from '../src/config';
import { handle } from '../src/handler';
import { BundlePersonaLoader } from '../src/persona/loader';
import { QuotaStore } from '../src/quota';

const cfg = loadConfig({ ...process.env, COUNTERS_TABLE: 'local', TRANSCRIPTS_TABLE: 'local' });
const memory = new Map<string, number>();
const fakeDb = {
  async send(cmd: { input: any }) {
    if (cmd.input.Item) {
      console.log('[transcript]', cmd.input.Item.pk.S, cmd.input.Item.sk.S);
      return {};
    }
    const pk = cmd.input.Key.pk.S as string;
    const expr = cmd.input.UpdateExpression as string;
    if (expr.includes('lock')) return {};
    const n = (memory.get(pk) ?? 0) + (expr.includes('+ :one') ? 1 : -1);
    memory.set(pk, n);
    return { Attributes: { count: { N: String(n) } } };
  },
} as unknown as DynamoDBClient;

const message = process.argv.slice(2).join(' ') || 'What does Anthony write about?';
void (async () => {
const result = await handle(
  {
    body: JSON.stringify({ message }),
    headers: { authorization: 'Bearer local' },
    requestContext: { authorizer: { jwt: { claims: { sub: 'local-user', email_verified: 'true' } } } },
  },
  {
    cfg,
    db: fakeDb,
    bedrock: new BedrockRuntimeClient({ region: process.env.AWS_REGION ?? 'us-east-1' }),
    persona: new BundlePersonaLoader(process.env.PERSONA_BUNDLE_PATH ?? 'persona-bundle.json'),
    quota: new QuotaStore(fakeDb, cfg),
  },
);
console.log(result.statusCode, result.body);
})();
