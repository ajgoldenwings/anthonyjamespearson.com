using Amazon.Lambda.Core;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.CognitoIdentityProvider;
using Amazon.CognitoIdentityProvider.Model;
using System.Text.Json;
using System.Text.RegularExpressions;

[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]
[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("VerificationLambda.Tests")]

namespace VerificationLambda;

public partial class Function
{
    internal const string InvalidLinkMessage = "This verification link is invalid or has expired. Please request a new code.";

    private readonly IAmazonCognitoIdentityProvider _cognitoClient;
    private readonly string _clientId;
    private readonly string _websiteUrl;

    public Function() : this(
        new AmazonCognitoIdentityProviderClient(),
        Environment.GetEnvironmentVariable("CLIENT_ID") ?? throw new Exception("CLIENT_ID not set"),
        Environment.GetEnvironmentVariable("WEBSITE_URL") ?? throw new Exception("WEBSITE_URL not set"))
    {
    }

    internal Function(IAmazonCognitoIdentityProvider cognitoClient, string clientId, string websiteUrl)
    {
        _cognitoClient = cognitoClient;
        _clientId = clientId;
        _websiteUrl = websiteUrl;
    }

    // Cognito usernames here are UUIDs (email sign-in alias); the code is the 6-digit {####} code.
    [GeneratedRegex(@"^[\w\-\.@+]{1,128}$")]
    private static partial Regex UsernamePattern();

    [GeneratedRegex(@"^\d{6}$")]
    private static partial Regex CodePattern();

    public async Task<APIGatewayProxyResponse> FunctionHandler(APIGatewayProxyRequest request, ILambdaContext context)
    {
        // Never log the request: it contains the confirmation code.
        var query = request.QueryStringParameters;
        if (query == null ||
            !query.TryGetValue("username", out var username) || string.IsNullOrEmpty(username) ||
            !query.TryGetValue("code", out var code) || string.IsNullOrEmpty(code))
        {
            return CreateResponse(400, "Missing username or code parameter");
        }

        if (!UsernamePattern().IsMatch(username) || !CodePattern().IsMatch(code))
        {
            return CreateResponse(400, InvalidLinkMessage);
        }

        try
        {
            // ConfirmSignUp checks the code, so a guessed username alone cannot confirm an account.
            // The pool auto-verifies email, so a successful confirmation also marks the email verified.
            await _cognitoClient.ConfirmSignUpAsync(new ConfirmSignUpRequest
            {
                ClientId = _clientId,
                Username = username,
                ConfirmationCode = code
            });
            context.Logger.LogLine("User confirmed");
            return Redirect();
        }
        catch (NotAuthorizedException)
        {
            // Cognito answers this when the user is already CONFIRMED.
            context.Logger.LogLine("User already confirmed");
            return Redirect();
        }
        catch (Exception ex)
        {
            context.Logger.LogLine($"Verification failed: {ex.GetType().Name}");
            return MapError(ex);
        }
    }

    internal static APIGatewayProxyResponse MapError(Exception ex) => ex switch
    {
        UserNotFoundException => CreateResponse(400, "Verification Failed: User not found"),
        CodeMismatchException or ExpiredCodeException or InvalidParameterException
            => CreateResponse(400, InvalidLinkMessage),
        TooManyRequestsException or TooManyFailedAttemptsException or LimitExceededException
            => CreateResponse(429, "Too many attempts. Please try again later."),
        _ => CreateResponse(500, "Verification failed. Please try again later.")
    };

    private APIGatewayProxyResponse Redirect() => new()
    {
        StatusCode = 302,
        Headers = new Dictionary<string, string>
        {
            { "Location", $"{_websiteUrl}/account/verification-success" }
        }
    };

    internal static APIGatewayProxyResponse CreateResponse(int statusCode, string message) => new()
    {
        StatusCode = statusCode,
        Body = JsonSerializer.Serialize(new { message }),
        Headers = new Dictionary<string, string>
        {
            { "Content-Type", "application/json" }
        }
    };
}
