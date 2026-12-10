using System.Collections.Generic;
using Amazon.CDK;
using Amazon.CDK.AWS.Apigatewayv2;
using Amazon.CDK.AwsApigatewayv2Authorizers;
using Amazon.CDK.AwsApigatewayv2Integrations;
using Amazon.CDK.AWS.Budgets;
using Amazon.CDK.AWS.CloudWatch;
using Amazon.CDK.AWS.CloudWatch.Actions;
using Amazon.CDK.AWS.Cognito;
using Amazon.CDK.AWS.DynamoDB;
using Amazon.CDK.AWS.Events;
using LambdaFunction = Amazon.CDK.AWS.Events.Targets.LambdaFunction;
using Amazon.CDK.AWS.IAM;
using Amazon.CDK.AWS.Lambda;
using Amazon.CDK.AWS.Logs;
using Amazon.CDK.AWS.SNS;
using Amazon.CDK.AWS.SNS.Subscriptions;
using Constructs;

namespace Infrastructure.Constructs.PersonaChatConstructs;

internal class PersonaChatConstructProps
{
    public string Name { get; set; }
    public string DomainName { get; set; }
    public UserPool UserPool { get; set; }
    public UserPoolClient UserPoolClient { get; set; }
    /// <summary>Budget alert address (CDK context "budgetAlertEmail"). When empty the budget resources are skipped.</summary>
    public string BudgetAlertEmail { get; set; }
}

/// <summary>
/// AI persona chat backend (docs/spec-ai/spec.md): HTTP API with a Cognito JWT authorizer -> Lambda "persona-chat",
/// two DynamoDB tables (counters, transcripts), 14-day logs, and a $5 monthly Bedrock budget.
/// </summary>
public class PersonaChatConstruct : Construct
{
    // Nova Micro on demand. The Lambda reads MODEL_ID from env, and IAM is scoped to this exact model.
    private const string ModelId = "amazon.nova-micro-v1:0";

    // Cost constants. Keep in sync with lambda/persona-chat/src/budget.ts (a test compares them).
    // Worst-case cost per turn = MaxInputTokens x input price + MaxOutputTokens x output price. The persona build fails
    // when the worst-case input exceeds MaxInputTokens. Prices are Nova Micro on demand in nano-dollars per token
    // ($0.035 and $0.14 per 1M tokens). 6,000 x 35 + 300 x 140 = 252,000 nano-dollars = $0.000252 per turn.
    private const int MaxInputTokens = 6000;
    private const int MaxOutputTokens = 300;
    private const long InputNanoUsdPerToken = 35;
    private const long OutputNanoUsdPerToken = 140;
    private const long ModelBudgetNanoUsd = 4_000_000_000; // $4.00 of the $5 budget; $1 is left for infra and error
    private const int BudgetDays = 31;

    // Global daily cap = floor($4.00 / 31 days / worst-case cost per turn) = floor(4e9 / 31 / 252,000) = 512 turns/day,
    // so even a day at the cap with the largest allowed prompts stays within the $4 model share (spec section 9).
    private const int GlobalDailyCap =
        (int)(ModelBudgetNanoUsd / BudgetDays / (MaxInputTokens * InputNanoUsdPerToken + MaxOutputTokens * OutputNanoUsdPerToken));

    public string ApiOrigin { get; }

