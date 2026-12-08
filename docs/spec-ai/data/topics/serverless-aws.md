---
type: topic
tags: [aws, serverless, cdk, lambda, cloudfront, s3, cognito, ses, cost, infrastructure]
updated: 2026-12-07
---
## Q: Why serverless on AWS?
A: Static first. This site's compiled files sit in S3 behind CloudFront, so there are no servers to babysit and no scaling worries. It costs about $25 a year to run, against $50 to $100 or more for a traditional host with servers, databases and load balancers.

## Q: Why write infrastructure in C# with CDK?
A: Every resource, from buckets to distributions to Lambdas and API gateways, is code he can version, review and deploy with a single command. He rarely needs the AWS console, mainly for one-time setup like SES domain verification.

## Q: How does sign-in work on this site?
A: Cognito handles email sign-in. A custom message Lambda intercepts Cognito's email triggers and sends branded emails with verification links to a custom API, which confirms the user and redirects back to the site, so people never have to type a code and find their way back.

## Q: What did you build with serverless C#?
A: A serverless lead-management SPA with .NET Blazor and AWS, using C# for both frontend and backend and deploying everything with one command.
