export const environment = {
  // Full URL of POST /chat: the PersonaChatApiUrl CloudFormation output. Empty until the API is deployed.
  chatApiUrl: '',
  // Cloudflare Turnstile SITE key (public). Empty hides the CAPTCHA widget on the sign-up form.
  turnstileSiteKey: '0x4AAAAAAGnFwfc_AWxMkgrg',
  production: false,
  aws: {
    region: 'us-east-1',
    userPoolId: '',
    userPoolClientId: ''
  }
};
