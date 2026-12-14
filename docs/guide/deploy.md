# Deploying an app

Agents deploy a project to a hosting platform on your own account. The app, its deployments, its database and their billing stay with the platform, and the repository stays a normal Git repository. Ramu has no code for any platform: an agent picks the platform and deploys with the platform's CLI or its MCP server ([Connectors](connectors.md)). Ramu keeps what an agent shouldn't decide alone: going to production and the migrations before it.

## Signing in to a platform

The agent signs in the way the platform's CLI or MCP server says. When it needs a token only you can give, such as `VERCEL_TOKEN`, it asks with a masked card that links to the page where you create one, and can keep it for later threads ([Secrets agents ask for](working-with-agents.md#secrets-agents-ask-for)).

## Deploying

Ask the project's agent to deploy. It writes the platform's own setup (`vercel.json`, `netlify.toml`, `railway.json`, `fly.toml`, `wrangler.jsonc`), commits it like any change, then deploys with the platform's CLI or its MCP tools. Ramu recognises a deploy from the action itself, the same way on every path: a command in the agent's shell (also through `npx`, `pnpm dlx`, `bunx`, a `bash -c` line or a chain with `&&`) or an MCP tool whose name says deploy, redeploy, rollback or promote (or creates a deployment) and isn't marked read-only.

- **Previews follow the normal rules.** `vercel deploy`, `netlify deploy`, `wrangler versions upload`, `wrangler pages deploy --branch …`, `firebase hosting:channel:deploy`, or a deploy tool whose arguments name a preview, staging or development target runs or asks like any other command in the thread's access mode.
- **Production asks first outside Full access.** `vercel --prod`, `vercel promote` or `rollback`, `netlify deploy --prod`, `wrangler deploy`, `railway up`, `fly deploy`, `supabase db push`, `firebase deploy`, `gcloud run deploy`, and any other deploy tool show a card naming the action. **Allow once** allows that one deploy. **Allow production deploys in this thread** allows the rest of this thread's production deploys until it ends or Ramu restarts. No saved project or user rule lets a production deploy through, and an MCP tool set to **Allow** still asks. A refusal is final for that request. In Full access a production deploy runs without a card.

Where Ramu sees the action:

| Agent | Shell commands | MCP tools |
| --- | --- | --- |
| Claude Code | When Claude asks about the command, outside Full access | Shared through Ramu: every access mode |
| Codex | When Codex asks; under **Auto**, a deploy needs the network Codex's sandbox doesn't have, so it asks Codex's way and reaches the card | Shared through Ramu: every access mode |
| OpenCode, Antigravity | When the runtime asks, outside Full access | Shared through Ramu: every access mode |
| Cursor | Not seen: Cursor gives no approval callback. Outside **Full access** its sandbox has no network, so a deploy can't go out | Shared through Ramu: every access mode |

MCP servers set up only in a provider's own configuration, not through Ramu, are outside Ramu's view.

## Migrations first

When `ramu.json` names a `migrate` command (the Django and Rails stacks fill it in), a production deploy Ramu sees first runs it on this host, once allowed where it asks, in the thread's checkout, with `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set to the project's production database address and nothing else from Ramu's environment. The deploy waits for it. A failed migration stops the deploy: nothing goes out, the request is refused, and the thread shows the end of the output (with the address and anything that looks like a secret replaced) so the agent can find the cause.

**Production database…** in the project's menu keeps that address. **Add address** works only on the host's own computer. The address goes straight to the host's credential store and is never shown again. It says whether one is saved and which command runs, with **Replace address** and **Forget**. Without a saved address, a production deploy of a project with a `migrate` command is refused with where to add one.

## After a push

When a thread pushes (**Push** or **Sync** in Source Control, a `git push` the agent runs in its own shell, or **Merge…** of a pull request into the default branch), Ramu follows the checks on the pushed commit, CI and platform deploys alike. When they finish it wakes that thread once, through the same queue as pull request feedback, and the thread shows it as a line from Ramu:

- **All passed, a deploy among them:** a short note listing the checks with their links. The agent replies in one line with the deploy's address. When only CI passed there is nothing to report, so the thread is not woken.
- **One failed:** the failing checks with the end of their logs, treated as external text, so the agent can find the cause and propose a fix. A fix for the default branch goes on a new branch.

This works on GitHub and GitLab. Only the newest push of a branch is followed. A push with no checks after 20 minutes, or checks still running after three hours, is dropped. A branch whose pull request is [watched](git-hosting.md#github), by you or by the thread that opened it, is left to that watch, even when the watch starts after the push, so its checks come back once. Pushes made outside Ramu aren't followed.
