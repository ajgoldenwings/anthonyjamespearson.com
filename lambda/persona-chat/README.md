# persona-chat Lambda

Backend for the AI persona chat (`POST /chat`). Spec: `docs/spec-ai/spec.md`. Node 24, TypeScript, bundled with esbuild.

## Layout
- `src/handler.ts`: request flow (auth, validate, lock, quota, prompt, Bedrock Converse, transcript).
- `src/quota.ts`: DynamoDB conditional counters (per-user minute/day/month, global day, in-flight lock) and refunds.
- `src/persona/`: `PersonaLoader` interface, `bundle` loader (`s3` is a stub), and the build that compiles markdown to `persona-bundle.json`.
- `scripts/local-test.ts`: local run against real Bedrock.

## Commands (run in this folder)
```
npm install
npm run typecheck
npm test                       # unit tests, no AWS needed
npm run build:persona          # data -> persona-bundle.json; fails if the worst-case input per turn is over 6000 tokens
npm run build                  # persona bundle + dist/index.js + dist/persona-bundle.json; with only templates it warns and still builds
npm run build:release          # same, but fails when there are no real persona files (what CDK synth/diff/deploy use)
npm run local -- "question"    # needs AWS credentials with bedrock:InvokeModel; counters and transcripts stay in memory
```
From the repo root: `npm run build:persona-chat` (runs `build:release`), `npm run test:persona-chat`.

## Persona data
Source: `<repo>/persona/` if it exists, otherwise `docs/spec-ai/data/` (override with `PERSONA_DATA_DIR`).
`*.template.md` and `README.md` files are skipped, so templates never become persona content. A real file that still
contains `YYYY-MM-DD`, `field: <placeholder>` lines, `TODO`/`TBD`, `[your ...]`/`[add ...]`/`[insert ...]`, or `<...>` in prose (code spans and fences are ignored) fails the build.
With only templates present a plain `npm run build` warns and the bundle holds just the system rules. `--require-content` (used by `build:release`) or the `CI` environment variable turns that into an error.

### Input token budget
The build fails when the worst-case input of one turn is over **6,000 tokens** (`MAX_INPUT_TOKENS` in `src/budget.ts`):
system prompt (rules, boundaries, voice) + core (profile, bio, faq, links) + the largest allowed snippets (up to 1,500) + 4 history entries of 1,000 characters + a 500-character message + about 100 for framing.
Boundaries are in the system prompt only. Tokens are estimated at 3.5 characters each, which over-counts English on purpose. The error message shows the system and core sizes.

### Global daily cap
`GLOBAL_DAILY_CAP = floor($4.00 / 31 days / worst-case cost per turn)`. Nova Micro costs $0.035 per 1M input and $0.14 per 1M output tokens, so
6,000 input x 35 + 300 output x 140 = 252,000 nano-dollars = **$0.000252 per turn**, and the cap is **512 turns per day** ($4.00 / 31 = $0.129 per day).
The constants live in `src/budget.ts` and in `PersonaChatConstruct.cs`; a test fails if they drift apart. Change the model, `MAX_TOKENS` or the input limit and the cap changes with them.
After the first real bundle, compare with the measured `inputTokens`/`outputTokens` in the transcripts: the real cost is lower, so the cap is conservative.
Tier-2 types (topic, articles-digest, project, post) are matched per message by tag/keyword, at most 3 snippets.

## Configuration (environment)
`MODEL_ID` (default `amazon.nova-micro-v1:0`), `MAX_TOKENS` (300, clamped to 512), `COUNTERS_TABLE`, `TRANSCRIPTS_TABLE`, `COGNITO_CLIENT_ID`,
`PERSONA_SOURCE` (`bundle`|`s3`), `DAILY_USER_CAP` (20), `MONTHLY_USER_CAP` (200), `MINUTE_USER_CAP` (3),
`GLOBAL_DAILY_CAP` (512, derived, see above), `TRANSCRIPT_TTL_DAYS` (90). CDK sets all of them.

## Auth note
The API Gateway JWT authorizer validates the Cognito token. Cognito access tokens do not carry `email_verified`, so when the claim
is absent the handler calls Cognito `GetUser` with the caller's own token (no IAM permission needed) and caches a positive answer for 5 minutes.

## Deploy order (two phases)
The API URL only exists after the stack is deployed, and the website needs it. The first deploy therefore ships a site where chat says "Chat is not available yet."
1. Put real persona files in `persona/`, then `npm run deploy -- --context budgetAlertEmail=you@example.com` (the build fails without persona content).
2. Read the stack output `PersonaChatApiUrl` (`aws cloudformation describe-stacks --query "Stacks[0].Outputs"`).
3. Set `chatApiUrl` to that value in `website/src/environments/environment.ts` and `environment.prod.ts` (both are gitignored; the `.BU.ts` templates show the field; a local file without `chatApiUrl` fails typecheck).
4. `npm run deploy` again (rebuilds the website). The CSP `connect-src` already allows the API origin from phase 1.
The URL stays the same on later deploys. No custom domain is used.

## Runbook (owner)
- **Budget alert email:** confirm the SNS subscription email ("AWS Notification - Subscription Confirmation") by clicking the link, or the alerts and the Lambda errors alarm never arrive. The Budget Action's own email needs no confirmation.
- **Budget filter:** after the first real chats, open Cost Explorer, filter by Service and check that Nova Micro usage appears under "Amazon Bedrock". If it is billed elsewhere the budget stays at $0 and never fires; then only the DynamoDB global cap stops spend.
- **Deny policy:** at 100% of $5 actual, the Budget Action attaches `persona-chat-deny-bedrock` to the Lambda role and chat answers "resting". A rule detaches it on the 1st of each month at 00:15 UTC (Lambda `persona-chat-budget-reset`). To re-enable earlier:
  `aws iam detach-role-policy --role-name <chat role name> --policy-arn arn:aws:iam::<account>:policy/persona-chat-deny-bedrock` (role name: Lambda `persona-chat` > Configuration > Permissions).
- **Errors alarm:** CloudWatch alarm `persona-chat-errors` (Lambda Errors >= 1 in 5 minutes) publishes to the same SNS topic.
- **Model-invocation logging must stay off** (the Privacy page says the DynamoDB transcript is the only copy). Check before launch and after any account change:
  `aws bedrock get-model-invocation-logging-configuration --region us-east-1` should return no `loggingConfig`.
- **Delete a user's transcripts** (dry run by default, prints the count):
  `scripts/delete-user-transcripts <cognito-sub>` then `scripts/delete-user-transcripts <cognito-sub> --execute`. Run `npm ci` in this folder first. Find the sub in the Cognito console (user attribute `sub`).
