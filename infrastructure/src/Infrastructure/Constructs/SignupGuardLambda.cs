using System.Collections.Generic;
using Amazon.CDK;
using Amazon.CDK.AWS.IAM;
using Amazon.CDK.AWS.Lambda;
using Constructs;

namespace Infrastructure.Constructs;

internal class SignupGuardLambdaProps
{
    public string DomainName { get; set; }
}

/// <summary>
/// Cognito pre-sign-up trigger: verifies the Cloudflare Turnstile response (lambda/signup-guard).
/// The secret lives in SSM Parameter Store as a SecureString that the owner creates by hand; CDK never sees its value.
/// </summary>
public class SignupGuardLambda : Construct
{
    /// <summary>Owner creates this parameter (see docs/turnstile.md).</summary>
    public const string SecretParameterName = "/anthonyjamespearson/turnstile/secret";

    public Function Function { get; }

    internal SignupGuardLambda(Construct scope, string id, SignupGuardLambdaProps props) : base(scope, id)
    {
        var stack = Stack.Of(this);

        Function = new Function(this, "Function", new FunctionProps
        {
            Runtime = Runtime.NODEJS_24_X,
            Handler = "index.handler",
            // Built by `npm run build:signup-guard`.
            Code = Code.FromAsset("./lambda/signup-guard/dist"),
            MemorySize = 256,
            Timeout = Duration.Seconds(10),
            Environment = new Dictionary<string, string>
            {
                { "TURNSTILE_SECRET_PARAM", SecretParameterName },
                { "ALLOWED_HOSTNAMES", $"{props.DomainName},www.{props.DomainName}" }
            }
        });

        Function.AddToRolePolicy(new PolicyStatement(new PolicyStatementProps
        {
            Actions = new[] { "ssm:GetParameter" },
            Resources = new[]
            {
                stack.FormatArn(new ArnComponents
                {
                    Service = "ssm",
                    Resource = "parameter",
                    ResourceName = SecretParameterName.TrimStart('/')
                })
            }
        }));

        // SecureString default key (alias/aws/ssm) is AWS managed: allow decrypt only through SSM.
        Function.AddToRolePolicy(new PolicyStatement(new PolicyStatementProps
        {
            Actions = new[] { "kms:Decrypt" },
            Resources = new[] { stack.FormatArn(new ArnComponents { Service = "kms", Resource = "key", ResourceName = "*" }) },
            Conditions = new Dictionary<string, object>
            {
                { "StringEquals", new Dictionary<string, string> { { "kms:ViaService", $"ssm.{stack.Region}.amazonaws.com" } } }
            }
        }));
    }
}
