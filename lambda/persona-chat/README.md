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
npm run build:persona          # data -> persona-bundle.json; fails if the always-on core is over 8000 tokens
npm run build                  # persona bundle + dist/index.js + dist/persona-bundle.json (what CDK deploys)
npm run local -- "question"    # needs AWS credentials with bedrock:InvokeModel; counters and transcripts stay in memory
```
From the repo root: `npm run build:persona-chat`, `npm run test:persona-chat`.

## Persona data
Source: `<repo>/persona/` if it exists, otherwise `docs/spec-ai/data/` (override with `PERSONA_DATA_DIR`).
`*.template.md` and `README.md` files are skipped, so templates never become persona content. A real file that still
contains `YYYY-MM-DD` or `field: <placeholder>` lines fails the build. With only templates present the bundle holds just the system rules.
Tier-2 types (topic, articles-digest, project, post) are matched per message by tag/keyword, at most 3 snippets.

## Configuration (environment)
`MODEL_ID` (default `amazon.nova-micro-v1:0`), `MAX_TOKENS` (300), `COUNTERS_TABLE`, `TRANSCRIPTS_TABLE`, `COGNITO_CLIENT_ID`,
`PERSONA_SOURCE` (`bundle`|`s3`), `DAILY_USER_CAP` (20), `MONTHLY_USER_CAP` (200), `MINUTE_USER_CAP` (3),
`GLOBAL_DAILY_CAP` (650), `TRANSCRIPT_TTL_DAYS` (90). CDK sets all of them.

## Auth note
The API Gateway JWT authorizer validates the Cognito token. Cognito access tokens do not carry `email_verified`, so when the claim
is absent the handler calls Cognito `GetUser` with the caller's own token (no IAM permission needed) and caches a positive answer for 5 minutes.
