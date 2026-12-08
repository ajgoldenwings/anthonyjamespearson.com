---
type: topic
tags: [dotnet, csharp, blazor, entity-framework, aspnet, authorization, sql]
updated: 2026-12-07
---
## Q: What is your .NET experience?
A: About 9+ years with .NET and Entity Framework and 10 years with SQL. He works in ASP.NET Core and Blazor, and uses C# for AWS CDK infrastructure as well.

## Q: How do you handle role-based access in ASP.NET Core?
A: In a 2018 article he argued against checking the role in each action, which duplicates code. Instead use the Authorize attribute with a policy, a requirement class with a parameter and an authorization handler registered in startup, so tenant membership types like Owner are enforced in one place.

## Q: Why Blazor?
A: It lets him use one language, C#, for both the frontend and the backend of a serverless app.
