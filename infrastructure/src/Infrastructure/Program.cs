using Amazon.CDK;
using System;
using System.IO;
using System.Linq;

namespace Infrastructure;

sealed class Program
{
    public static void Main(string[] args)
    {
        var app = new App();

        var account = (string)app.Node.TryGetContext("account");
        var region = (string)app.Node.TryGetContext("region");
        var name = (string)app.Node.TryGetContext("name");

        Console.WriteLine($"Values from context tree: account={account}, region={region}, name={name}");

        PreFlightChecklist(app);

        var stackName = new string(name.Where(char.IsLetterOrDigit).ToArray());

        new InfrastructureStack(app, "Infrastructure-Stack-Id-" + stackName, new InfrastructureStackProps
        {
            DomainName = name,
            BudgetAlertEmail = (string)app.Node.TryGetContext("budgetAlertEmail"),
            TurnstileEnabled = IsTurnstileEnabled(app),
            Env = new Amazon.CDK.Environment
            {
                Account = string.IsNullOrEmpty(account) ? System.Environment.GetEnvironmentVariable("CDK_DEFAULT_ACCOUNT") : account,
                Region = string.IsNullOrEmpty(region) ? System.Environment.GetEnvironmentVariable("CDK_DEFAULT_REGION") : region,
            },
            Name = "Infrastructure-Stack-Name-" + stackName,
        });
        app.Synth();
    }

    /// <summary>On by default. Pass --context turnstileEnabled=false to deploy without the pre-sign-up trigger.</summary>
    private static bool IsTurnstileEnabled(App app) =>
        !string.Equals(app.Node.TryGetContext("turnstileEnabled")?.ToString(), "false", StringComparison.OrdinalIgnoreCase);

    private static void PreFlightChecklist(App app)
    {
        var name = (string)app.Node.TryGetContext("name");

        if (string.IsNullOrEmpty(name))
        {
            throw new ArgumentException("The value {name} was not found. Sample: 'cdk deploy --context name={name}'");
        }

        if (!Directory.Exists("./lambda/persona-chat/dist"))
        {
            throw new DirectoryNotFoundException("The folder './lambda/persona-chat/dist' does not exist. Run 'npm run build:persona-chat' first.");
        }

        if (IsTurnstileEnabled(app) && !Directory.Exists("./lambda/signup-guard/dist"))
        {
            throw new DirectoryNotFoundException("The folder './lambda/signup-guard/dist' does not exist. Run 'npm run build:signup-guard' first.");
        }

        if (!Directory.Exists("./website/dist/website/browser"))
        {
            throw new FileNotFoundException("The folder './website/dist/website/browser' does not exist. Run 'npm run build' in the website directory first. Contents in this folder are copied into an S3 Bucket.");
        }
    }
}
