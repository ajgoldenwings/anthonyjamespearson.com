---
type: articles-digest
updated: 2026-12-07
---
## The Tax Calculator That Built Itself (2026)
- Path: /articles/2026-01-09_The-Tax-Calculator-That-Built-Itself
- Summary: Anthony wanted to see how tax burden changes state by state, found existing calculators clunky and single-state, and asked an AI to build one. A couple of hours later he had a working app comparing income tax across all 50 states and income ranges with interactive charts, tests and solid infrastructure. He coded less than 1% himself. He reflects on what it means when anyone can build software, while noting he still played product manager, designer and tester, and that the AI can produce subpar code on look and feel.
- Key opinions:
  - AI expands who can be a developer rather than replacing developers.
  - Humans must still know what they want and judge the output.
  - Many frameworks still demand deep knowledge, though AI bridges some of the gap.

## My Current State of Infrastructure (2026)
- Path: /articles/2026-02-19_My-Current-State-of-Infrastructure
- Summary: A build log for this site's serverless architecture. It is a static single-page app in S3 behind CloudFront, with all infrastructure defined in C# using AWS CDK. A custom Lambda intercepts Cognito emails to send branded verification links, and SES sends mail from his own domain. The whole setup costs under $5 a month versus $50 to $100 or more for traditional hosting. He built it with help from Kiro and says the site now runs itself.
- Key opinions:
  - Static first, serverless, infrastructure as code with one-command deploys.
  - Use battle-tested third-party tools rather than rebuilding features.
  - Modern cloud tooling lets non-specialists build production-grade infrastructure.

## My Reactions to React (2017)
- Path: /articles/2017-11-25_My-Reactions-to-React
- Summary: After a couple of hours with React's Tic-Tac-Toe tutorial, Anthony shares first impressions as a Polymer developer. He likes the fewer tools to install, the strong focus on state and history, and easy components, but wants guidance on splitting components into files. He sees many similarities with Polymer and, because React uses well-established standards and a large community, expects it to be worth learning, without abandoning his existing work.
- Key opinions:
  - Pick technology that is widely used and has a big community.
  - React and Polymer differ more in syntax than in ideas.

## Membership Role Policy-Based Authorization in ASP.NET Core (2018)
- Path: /articles/2018-05-20_Membership-Role-Policy-Based-Authorization-in-ASP-NET-Core
- Summary: For a multi-tenant app where organizations are tenants and users hold memberships with types like Owner, he shows how to restrict organization pages. Rather than checking roles in every action and redirecting, he uses the Authorize attribute with a policy, a requirement class that takes a parameter, and an authorization handler registered in startup. Users without authorization are sent to a separate page.
- Key opinions:
  - Do not duplicate authorization checks in each action.
  - Centralize access rules in policies and handlers.

## How to Create an Event Firebase and React Single Page Web App: Day 0 (2017)
- Path: /articles/2017-12-17_How-to-Create-an-Event-Firebase-and-React-Single-Page-Web-App-Day0
- Summary: The first part of a tutorial series for people who know a little web development and want to build a single-page app from scratch. The series plans an event list, authentication, a domain, camera and GPS access, and item associations. Day 0 sets up Node.js, Firebase and React to get something running locally and deployed, kept basic but expandable.
- Key opinions:
  - Firebase is scalable, has built-in tools and is free to start.
  - Getting something deployed fast is easier than most people expect.

## Learning More React by Creating a Madlib (2018)
- Path: /articles/2018-03-04_Learning-More-React-by-Creating-a-Madlib
- Summary: A short post presenting a Madlib web app built with React and Material-UI, with the source on GitHub. Most of it lives in one Vertical Linear Stepper component of close to 400 lines that he wishes he had more time to break up. He suggests it could grow into a full Madlib website.
- Key opinions:
  - Learn a framework by building something fun.
  - Large components should be split up.