    internal PersonaChatConstruct(Construct scope, string id, PersonaChatConstructProps props) : base(scope, id)
    {
        // Counters: tiny, TTL-expired items. Transcripts: personal data kept 90 days (TTL attribute "expiresAt").
        // Encryption at rest with the AWS managed key. Point-in-time recovery is OFF on purpose: backups would
        // outlive the 90-day promise (spec section 11). DESTROY so deleting the stack also deletes the chats.
        var countersTable = NewTable("CountersTable", "persona-chat-counters", "pk", null);
        var transcriptsTable = NewTable("TranscriptsTable", "persona-chat-transcripts", "pk", "sk");

        var logGroup = new LogGroup(this, "LogGroup", new LogGroupProps
        {
            LogGroupName = "/aws/lambda/persona-chat",
            Retention = RetentionDays.TWO_WEEKS,
            RemovalPolicy = RemovalPolicy.DESTROY
        });

        var modelArn = Stack.Of(this).FormatArn(new ArnComponents
        {
            Service = "bedrock",
            Account = "",
            Resource = "foundation-model",
            ResourceName = ModelId
        });

        // Hand-built role: no AWSLambdaBasicExecutionRole (it allows CreateLogGroup on *). The chat Lambda cannot
        // read transcripts: PutItem on that table only, UpdateItem on counters only.
        var role = new Role(this, "Role", new RoleProps
        {
            AssumedBy = new ServicePrincipal("lambda.amazonaws.com"),
            InlinePolicies = new Dictionary<string, PolicyDocument>
            {
                ["persona-chat"] = new PolicyDocument(new PolicyDocumentProps
                {
                    Statements =
                    [
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["logs:CreateLogStream", "logs:PutLogEvents"],
                            Resources = [logGroup.LogGroupArn, $"{logGroup.LogGroupArn}:*"]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["bedrock:InvokeModel"],
                            Resources = [modelArn]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["dynamodb:UpdateItem"],
                            Resources = [countersTable.TableArn]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["dynamodb:PutItem"],
                            Resources = [transcriptsTable.TableArn]
                        })
                    ]
                })
            }
        });

        var function = new Function(this, "Function", new FunctionProps
        {
            FunctionName = "persona-chat",
            Runtime = Runtime.NODEJS_24_X,
            Handler = "index.handler",
            // Built by `npm run build:persona-chat` (esbuild bundle + persona-bundle.json).
            Code = Code.FromAsset("./lambda/persona-chat/dist"),
            Role = role,
            MemorySize = 512,
            Timeout = Duration.Seconds(15),
            // Caps spend rate (spec section 9, layer 2). Needs at least 5 + 10 unreserved account concurrency.
            ReservedConcurrentExecutions = 5,
            LogGroup = logGroup,
            Environment = new Dictionary<string, string>
            {
                { "MODEL_ID", ModelId },
                { "MAX_TOKENS", MaxOutputTokens.ToString() },
                { "COUNTERS_TABLE", countersTable.TableName },
                { "TRANSCRIPTS_TABLE", transcriptsTable.TableName },
                { "COGNITO_CLIENT_ID", props.UserPoolClient.UserPoolClientId },
                { "PERSONA_SOURCE", "bundle" },
                { "DAILY_USER_CAP", "20" },
                { "MONTHLY_USER_CAP", "200" },
                { "MINUTE_USER_CAP", "3" },
                { "GLOBAL_DAILY_CAP", GlobalDailyCap.ToString() },
                { "TRANSCRIPT_TTL_DAYS", "90" }
            }
        });

        // HTTP API. The JWT authorizer validates issuer, expiry and client_id/aud on the Cognito token.
        var authorizer = new HttpJwtAuthorizer(
            "CognitoAuthorizer",
            $"https://cognito-idp.{Stack.Of(this).Region}.amazonaws.com/{props.UserPool.UserPoolId}",
            new HttpJwtAuthorizerProps
            {
                JwtAudience = [props.UserPoolClient.UserPoolClientId]
            });

        var api = new HttpApi(this, "Api", new HttpApiProps
        {
            ApiName = $"{props.Name}-persona-chat",
            Description = "AI persona chat",
            CreateDefaultStage = false,
            CorsPreflight = new CorsPreflightOptions
            {
                AllowOrigins = [$"https://{props.DomainName}"],
                AllowMethods = [CorsHttpMethod.POST, CorsHttpMethod.DELETE, CorsHttpMethod.OPTIONS],
                AllowHeaders = ["authorization", "content-type"],
                MaxAge = Duration.Hours(1)
            }
        });

        var stage = new HttpStage(this, "DefaultStage", new HttpStageProps
        {
            HttpApi = api,
            AutoDeploy = true,
            StageName = "$default",
            // Per-route throttle (spec section 8). Per-user burst is enforced in the Lambda counters.
            Throttle = new ThrottleSettings { RateLimit = 2, BurstLimit = 5 }
        });

        // Tighter per-route throttle for the rarely used, destructive account deletion route.
        ((CfnStage)stage.Node.DefaultChild).RouteSettings = new Dictionary<string, object>
        {
            ["DELETE /account"] = new Dictionary<string, object> { ["ThrottlingRateLimit"] = 1, ["ThrottlingBurstLimit"] = 2 }
        };

        api.AddRoutes(new AddRoutesOptions
        {
            Path = "/chat",
            Methods = [Amazon.CDK.AWS.Apigatewayv2.HttpMethod.POST],
            Integration = new HttpLambdaIntegration("ChatIntegration", function),
            Authorizer = authorizer
        });

        // RouteSettings names the route by key, so the stage must update after the route exists.
        stage.Node.AddDependency(AddAccountDelete(props, api, authorizer, countersTable, transcriptsTable));

        ApiOrigin = api.ApiEndpoint;

        _ = new CfnOutput(this, "PersonaChatApiUrl", new CfnOutputProps
        {
            Value = $"{api.ApiEndpoint}/chat",
            Description = "Persona chat API URL"
        });

        AddBudget(props, role, function);
    }

    /// <summary>
    /// DELETE /account (self-service account deletion). Own Lambda and role: Query/BatchWriteItem on transcripts,
    /// Scan/BatchWriteItem on counters (hash-only table, so no Query), AdminDeleteUser on this pool only.
    /// The user comes only from the JWT authorizer claims.
    /// </summary>
    private HttpRoute[] AddAccountDelete(PersonaChatConstructProps props, HttpApi api, HttpJwtAuthorizer authorizer, Table countersTable, Table transcriptsTable)
    {
        var logGroup = new LogGroup(this, "AccountDeleteLogGroup", new LogGroupProps
        {
            LogGroupName = "/aws/lambda/account-delete",
            Retention = RetentionDays.TWO_WEEKS,
            RemovalPolicy = RemovalPolicy.DESTROY
        });

        var role = new Role(this, "AccountDeleteRole", new RoleProps
        {
            AssumedBy = new ServicePrincipal("lambda.amazonaws.com"),
            InlinePolicies = new Dictionary<string, PolicyDocument>
            {
                ["account-delete"] = new PolicyDocument(new PolicyDocumentProps
                {
                    Statements =
                    [
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["logs:CreateLogStream", "logs:PutLogEvents"],
                            Resources = [logGroup.LogGroupArn, $"{logGroup.LogGroupArn}:*"]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["dynamodb:Query", "dynamodb:BatchWriteItem"],
                            Resources = [transcriptsTable.TableArn]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["dynamodb:Scan", "dynamodb:BatchWriteItem"],
                            Resources = [countersTable.TableArn]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["cognito-idp:AdminDeleteUser"],
                            Resources = [props.UserPool.UserPoolArn]
                        })
                    ]
                })
            }
        });

        var function = new Function(this, "AccountDeleteFunction", new FunctionProps
        {
            FunctionName = "account-delete",
            Runtime = Runtime.NODEJS_24_X,
            Handler = "index.handler",
            // Built by `npm run build:account-delete` (esbuild bundle).
            Code = Code.FromAsset("./lambda/account-delete/dist"),
            Role = role,
            MemorySize = 256,
            Timeout = Duration.Seconds(30),
            LogGroup = logGroup,
            Environment = new Dictionary<string, string>
            {
                { "COUNTERS_TABLE", countersTable.TableName },
                { "TRANSCRIPTS_TABLE", transcriptsTable.TableName },
                { "USER_POOL_ID", props.UserPool.UserPoolId }
            }
        });

        return api.AddRoutes(new AddRoutesOptions
        {
            Path = "/account",
            Methods = [Amazon.CDK.AWS.Apigatewayv2.HttpMethod.DELETE],
            Integration = new HttpLambdaIntegration("AccountDeleteIntegration", function),
            Authorizer = authorizer
        });
    }

    private Table NewTable(string id, string name, string partitionKey, string sortKey)
    {
        var tableProps = new TableProps
        {
            TableName = name,
            PartitionKey = new Attribute { Name = partitionKey, Type = AttributeType.STRING },
            SortKey = sortKey == null ? null : new Attribute { Name = sortKey, Type = AttributeType.STRING },
            BillingMode = BillingMode.PAY_PER_REQUEST,
            TimeToLiveAttribute = "expiresAt",
            Encryption = TableEncryption.AWS_MANAGED,
            PointInTimeRecoverySpecification = new PointInTimeRecoverySpecification { PointInTimeRecoveryEnabled = false },
            RemovalPolicy = RemovalPolicy.DESTROY
        };
        return new Table(this, id, tableProps);
    }

    /// <summary>
    /// $5/month Bedrock budget: email alerts at 50/80/100% actual and 100% forecast through SNS, plus an automatic
    /// Budget Action at 100% that attaches a deny bedrock:InvokeModel policy to the Lambda role (spec section 9).
    /// Budgets lag by hours, so the DynamoDB global cap is the real-time stop.
    /// Re-enable: a rule detaches policy persona-chat-deny-bedrock from the Lambda role on the 1st of each month
    /// (00:15 UTC, after the budget resets). To re-enable earlier, detach it by hand (lambda/persona-chat/README.md).
    /// Also adds an alarm on Lambda errors to the same SNS topic.
    /// </summary>
    private void AddBudget(PersonaChatConstructProps props, Role lambdaRole, Function chatFunction)
    {
        if (string.IsNullOrWhiteSpace(props.BudgetAlertEmail))
        {
            Annotations.Of(this).AddWarningV2(
                "persona-chat:no-budget-email",
                "Context 'budgetAlertEmail' is not set: the $5 AWS Budget, SNS topic and Budget Action are NOT created. Pass --context budgetAlertEmail=you@example.com.");
            return;
        }

        const string budgetName = "persona-chat-monthly";

        var topic = new Topic(this, "BudgetTopic", new TopicProps { TopicName = "persona-chat-budget" });
        topic.AddSubscription(new EmailSubscription(props.BudgetAlertEmail));
        topic.AddToResourcePolicy(new PolicyStatement(new PolicyStatementProps
        {
            Principals = [new ServicePrincipal("budgets.amazonaws.com")],
            Actions = ["sns:Publish"],
            Resources = [topic.TopicArn],
            Conditions = new Dictionary<string, object>
            {
                ["StringEquals"] = new Dictionary<string, object> { ["aws:SourceAccount"] = Stack.Of(this).Account }
            }
        }));

        var errorsAlarm = new Alarm(this, "ErrorsAlarm", new AlarmProps
        {
            AlarmName = "persona-chat-errors",
            Metric = chatFunction.MetricErrors(new MetricOptions { Period = Duration.Minutes(5), Statistic = "Sum" }),
            Threshold = 1,
            EvaluationPeriods = 1,
            ComparisonOperator = ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
            TreatMissingData = TreatMissingData.NOT_BREACHING
        });
        errorsAlarm.AddAlarmAction(new SnsAction(topic));

        object[] Notifications()
        {
            var list = new List<object>();
            foreach (var (type, threshold) in new[] { ("ACTUAL", 50), ("ACTUAL", 80), ("ACTUAL", 100), ("FORECASTED", 100) })
            {
                list.Add(new CfnBudget.NotificationWithSubscribersProperty
                {
                    Notification = new CfnBudget.NotificationProperty
                    {
                        NotificationType = type,
                        ComparisonOperator = "GREATER_THAN",
                        Threshold = threshold,
                        ThresholdType = "PERCENTAGE"
                    },
                    Subscribers = new object[]
                    {
                        new CfnBudget.SubscriberProperty { SubscriptionType = "SNS", Address = topic.TopicArn }
                    }
                });
            }
            return list.ToArray();
        }

        var budget = new CfnBudget(this, "Budget", new CfnBudgetProps
        {
            Budget = new CfnBudget.BudgetDataProperty
            {
                BudgetName = budgetName,
                BudgetType = "COST",
                TimeUnit = "MONTHLY",
                BudgetLimit = new CfnBudget.SpendProperty { Amount = 5, Unit = "USD" },
                // Amazon Nova on-demand usage is billed under the "Amazon Bedrock" service. A cost-allocation tag
                // filter is not added: Bedrock on-demand usage carries no tag, so it would match nothing.
                CostFilters = new Dictionary<string, object> { ["Service"] = new[] { "Amazon Bedrock" } }
            },
            NotificationsWithSubscribers = Notifications()
        });

        var denyPolicy = new ManagedPolicy(this, "DenyBedrockPolicy", new ManagedPolicyProps
        {
            ManagedPolicyName = "persona-chat-deny-bedrock",
            Document = new PolicyDocument(new PolicyDocumentProps
            {
                Statements =
                [
                    new PolicyStatement(new PolicyStatementProps
                    {
                        Effect = Effect.DENY,
                        Actions = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
                        Resources = ["*"]
                    })
                ]
            })
        });

        var actionRole = new Role(this, "BudgetActionRole", new RoleProps
        {
            AssumedBy = new ServicePrincipal("budgets.amazonaws.com"),
            InlinePolicies = new Dictionary<string, PolicyDocument>
            {
                ["attach-deny"] = new PolicyDocument(new PolicyDocumentProps
                {
                    Statements =
                    [
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["iam:AttachRolePolicy", "iam:DetachRolePolicy"],
                            Resources = [lambdaRole.RoleArn],
                            Conditions = new Dictionary<string, object>
                            {
                                ["ArnEquals"] = new Dictionary<string, object> { ["iam:PolicyARN"] = denyPolicy.ManagedPolicyArn }
                            }
                        })
                    ]
                })
            }
        });

        var action = new CfnBudgetsAction(this, "BudgetAction", new CfnBudgetsActionProps
        {
            BudgetName = budgetName,
            NotificationType = "ACTUAL",
            ActionType = "APPLY_IAM_POLICY",
            ActionThreshold = new CfnBudgetsAction.ActionThresholdProperty { Type = "PERCENTAGE", Value = 100 },
            ApprovalModel = "AUTOMATIC",
            ExecutionRoleArn = actionRole.RoleArn,
            Definition = new CfnBudgetsAction.DefinitionProperty
            {
                IamActionDefinition = new CfnBudgetsAction.IamActionDefinitionProperty
                {
                    PolicyArn = denyPolicy.ManagedPolicyArn,
                    Roles = [lambdaRole.RoleName]
                }
            },
            Subscribers = new object[]
            {
                new CfnBudgetsAction.SubscriberProperty { Type = "EMAIL", Address = props.BudgetAlertEmail }
            }
        });
        action.AddDependency(budget);

        AddMonthlyReset(lambdaRole, denyPolicy);
    }

    /// <summary>
    /// On the 1st (00:15 UTC) a tiny Lambda detaches the deny policy, so the chat comes back with the new budget month.
    /// Its role can only call iam:DetachRolePolicy on the chat role with that one policy ARN.
    /// </summary>
    private void AddMonthlyReset(Role lambdaRole, ManagedPolicy denyPolicy)
    {
        var logGroup = new LogGroup(this, "ResetLogGroup", new LogGroupProps
        {
            LogGroupName = "/aws/lambda/persona-chat-budget-reset",
            Retention = RetentionDays.TWO_WEEKS,
            RemovalPolicy = RemovalPolicy.DESTROY
        });

        var resetRole = new Role(this, "ResetRole", new RoleProps
        {
            AssumedBy = new ServicePrincipal("lambda.amazonaws.com"),
            InlinePolicies = new Dictionary<string, PolicyDocument>
            {
                ["reset"] = new PolicyDocument(new PolicyDocumentProps
                {
                    Statements =
                    [
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["logs:CreateLogStream", "logs:PutLogEvents"],
                            Resources = [logGroup.LogGroupArn, $"{logGroup.LogGroupArn}:*"]
                        }),
                        new PolicyStatement(new PolicyStatementProps
                        {
                            Actions = ["iam:DetachRolePolicy"],
                            Resources = [lambdaRole.RoleArn],
                            Conditions = new Dictionary<string, object>
                            {
                                ["ArnEquals"] = new Dictionary<string, object> { ["iam:PolicyARN"] = denyPolicy.ManagedPolicyArn }
                            }
                        })
                    ]
                })
            }
        });

        var reset = new Function(this, "ResetFunction", new FunctionProps
        {
            FunctionName = "persona-chat-budget-reset",
            Runtime = Runtime.NODEJS_24_X,
            Handler = "index.handler",
            Role = resetRole,
            Timeout = Duration.Seconds(10),
            LogGroup = logGroup,
            Environment = new Dictionary<string, string>
            {
                { "ROLE_NAME", lambdaRole.RoleName },
                { "POLICY_ARN", denyPolicy.ManagedPolicyArn }
            },
            Code = Code.FromInline(
                "const { IAMClient, DetachRolePolicyCommand } = require('@aws-sdk/client-iam');\n" +
                "exports.handler = async () => {\n" +
                "  try {\n" +
                "    await new IAMClient({}).send(new DetachRolePolicyCommand({ RoleName: process.env.ROLE_NAME, PolicyArn: process.env.POLICY_ARN }));\n" +
                "    console.log('detached');\n" +
                "  } catch (e) { if (e.name !== 'NoSuchEntityException') throw e; console.log('not attached'); }\n" +
                "};")
        });

        _ = new Rule(this, "ResetRule", new RuleProps
        {
            Schedule = Schedule.Cron(new CronOptions { Minute = "15", Hour = "0", Day = "1" }),
            Targets = [new LambdaFunction(reset)]
        });
    }
}
