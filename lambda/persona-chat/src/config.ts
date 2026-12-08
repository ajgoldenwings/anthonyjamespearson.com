import { globalDailyCapFor, MAX_OUTPUT_TOKENS_LIMIT } from './budget';

export interface Config {
  modelId: string;
  maxTokens: number;
  temperature: number;
  countersTable: string;
  transcriptsTable: string;
  cognitoClientId: string;
  personaSource: 'bundle' | 's3';
  dailyUserCap: number;
  monthlyUserCap: number;
  minuteUserCap: number;
  globalDailyCap: number;
  transcriptTtlDays: number;
}

const num = (env: NodeJS.ProcessEnv, key: string, dflt: number): number => {
  const raw = env[key];
  if (raw === undefined || raw === '') return dflt;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid ${key}`);
  return n;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const maxTokens = Math.min(num(env, 'MAX_TOKENS', 300), MAX_OUTPUT_TOKENS_LIMIT);
  const personaSource = env.PERSONA_SOURCE ?? 'bundle';
  if (personaSource !== 'bundle' && personaSource !== 's3') throw new Error('Invalid PERSONA_SOURCE');
  return {
    modelId: env.MODEL_ID || 'amazon.nova-micro-v1:0',
    maxTokens,
    temperature: num(env, 'TEMPERATURE', 0.5),
    countersTable: env.COUNTERS_TABLE ?? '',
    transcriptsTable: env.TRANSCRIPTS_TABLE ?? '',
    cognitoClientId: env.COGNITO_CLIENT_ID ?? '',
    personaSource,
    // Spec section 9: GLOBAL_DAILY_CAP = floor(4.00 / 31 / worst-case cost per turn), see budget.ts.
    dailyUserCap: num(env, 'DAILY_USER_CAP', 20),
    monthlyUserCap: num(env, 'MONTHLY_USER_CAP', 200),
    minuteUserCap: num(env, 'MINUTE_USER_CAP', 3),
    globalDailyCap: num(env, 'GLOBAL_DAILY_CAP', globalDailyCapFor(maxTokens)),
    transcriptTtlDays: num(env, 'TRANSCRIPT_TTL_DAYS', 90),
  };
}
