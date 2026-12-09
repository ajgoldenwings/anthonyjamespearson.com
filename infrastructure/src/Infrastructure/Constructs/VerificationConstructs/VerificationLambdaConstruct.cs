using Amazon.CDK;
using Amazon.CDK.AWS.Lambda;
using Amazon.CDK.AWS.Cognito;
using Constructs;
using System.Collections.Generic;

namespace Infrastructure.Constructs;

internal class VerificationLambdaConstructProps
{
    public string Name { get; set; }
    public string WebsiteUrl { get; set; }
    public UserPoolClient UserPoolClient { get; set; }
}

public class VerificationLambdaConstruct : Construct
{
    public Function Function { get; }

    internal VerificationLambdaConstruct(Construct scope, string id, VerificationLambdaConstructProps props) : base(scope, id)
    {
        Function = new Function(this, "VerificationFunction", new FunctionProps
        {
            Runtime = Runtime.DOTNET_10,
            Handler = "VerificationLambda::VerificationLambda.Function::FunctionHandler",
            Code = Code.FromAsset("./lambda/verification/publish"),
            Environment = new Dictionary<string, string>
            {
                { "CLIENT_ID", props.UserPoolClient.UserPoolClientId },
                { "WEBSITE_URL", props.WebsiteUrl }
            },
            Timeout = Duration.Seconds(30)
        });

        // ConfirmSignUp is a public Cognito API and needs no IAM permissions.
    }
}
