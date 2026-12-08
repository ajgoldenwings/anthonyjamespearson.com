/**
 * Input and cost budget (spec section 9). The persona build fails above MAX_INPUT_TOKENS, and the global daily cap is
 * derived from the same constants. infrastructure/.../PersonaChatConstruct.cs repeats these numbers (a test keeps them in sync).
 */

/** Conservative on purpose: real English text is about 4 characters per token, URLs and non-Latin text are worse. */
export const CHARS_PER_TOKEN = 3.5;
export const estimateTokens = (s: string): number => Math.ceil(s.length / CHARS_PER_TOKEN);

/** Worst-case total input per turn: system + core + snippets + history + message. */
export const MAX_INPUT_TOKENS = 6000;
/** Upper bound for MAX_TOKENS (output) whatever the environment says. */
export const MAX_OUTPUT_TOKENS_LIMIT = 512;

/** Nova Micro on demand, us-east-1, in nano-dollars per token ($0.035 and $0.14 per 1M tokens). Integers avoid float drift. */
export const INPUT_NANO_USD_PER_TOKEN = 35;
export const OUTPUT_NANO_USD_PER_TOKEN = 140;
/** Model spend target per month; the other $1 of the $5 budget covers infra, transcripts and estimation error. */
export const MODEL_BUDGET_NANO_USD = 4_000_000_000;
export const BUDGET_DAYS = 31;

export const worstCaseNanoUsdPerTurn = (maxOutputTokens: number): number =>
  MAX_INPUT_TOKENS * INPUT_NANO_USD_PER_TOKEN + maxOutputTokens * OUTPUT_NANO_USD_PER_TOKEN;

/** GLOBAL_DAILY_CAP = floor($4.00 / 31 days / worst-case cost per turn). 300 output tokens -> $0.000252 per turn -> 512. */
export const globalDailyCapFor = (maxOutputTokens: number): number =>
  Math.floor(MODEL_BUDGET_NANO_USD / BUDGET_DAYS / worstCaseNanoUsdPerTurn(maxOutputTokens));
