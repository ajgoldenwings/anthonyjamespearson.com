# Legal review notes: AI chat (Privacy and Terms pages)

Not legal advice. These pages were drafted in plain English from `spec.md` and the `lambda/persona-chat` code.

## What changed
- `website/src/app/pages/privacy/privacy.html`: new "AI Chat" section (`#ai-chat`); AI chat added to Information Collection, How We Use Information, Data Sharing (AWS Bedrock and DynamoDB), and Cookies (token in local storage). `lastUpdated` set to December 7, 2026.
- `website/src/app/pages/terms/terms.html` and `terms.ts`: new "AI Chat" section (nature of the AI, acceptable use, limits, suspension, cost-cap outages, as-is, transcript review, feature changes), linking to `/privacy#ai-chat`. `lastUpdated` set to December 7, 2026.
- Existing statements checked: nothing said "we store no user content". The old Data Sharing list named only Cognito and Google Analytics, so it now includes AWS Bedrock and DynamoDB.

## Claims that must stay true in the implementation
- Chat requires a signed-in user with a verified email.
- Model is Amazon Nova Micro via Bedrock in us-east-1.
- Bedrock model-invocation logging stays OFF, so the only copy of a chat is the DynamoDB transcript. Nothing in the stack enforces this account setting: check `aws bedrock get-model-invocation-logging-configuration` (no `loggingConfig`) before launch and after account changes.
- Transcripts expire after 90 days (`TRANSCRIPT_TTL_DAYS`, `expiresAt` TTL). DynamoDB TTL can lag about 48 hours. Point-in-time recovery and on-demand backups stay off, or they would hold data past 90 days.
- Transcripts are encrypted at rest. They hold user id (Cognito `sub`), timestamp, message and reply. No email or IP.
- Only the owner can read transcripts. The chat Lambda role cannot read them.
- Counters are kept only for limits and abuse prevention, and expire by TTL.
- CloudWatch logs hold metadata only (no message text).
- Quota, rate limits and the monthly cost cap behave as the Terms describe.
- AWS wording: the Privacy page paraphrases AWS's Bedrock data protection page (no training of AWS models, no distribution to third parties). Re-read that page before launch and after any model or region change.
- The Privacy page tells users to request early deletion through the site's social media links. The owner must act on such requests (spec target: within 30 days) using `scripts/delete-user-transcripts <sub>` (dry run by default; `--execute` deletes). See the runbook in `lambda/persona-chat/README.md`.

## Gaps found
- CLOSED (December 9, 2026): deleting an account now deletes its transcripts. Settings has a Delete account section that calls `DELETE /account` (`lambda/account-delete`), which deletes the user's transcripts and usage counters and then the Cognito user. The Privacy page says so. No backups exist (PITR off).
- The spec says the `/chat` page links to the Privacy section. That page is not on this branch. Link it to `/privacy#ai-chat` when it lands.
- The spec mentions a "contact page". The site has none, so the pages point to the social media links, as the existing pages do.
- CLOSED (December 9, 2026): the Privacy page's account-deletion claim is now backed by the Delete account section in Settings.

## For the owner or a lawyer to confirm
- Minimum age: the pages state none. Decide on one (COPPA, GDPR-K) and whether to state it.
- GDPR/UK GDPR and CCPA/CPRA: legal basis, access, deletion, objection and complaint rights, "do not sell/share" wording, and international transfer language (data is processed in the US).
- Whether AWS needs to be named as a processor, and whether the AWS DPA applies to this account. The same question applies to Cloudflare (Turnstile, sign-up bot check; named on the Privacy page under Data Sharing).
- Notice and consent for the access token in `localStorage` and for Google Analytics cookies (a cookie banner may be required in some regions).
- Whether the owner reading transcripts needs a stronger disclosure or a user acknowledgement at first use.
- The liability limit, as-is disclaimer and governing-law wording (the existing governing-law clause is generic).
- Whether the AI persona disclaimer is enough where the assistant imitates a real person.
- Retention of CloudWatch metadata (14 days) and counters, and whether they need to be listed.
