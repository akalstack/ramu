# Deploying an app

Agents deploy a project to a hosting platform on your own account. The app, its deployments, its database and their billing stay with the platform, and the repository stays a normal Git repository. Ramu has no code for any platform: an agent picks the platform and deploys with the platform's CLI or its MCP server ([Connectors](connectors.md)). Ramu keeps what an agent shouldn't decide alone: going to production, the migrations before it, and checking the result.

## Signing in to a platform

The agent signs in the way the platform's CLI or MCP server says. When it needs a token only you can give, such as `VERCEL_TOKEN`, it asks with a masked card that links to the page where you create one, and can keep it for later threads ([Secrets agents ask for](working-with-agents.md#secrets-agents-ask-for)).

## Deploying

Ask the project's agent to deploy. It writes the platform's own setup (`vercel.json`, `netlify.toml`, `railway.json`, `fly.toml`, `wrangler.jsonc`), commits it like any change, then deploys with the platform's CLI or its MCP tools. Ramu recognises a deploy from the action itself, the same way on every path: a command in the agent's shell (also through `npx`, `pnpm dlx`, `bunx`, a `bash -c` line or a chain with `&&`) or an MCP tool whose name says deploy, redeploy, rollback or promote (or creates a deployment) and isn't marked read-only.

- **Previews follow the normal rules.** `vercel deploy`, `netlify deploy`, `wrangler versions upload`, `wrangler pages deploy --branch …`, `firebase hosting:channel:deploy`, or a deploy tool whose arguments name a preview, staging or development target runs or asks like any other command in the thread's access mode.
- **Production asks first outside Full access.** `vercel --prod`, `vercel promote` or `rollback`, `netlify deploy --prod`, `wrangler deploy`, `railway up`, `fly deploy`, `supabase db push`, `firebase deploy`, `gcloud run deploy`, and any other deploy tool show a card naming the action. **Allow once** allows that one deploy. **Allow production deploys in this thread** allows the rest of this thread's production deploys until it ends or Ramu restarts. No saved project or user rule lets a production deploy through, and an MCP tool set to **Allow** still asks. A refusal is final for that request. In Full access a production deploy runs without a card. The one exception is a thread [shipping](git-hosting.md#shipping-a-change) to **Live in production**: once you have allowed a project's first production deploy, its later ones run without the card unless **Deploy to production without asking again** is off for the project.

Where Ramu sees the action:

| Agent | Shell commands | MCP tools |
| --- | --- | --- |
| Claude Code | When Claude asks about the command, outside Full access | Shared through Ramu: every access mode |
| Codex | When Codex asks; under **Auto**, a deploy needs the network Codex's sandbox doesn't have, so it asks Codex's way and reaches the card | Shared through Ramu: every access mode |
| OpenCode, Antigravity | When the runtime asks, outside Full access | Shared through Ramu: every access mode |
| Cursor | Not seen: Cursor gives no approval callback. Outside **Full access** its sandbox has no network, so a deploy can't go out | Shared through Ramu: every access mode |

MCP servers set up only in a provider's own configuration, not through Ramu, are outside Ramu's view.

## Migrations first

When `ramu.json` names a `migrate` command (the Django and Rails stacks fill it in), a production deploy Ramu sees first runs it on this host, once allowed where it asks,, in the thread's checkout, with `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set to the project's production database address and nothing else from Ramu's environment. The deploy waits for it. A failed migration stops the deploy: nothing goes out, the request is refused, and the thread shows the end of the output (with the address and anything that looks like a secret replaced) so the agent can find the cause.

