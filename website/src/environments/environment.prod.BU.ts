export const environment = {
  // Full URL of POST /chat: the PersonaChatApiUrl CloudFormation output. Empty until the API is deployed.
  chatApiUrl: '',
  production: true,
  aws: {
    region: 'us-east-1',
    userPoolId: '',
    userPoolClientId: ''
  }
};
