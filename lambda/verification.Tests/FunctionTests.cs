using Amazon.CognitoIdentityProvider.Model;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.Lambda.TestUtilities;
using VerificationLambda;
using Xunit;

namespace VerificationLambda.Tests;

public class FunctionTests
{
    // Input validation rejects before any Cognito call, so no client is needed.
    private static Function NewFunction() => new(null!, "client", "https://example.com");

    private static Task<APIGatewayProxyResponse> Call(Dictionary<string, string>? query) =>
        NewFunction().FunctionHandler(new APIGatewayProxyRequest { QueryStringParameters = query }, new TestLambdaContext());

    [Fact]
    public async Task NoQuery_Is400() => Assert.Equal(400, (await Call(null)).StatusCode);

    [Fact]
    public async Task MissingCode_Is400() =>
        Assert.Equal(400, (await Call(new() { ["username"] = "abc" })).StatusCode);

    [Theory]
    [InlineData("abc", "12345")]
    [InlineData("abc", "1234567")]
    [InlineData("abc", "12345a")]
    [InlineData("bad name!", "123456")]
    public async Task MalformedInput_Is400(string username, string code) =>
        Assert.Equal(400, (await Call(new() { ["username"] = username, ["code"] = code })).StatusCode);

    [Fact]
    public void CodeErrors_Map400() =>
        Assert.Equal(400, Function.MapError(new CodeMismatchException("x")).StatusCode);

    [Fact]
    public void ExpiredCode_Maps400() =>
        Assert.Equal(400, Function.MapError(new ExpiredCodeException("x")).StatusCode);

    [Fact]
    public void UserNotFound_Maps400() =>
        Assert.Equal(400, Function.MapError(new UserNotFoundException("x")).StatusCode);

    [Fact]
    public void Throttle_Maps429() =>
        Assert.Equal(429, Function.MapError(new TooManyRequestsException("x")).StatusCode);

    [Fact]
    public void Unknown_Maps500() =>
        Assert.Equal(500, Function.MapError(new InvalidOperationException("x")).StatusCode);
}
