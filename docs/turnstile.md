# Sign-up CAPTCHA (Cloudflare Turnstile)

Sign-up shows a Turnstile widget. The browser sends the response with Cognito `SignUp` as `ValidationData` (`turnstileToken`). A Cognito pre-sign-up Lambda (`lambda/signup-guard`) verifies it with Cloudflare. It fails closed: a missing token, a failed check, a wrong hostname or action, or a Cloudflare outage all reject the sign-up. It also rejects a short list of disposable email domains (`lambda/signup-guard/src/disposable-domains.ts`). Admin-created users skip the check.

The feature is off until you enable it. With no CDK context value, CDK attaches no trigger. With an empty `turnstileSiteKey`, the site hides the widget.

## Owner setup

1. In the Cloudflare dashboard, open Turnstile and add a widget for `anthonyjamespearson.com` (also add `www.anthonyjamespearson.com` if you use it), mode **Managed**. Copy the **site key** and the **secret key**.
2. Put the site key in `website/src/environments/environment.ts` and `environment.prod.ts` as `turnstileSiteKey`. The site key is public. These files are gitignored; keep `environment*.BU.ts` as the templates.
3. Store the secret key in SSM, run by you in your own terminal. Do not paste it into chat or commit it:

   ```
   aws ssm put-parameter --region us-east-1 --type SecureString \
     --name /anthonyjamespearson/turnstile/secret --value '<secret key>'
   ```

   Do this before step 4. Once the trigger is on, sign-ups are rejected until the parameter exists.
4. Deploy with the trigger enabled (this builds the website and the Lambda):

   ```
   npm run build:all
   cdk deploy --app "dotnet run --project infrastructure/src/Infrastructure/Infrastructure.csproj" \
     --context name=anthonyjamespearson.com --context turnstileEnabled=true
   ```

   Add your usual `--context budgetAlertEmail=...`. Later deploys must keep passing `turnstileEnabled=true`, or CDK removes the trigger.

Run `cdk diff` first. Adding the trigger changes `LambdaConfig` on the user pool in place and does not replace it.

## Notes

- The Lambda accepts hostnames `anthonyjamespearson.com` and `www.anthonyjamespearson.com` (`ALLOWED_HOSTNAMES` in `SignupGuardLambda.cs`) and requires the widget action `signup`.
- Turnstile responses are single-use and expire after about 5 minutes. The form resets the widget after a failed attempt.
- Tests: `npm run test:signup-guard`.
