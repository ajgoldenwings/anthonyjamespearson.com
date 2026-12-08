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
  const personaSource = env.PERSONA_SOURCE ?? 'bundle';
  if (personaSource !== 'bundle' && personaSource !== 's3') throw new Error('Invalid PERSONA_SOURCE');
  return {
    modelId: env.MODEL_ID || 'amazon.nova-micro-v1:0',
    maxTokens: num(env, 'MAX_TOKENS', 300),
    temperature: num(env, 'TEMPERATURE', 0.5),
    countersTable: env.COUNTERS_TABLE ?? '',
    transcriptsTable: env.TRANSCRIPTS_TABLE ?? '',
    cognitoClientId: env.COGNITO_CLIENT_ID ?? '',
    personaSource,
    // Spec section 8. GLOBAL_DAILY_CAP formula: floor(4.00 / 31 / cost_per_turn); 0.000176/turn -> 650 (spec section 9).
    dailyUserCap: num(env, 'DAILY_USER_CAP', 20),
    monthlyUserCap: num(env, 'MONTHLY_USER_CAP', 200),
    minuteUserCap: num(env, 'MINUTE_USER_CAP', 3),
    globalDailyCap: num(env, 'GLOBAL_DAILY_CAP', 650),
    transcriptTtlDays: num(env, 'TRANSCRIPT_TTL_DAYS', 90),
  };
}
