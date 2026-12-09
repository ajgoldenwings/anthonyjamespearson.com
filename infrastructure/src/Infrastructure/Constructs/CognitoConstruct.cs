using Amazon.CDK;
using Amazon.CDK.AWS.Cognito;
using Constructs;

namespace Infrastructure.Constructs;

internal class CognitoConstructProps : IStackProps
{
    public string Name;
    public string DomainName;
    /// <summary>CDK context turnstileEnabled=true. When false no pre-sign-up trigger is attached.</summary>
    public bool TurnstileEnabled;
}

public class CognitoConstruct : Construct
{
    public UserPool UserPool;
    public UserPoolClient UserPoolClient;

    internal CognitoConstruct(Construct scope, string id, CognitoConstructProps props = null) : base(scope, id)
    {
        UserPool = new UserPool(this, "UserPool", new UserPoolProps
        {
            UserPoolName = $"{props.Name}-user-pool",
            SelfSignUpEnabled = true,
            SignInAliases = new SignInAliases
            {
                Email = true
            },
            AutoVerify = new AutoVerifiedAttrs
            {
                Email = true
            },
            StandardAttributes = new StandardAttributes
            {
                Email = new StandardAttribute
                {
                    Required = true,
                    Mutable = true
                }
            },
            PasswordPolicy = new PasswordPolicy
            {
                MinLength = 8,
                RequireLowercase = true,
                RequireUppercase = true,
                RequireDigits = true,
                RequireSymbols = true
            },
            AccountRecovery = AccountRecovery.EMAIL_ONLY,
            Email = UserPoolEmail.WithSES(new UserPoolSESOptions
            {
                FromEmail = "noreply@anthonyjamespearson.com",
                FromName = "Anthony James Pearson",
                SesRegion = "us-east-1",
                SesVerifiedDomain = "anthonyjamespearson.com"
            }),
            RemovalPolicy = RemovalPolicy.DESTROY
        });

        UserPoolClient = new UserPoolClient(this, "UserPoolClient", new UserPoolClientProps
        {
            UserPool = UserPool,
            UserPoolClientName = $"{props.Name}-client",
            AuthFlows = new AuthFlow
            {
                UserPassword = true,
                UserSrp = true
            },
            PreventUserExistenceErrors = true,
            OAuth = new OAuthSettings
            {
                Flows = new OAuthFlows
                {
                    ImplicitCodeGrant = true
                },
                CallbackUrls = new[] 
                {
                    $"https://{props.DomainName}/account/login"
                }
            }
        });

        // Create verification Lambda and API
        var verificationLambda = new VerificationLambdaConstruct(this, "VerificationLambda", new VerificationLambdaConstructProps
        {
            Name = props.Name,
            WebsiteUrl = $"https://{props.DomainName}",
            UserPoolClient = UserPoolClient
        });

        var verificationApi = new VerificationApiConstruct(this, "VerificationApi", new VerificationApiConstructProps
        {
            Name = props.Name,
            VerificationFunction = verificationLambda.Function
        });

        var customMessageLambda = new CustomMessageLambda(this, "CustomMessageLambda", new CustomMessageLambdaProps
        {
            Name = props.Name,
            WebsiteUrl = $"https://{props.DomainName}",
            VerificationApiUrl = verificationApi.VerificationUrl
        });

        // Grant Cognito permission to invoke the Lambda
        customMessageLambda.Function.AddPermission("CognitoInvoke", new Amazon.CDK.AWS.Lambda.Permission
        {
            Principal = new Amazon.CDK.AWS.IAM.ServicePrincipal("cognito-idp.amazonaws.com"),
            SourceArn = UserPool.UserPoolArn
        });

        UserPool.AddTrigger(UserPoolOperation.CUSTOM_MESSAGE, customMessageLambda.Function);

        if (props.TurnstileEnabled)
        {
            // AddTrigger also grants Cognito permission to invoke the function. Adding a trigger updates the pool in place.
            var signupGuard = new SignupGuardLambda(this, "SignupGuardLambda", new SignupGuardLambdaProps { DomainName = props.DomainName });
            UserPool.AddTrigger(UserPoolOperation.PRE_SIGN_UP, signupGuard.Function);
        }

        // Add Cognito domain for hosted UI (required for LINK verification style)
        var userPoolDomain = new UserPoolDomain(this, "CognitoDomain", new UserPoolDomainProps
        {
            UserPool = UserPool,
            CognitoDomain = new CognitoDomainOptions
            {
                DomainPrefix = props.Name.ToLower()
            }
        });

        _ = new CfnOutput(this, "UserPoolId", new CfnOutputProps
        {
            Value = UserPool.UserPoolId,
            Description = "Cognito User Pool ID"
        });

        _ = new CfnOutput(this, "UserPoolClientId", new CfnOutputProps
        {
            Value = UserPoolClient.UserPoolClientId,
            Description = "Cognito User Pool Client ID"
        });

        _ = new CfnOutput(this, "UserPoolDomain", new CfnOutputProps
        {
            Value = userPoolDomain.DomainName,
            Description = "Cognito User Pool Domain"
        });
    }
}