**Production database** in the project's **Delivery…** settings keeps that address; it shows while the project's finish line is **Live in production** ([Shipping a change](git-hosting.md#shipping-a-change)). **Add address** works only on the host's own computer. The address goes straight to the host's credential store and is never shown again. It says whether one is saved and which command runs, with **Replace address** and **Forget**. Without a saved address, a production deploy of a project with a `migrate` command is refused with where to add one.

## After a push

When a thread pushes (**Push** or **Sync** in Source Control, a `git push` the agent runs in its own shell, or **Merge…** of a pull request into the default branch), Ramu follows the checks on the pushed commit, CI and platform deploys alike. When they finish it wakes that thread once, through the same queue as pull request feedback, and the thread shows it as a line from Ramu:

- **All passed, a deploy among them:** a short note listing the checks with their links. The agent replies in one line with the deploy's address. When only CI passed there is nothing to report, so the thread is not woken.
- **One failed:** the failing checks with the end of their logs, treated as external text, so the agent can find the cause and propose a fix. A fix for the default branch goes on a new branch.

This works on GitHub and GitLab. Only the newest push of a branch is followed. A push with no checks after 20 minutes, or checks still running after three hours, is dropped. A branch whose pull request is [watched](git-hosting.md#github), by you, by the thread that opened it or by Ship, is left to that watch, even when the watch starts after the push, so its checks come back once and count as Ship's rounds. Pushes made outside Ramu aren't followed.

## Deploy stages after Deliver

[Deliver](git-hosting.md#deliver) can go on after it lands: `deliver.after` in `ramu.json` lists deploy stages that run in order once the batch lands on main, each one a plugin's deliver target and an environment.

```json
{
  "deliver": {
    "mode": "push",
    "after": [
      { "target": "vercel", "env": "preview" },
      { "target": "vercel", "env": "production", "approve": true }
    ]
  }
}
```

- **Preview stages run by themselves.** A `production` stage waits for **Deploy** on the card and never starts on its own. `approve: false` lets a stage run without the click, and `approve: true` makes any other environment wait for it.
- **`build`** runs a command first, such as `"pnpm build"`, and **`dir`** deploys a folder inside the repository, such as `"apps/site"`. Ramu deploys the landed commit itself: in the repository when its checkout is at that commit, or in a temporary worktree.
- **The target comes from a plugin** ([Deliver targets](plugins.md#deliver-targets)). The **Vercel** and **Cloudflare** targets of Ramu's official plugins are defined there, and any plugin can add more. A stage whose target isn't installed fails with where to install it. Keys come from the plugin's connector in **Customize → Connectors**, never from `ramu.json`.
- **Landing stays the same.** Push, pull request and merge queue are unchanged. The stages start only after **Landed**, and threads that land together share one set of stages.

The thread's **Delivering** card keeps going after **Landed**: **Deploys to production on Vercel next**, **Ready to deploy to production on Vercel** with **Deploy** and **Skip**, **Deploying to production on Vercel · 2m** with the provider's log, **Checking Vercel answers** while it runs the health check, then **Live on production** with **Open** and **Roll back** (which asks first). A failed stage offers **Fix with agent**, which hands the failure to the thread's agent, and **Retry**. The card's title follows the stages: **Deploying**, **Ready to deploy**, **Live** or **Deploy failed**. The phone's card has the same lines and buttons. The **Deliver queue** lists recent deploy stages under each repository's line, and a notification says when a stage waits for approval, goes live or fails. A stage still running when Ramu restarts is marked failed, with **Retry**.

## Live address

The live address is where people use the app, such as `https://shop.example.com`. An agent [shipping to **Live in production**](git-hosting.md#shipping-a-change) gives Ramu the address it deployed to, and Ramu keeps it as the project's live address. Ramu then checks it once: one `GET` to the address and the project's health path (`"healthPath"` in the stack of `ramu.json`, such as `"/api/health"`; `/` by default). An answer within 10 seconds that is a success, a redirect, or a sign-in or rate-limit page counts as answering. Redirects are followed on the same host name only. Shipping ends when the address answers; otherwise the agent reads the deploy's logs, fixes the cause and deploys again. Ramu doesn't keep checking the address afterwards. A project with a live address is suggested **Live in production** as its finish line.