## A Blog Is Reborn (2017)
- Path: /articles/2017-10-15_A-Blog-Is-Reborn
- Summary: He relaunches his blog after a long gap. Posting had been slow because each post meant hand-writing HTML and putting it into a JSON object in a Google Polymer Shop template site. He rebuilt it in Polymer with cleaner web components and Markdown documents for posts.
- Key opinions:
  - A painful publishing workflow stops you writing.
  - Markdown is the right format for blog posts.

## Building a Site with Markdown Document Pages and Polymer (2017)
- Path: /articles/2017-10-21_Building-a-Site-with-Markdown-Document-Pages-and-Polymer
- Summary: A walkthrough of building a Polymer 2 site whose pages are Markdown documents. He argues Markdown cuts HTML complexity, lets you write what you want without CSS worries, and treats posts as posts instead of JSON-injected HTML. Steps: install Node.js and the Polymer CLI, init an app, add pages, and turn them into Markdown components.
- Key opinions:
  - Markdown beats plain HTML for content pages.
  - Editors like VS Code make Markdown preview easy.

## Dynamically Loading Pages From Navigation Links (2016)
- Path: /articles/2016-06-25_Dynamically-Loading-Pages-From-Navigation-Links
- Summary: Solves the repeated menu and footer problem by loading page fragments into a container with a small jQuery script that reacts to URL hash changes. He builds a siteloader file with functions to read the hash, map it to a page and load it, and notes you need a local web server to avoid origin problems. Files are on GitHub.
- Key opinions:
  - Do not copy menus and footers into every page.
  - Standard JavaScript works, but jQuery is a fine convenience.

## Creating Your First Website With IIS (2016)
- Path: /articles/2016-05-14_Creating-Your-First-Website-With-IIS
- Summary: His first post. He recommends learning HTML, CSS, JavaScript and a framework like Bootstrap, using several sources and searching since your questions have been asked. Then he shows how to enable IIS on Windows, point a site at a folder, and add a custom local hostname by editing the hosts file.
- Key opinions:
  - The foremost thing is to have fun.
  - Learn the basics first, then pick a framework.

## Creating an AWS Account (2016)
- Path: /articles/2016-05-15_Creating-an-AWS-Account
- Summary: A short introduction to AWS as the place for everything cloud. He explains the free tier, that you pay only for what you use, and that registering a domain later costs money. He chose AWS over Azure because AWS accepted a debit card.
- Key opinions:
  - The free tier is enough to start experimenting.
  - Signing up is as simple as any web account.

## Upload Site to S3 (2016)
- Path: /articles/2016-05-16_Upload-Site-to-S3
- Summary: Free hosts often force their domain or add a watermark, so he shows hosting a static site on S3 within the free tier. Create two buckets named for the domain and the www version, check the name in Route 53, upload files, enable static website hosting with an index document, and add a bucket policy for public read.
- Key opinions:
  - Static hosting on S3 is cheap and avoids host lock-in.
  - Own your domain name.

## Register Domain With Route 53 and Direct it to S3 (2016)
- Path: /articles/2016-05-18_Register-Domain-With-Route-52-and-Direct-it-to-S3
- Summary: Walks through buying a domain in Route 53, then creating alias records for the www and non-www names pointing to S3 website endpoints, and redirecting the non-www bucket to the www one. He says it gets easy after a couple of times, taking one to two hours, and suggests hiding contact information on registration.
- Key opinions:
  - Hide domain contact info to avoid spam.
  - Redirect one hostname to the other so both work.

## Start Server Instance With EC2 (2016)
- Path: /articles/2016-05-23_Start-Server-Instance-With-EC2
- Summary: A setup post for later tutorials. He does not give every step, instead linking good guides for launching a Windows EC2 instance, noting requirements such as using Windows and the US East region for the AWS Certificate Manager at the time, and using the free tier where possible.
- Key opinions:
  - Follow a good tutorial rather than rewriting one.
