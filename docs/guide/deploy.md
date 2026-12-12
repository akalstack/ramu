# Deploying an app

Agents deploy a project to a hosting platform on your own account. The app, its deployments, its database and their billing stay with the platform, and the repository stays a normal Git repository. Ramu has no code for any platform: an agent picks the platform and deploys with the platform's CLI or its MCP server ([Connectors](connectors.md)). Ramu keeps what an agent shouldn't decide alone: going to production, the migrations before it, and watching the result.

## The Live card

Each project with a live address or a production deploy has a **Live card**, read from the host's own state without asking a model:

- **Health:** **Up**, **Down**, **Unknown**, **Not checked yet**, **Not watched** or **No live address yet**, with the address and the last check.
- **The latest deploy's checks**, each with **Open** ([The latest deploy](#the-latest-deploy)), and when production was last deployed.
- **An incident:** while the app is down, **Open** goes to the thread Ramu started about it and **Fix it** asks that thread to fix the app ([Live address and uptime](#live-address-and-uptime)).
- **On this computer:** the address of an app [run on this computer](#on-this-computer), or why it couldn't start.

The card shows in these places:

- **The overview** (**Threads** with no thread open), for every project with something live, a down app first. Filtering the list to a project shows only its card. **Add a live address** (the **+** beside **Live apps**) saves an address for a project that has no card yet.
- **Any thread**, when you ask how an app is doing: the agent reads it with `live_status` and the card appears in the thread, read again from the host while it is on screen.
- **The phone's Threads tab**, the same cards, with the same **Open** and **Fix it**.
- **Channels** such as Telegram, as text under Ramu's reply.

The card's **⋯** menu holds the project's live settings:

- **Set live address…** or **Edit live address…**, and **Forget live address**.
- **Watch the live address**, on by default.
- **Deploy to production without asking again**, for a thread [shipping](git-hosting.md#shipping-a-change) to **Live in production**.
- **Delivery…**: how the project's threads end and where shipping a change stops, also in the project's own menu for a project with nothing live yet ([Shipping a change](git-hosting.md#shipping-a-change)).
- **Check it daily**: saves a read-only [routine](background-work.md#routines) on the project that smoke-tests the live address every morning at 09:00 and reports in a line or two. Once it exists, the item becomes **Open daily check**.
- **Production database…** ([Migrations first](#migrations-first)).
- **Set up CI…** ([Set up CI](git-hosting.md#set-up-ci)).
- **Run on this computer…**, or **Stop running on this computer** ([On this computer](#on-this-computer)).

On the phone the menu has the switches, **Check it daily** and **Stop running on this computer**, and under **Set up** the live address, **Run on this computer** and the production database ([On the phone](#on-the-phone)). Viewer pairings see the card without the menu or **Fix it**.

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

**Production database…** in the [Live card](#the-live-card)'s menu keeps that address. **Add address** works only on the host's own computer. The address goes straight to the host's credential store and is never shown again. It says whether one is saved and which command runs, with **Replace address** and **Forget**. Without a saved address, a production deploy of a project with a `migrate` command is refused with where to add one.

## The latest deploy

Platforms connected to a repository through their Git integration (Vercel, Netlify, Railway, Cloudflare, Render, GitHub Pages) report each deploy on the commit as a check or a commit status. The [Live card](#the-live-card) shows the checks on the newest commit of each repository's default branch, with each one's state and **Open** for its link, so it works for any platform. Ramu reads GitHub's check runs and commit statuses, and GitLab's pipeline jobs. A repository not on a Git host yet offers **Publish to GitHub…** first. A platform that deploys only from its CLI, without a Git integration, reports nothing here, and the agent gives you its address instead.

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

## Live address and uptime

The live address is where people use the app, such as `https://shop.example.com`. Save it with **Set live address…** in the [Live card](#the-live-card)'s menu (or **Add a live address** in the overview), edit it later, or clear it with **Forget live address**. An agent [shipping to **Live in production**](git-hosting.md#shipping-a-change) saves the address it deployed to, unless you saved one yourself. Without a saved address, Ramu uses the production deployment your Git host records (GitHub or GitLab), then the lasting address of an app [run on this computer](#on-this-computer). While **Watch the live address** is on (the default), the host checks it:

- **What is checked:** every five minutes, one `GET` to the address and the project's health path (`"healthPath"` in the stack of `ramu.json`, such as `"/api/health"`; `/` by default). An answer within 10 seconds that is a success, a redirect, or a sign-in or rate-limit page counts as up. Redirects are followed on the same host name only. The card shows the last check with its status code and response time.
- **Incidents:** two failed checks in a row make Ramu start a thread in the project titled **Down: …**, with the status code or the reason there was no answer. It is an ordinary thread that Ramu starts itself and that reports to no other thread. The thread uses the model of the project's most recent thread, with at most Auto access. Its agent finds the latest deploy from the Git host and reads its logs through the platform's connector. When the last deploy is the likely cause, it offers to roll back, which asks you like any production deploy. A project has at most one open incident, and a project that goes down again continues the same thread while it is still open, the way Ramu reuses a thread for the same work.
- **Telling you:** one notification goes to your devices (merged with others, and held during quiet hours), and **Needs you** lists the app under **Live apps down** with **Open** and **Fix it**. **Fix it** asks the thread, once per incident, to roll back when the latest production deploy is the likely cause, or else to make the smallest fix on a new branch and open a pull request. Rollbacks and deploys still ask you on their card.
- **Recovery:** the first good check after an incident posts into the same thread, which answers with a short recap. The incident is closed and its **Needs you** item goes away.
- **When the host can't tell:** checks run only while this computer is awake and Ramu is running. A gap of more than eleven minutes between checks shows as **Unknown** with its start and end, not as downtime. A check with no answer while github.com doesn't answer either means this computer is offline, and counts as unknown too.

Turning the watch off, or changing the address, forgets its checks and closes an open incident without a recap.

## On this computer

For demos and home use, **Run on this computer…** in the [Live card](#the-live-card)'s menu publishes the project's app from this computer, with no account or server. **Publish from this computer** builds it into a Docker container (with the repository's Dockerfile, or one Ramu writes for the stack and passes to the build without adding it to the repository) and runs it with only its port published to this computer's loopback address. The app gets a public address through its own tunnel, of the kind chosen for artifacts opened to anyone (Cloudflare or ngrok without a fixed domain). The address reaches only the app, never Ramu, and changes when Ramu restarts. The app is offline while the computer sleeps or Ramu isn't running, and an app left published starts again with Ramu. **Stop** takes the address down first, then the container. Of this host's saved Environment variables, the app gets only the ones its code reads. Docker must be installed and running.

Without Docker, **Run without Docker…** first says what it means, then runs a Node app with a `start` script as a program here. It installs dependencies when there's no `node_modules`, runs the `build` script if there is one, and starts the app with `PORT` and `HOST` set to a loopback port. The tunnel names it once the app answers there. The program gets the project's variables and none of Ramu's environment, but it has your own permissions, so use it only for code you trust. **Stop** ends its whole process group, and a program that exits takes its address down and shows the end of its output.

**Give it a lasting address…** keeps one hostname across restarts instead of a new quick-tunnel address each time. Enter a hostname on a domain in your Cloudflare account and a Cloudflare token with **Account → Cloudflare Tunnel → Edit** and **Zone → DNS → Edit**. Ramu creates a Cloudflare Tunnel whose only route is that hostname to one fixed port on this computer (anything else gets 404), adds its DNS record, and runs `cloudflared` with the tunnel's own token whenever the app is published. It can't reach Ramu's own port, and a wildcard hostname is refused. **Remove** deletes the record and the tunnel.

## On the phone

The phone's **Threads** tab shows the same [Live cards](#the-live-card), and **Needs you** lists apps that are down with **Open** and **Fix it**. The card's menu has **Watch the live address**, **Deploy to production without asking again**, **Check it daily** and **Stop running on this computer**. Under **Set up** it has:

- **Live address**: save or forget it (forgetting asks first), with the watch's uptime history: what is checked, the last check, how long it has been failing, the open incident and any span the host was asleep. **Add a live address** at the top of **Live apps** gives one to a project with no card yet.
- **Run on this computer**: **Publish from this computer** asks first, since anyone with the app's address can open it, then shows its state and address with **Copy address**, and **Stop**. **Run without Docker…** says what it means before it runs. A lasting address is set on the host.
- **Production database**: which migrate command runs and whether an address is saved. **Add address** or **Replace address** takes it in a masked field; the host never sends it back. **Forget** asks first.

Viewer pairings see the cards without the menu or **Fix it**.
