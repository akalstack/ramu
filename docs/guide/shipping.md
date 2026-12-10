# Shipping an app

Go from one sentence in **New thread** to a live app on your own accounts, with CI and previews for every later change. Ramu hosts nothing: the repository, hosting, database and their bills stay yours.

Ask for everything at once ("build a booking page for my barbershop and put it live") and the agent runs steps 1 to 4 without stopping. It stops only for your decisions: its first questions, a token or secret on a masked card, and the first production deploy. Or take the steps one at a time.

## 1. Start something new

Describe what you want in New thread. With **Choose for me**, new work gets its own project; you can also pick **New project…** in the Project picker and name it.

The agent asks only what it cannot infer, then picks a current, maintained stack (or the one you name). It follows the framework's official setup at its latest stable release, never a beta or nightly.

## 2. The project

Ramu creates the folder beside your other repositories (or where you choose). The agent scaffolds the project, writes its dev, build, test and quick-check commands to `ramu.json` ([Configuration](configuration.md#repository-settings)) and commits. The thread works toward a [goal](goals.md), runs the dev server as a [background command](background-work.md#background-commands) and opens the app in the [browser](browser-and-computer.md#browser) so you can watch.

When it needs something only you know, such as an API key, it asks with a masked card ([Secrets agents ask for](working-with-agents.md#secrets-agents-ask-for)).

## 3. Put it on GitHub

**Publish to GitHub** in Source Control creates a private repository on your account and pushes. Asked to put the project live, the agent does this itself (asking first outside Full access).

## 4. Deploy

Ask the agent to deploy. It picks a platform that suits the stack (Vercel, Netlify, Railway, Cloudflare, Fly.io and others) and asks for a token when it needs one ([Deploying](deploy.md#deploying)).

- **Previews** follow the thread's access mode.
- **Production** asks first outside Full access. Migrations run before it, and a failed migration stops the deploy ([Migrations first](deploy.md#migrations-first)).

## 5. What the app needs

The project's [Live card](deploy.md#the-live-card) in **Threads** sets the rest from its **⋯** menu:

- **Live address**, which the host watches ([Live address and uptime](deploy.md#live-address-and-uptime)).
- **Production database**, for migrations.
- **Set up CI…**, which opens a pull request with a workflow built from the project's scripts ([Set up CI](git-hosting.md#set-up-ci)).

## 6. Every later change

When you add a project, Ramu asks once how its threads should end ([Shipping a change](git-hosting.md#shipping-a-change)), recommending:

- **Land on main (no PR)** when only you work on it and main isn't protected.
- **Merge pull request after checks** when others work on it or main is protected.
- **Live in production** when it has a live address.

Change it any time from **Delivery…**. Asked to ship, the agent fixes checks and handles review rounds until that finish line. After a push or merge, Ramu follows the checks and wakes the thread with failing logs or deploy links ([After a push](deploy.md#after-a-push)).

## 7. Keep it running

- **Uptime:** the host checks the live address every five minutes. After two failures Ramu starts a **Down:** thread, notifies you, and lists it in **Needs you** with **Fix it** ([Live address and uptime](deploy.md#live-address-and-uptime)).
- **Check it daily** in the Live card's menu adds a morning smoke-test routine.
- Ask any thread or channel how the app is doing, or see the Live card on the phone ([On the phone](deploy.md#on-the-phone)).

## Existing projects

Every step works on its own: ask any project's agent to deploy, use its Live card, or run **Set up CI…**.
