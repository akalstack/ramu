# Shipping an app

Go from one sentence in a **project** or **New thread** to a live app on your own accounts, with previews for every later change. Ramu hosts nothing: the repository, hosting, database and their bills stay yours.

Ask for everything at once ("build a booking page for my barbershop and put it live") and the agent runs steps 1 to 4 without stopping. It stops only for your decisions: its first questions, a token or secret on a masked card and, outside Full access, the first production deploy. Or take the steps one at a time.

## 1. Say what you want

Ask in a project, or in New thread with **Choose for me** or **No repository**. The agent asks what it can't work out itself and chooses the tools, or uses the ones you name.

## 2. The repository

When the work needs its own repository, the agent creates an empty one: a folder with a Git repository, beside your other repositories (or where you choose). The work continues there, in the same thread when it had no repository; a project offers to start a thread in it. The agent can run the dev server as a [background command](background-work.md#background-commands) and open the app in the [browser](browser-and-computer.md#browser) so you can watch. To have it keep going until something is done, give the thread a [goal](goals.md). Build, test and run commands in an optional `ramu.json` ([Configuration](configuration.md#repository-settings)) can tell later threads how to work on it; an agent may offer to add the file, and does so only when you say yes.

When it needs something only you know, such as an API key, it asks with a masked card ([Secrets agents ask for](working-with-agents.md#secrets-agents-ask-for)).

## 3. Put it on GitHub

**Publish to GitHub** in the **Git** menu of **Changes** creates a private repository on your account and pushes. Asked to put the repository live, the agent does this itself (asking first outside Full access).

## 4. Deploy

Ask the agent to deploy. It picks a platform that suits the stack (Vercel, Netlify, Railway, Cloudflare, Fly.io and others) and asks for a token when it needs one ([Deploying](deploy.md#deploying)).

- **Previews** follow the thread's access mode.
- **Production** asks first outside Full access.

## 5. Every later change

Ask a thread for the change. The agent commits it on the thread's branch, and pushes or opens a pull request when you ask ([Finished work](git-hosting.md#finished-work)). After a push or merge, Ramu follows the checks and wakes the thread with failing logs or deploy links ([After a push](deploy.md#after-a-push)).

## Existing repositories

Every step works on its own: ask any repository's agent to deploy.
