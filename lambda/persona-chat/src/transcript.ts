import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';
import type { Config } from './config';

export interface TranscriptRecord {
  sub: string;
  conversationId: string;
  turn: number;
  userMessage: string;
  reply: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  modelId: string;
  personaVersion: string;
}

/** Spec section 11. pk USER#<sub>, sk <ISO>#<conversationId>#<turn>, expiresAt = now + 90 days. No email or IP. */
export async function putTranscript(db: DynamoDBClient, cfg: Config, r: TranscriptRecord, now = new Date()): Promise<void> {
  await db.send(new PutItemCommand({
    TableName: cfg.transcriptsTable,
    Item: {
      pk: { S: `USER#${r.sub}` },
      sk: { S: `${now.toISOString()}#${r.conversationId}#${r.turn}` },
      userSub: { S: r.sub },
      conversationId: { S: r.conversationId },
      turn: { N: String(r.turn) },
      userMessage: { S: r.userMessage },
      reply: { S: r.reply },
      inputTokens: { N: String(r.inputTokens) },
      outputTokens: { N: String(r.outputTokens) },
      latencyMs: { N: String(r.latencyMs) },
      modelId: { S: r.modelId },
      personaVersion: { S: r.personaVersion },
      expiresAt: { N: String(Math.floor(now.getTime() / 1000) + cfg.transcriptTtlDays * 86400) },
    },
  }));
}
