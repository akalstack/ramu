# Providers

Ramu runs the agent tools you already use, with your own accounts. It stores no provider passwords.

## Setup

| Provider    | Install                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | Install Claude Code and sign in                                                                                                            |
| Codex       | Install Codex and sign in                                                                                                                  |
| OpenCode    | Install OpenCode 2 and configure a model provider                                                                                          |
| Grok Build      | **Login** in Settings (browser, or the `grok` command), or set `CURSOR_API_KEY`                                                                           |
| Antigravity | Install the Antigravity CLI (`agy` 1.5 or newer), or **Settings → Providers → Antigravity → Install runtime**; then **Login** |

A new host opens [Getting started](getting-started.md). Its first step finds installed tools, counts the ones already signed in as connected, turns each on or off and picks the **Default agent** for new threads. [Review before pull requests](working-with-agents.md#review-before-pull-requests), the **Default access** for new threads (**Full access** unless you choose another) and the features that spend tokens keep their defaults until you change them in Settings.

Everything else is in **Settings → Providers**, on the desktop and the phone. Each provider has one card: its switch and version, then its logins (sign-in, names, order, which are on), then updates and, on the desktop, its executable path (`RAMU_CLAUDE_BIN`, `RAMU_CODEX_BIN`, `RAMU_OPENCODE_BIN`, `RAMU_ANTIGRAVITY_BIN`). The phone's Providers page also shows each login's plan usage. Your own Ramu account is separate, under **Settings → Ramu account** ([Ramu account](account.md)).

Grok Build comes with Ramu, so there is nothing to install or update: turn it on, sign in and start a thread. Its card shows the version included. A sign-in made in Grok Build's own apps or command line isn't used; sign in once in Ramu, or add an API key. The one exception is the `grok` command below.

On some plans, such as the free one, Grok Build runs only its Auto model in Ramu. Such a login shows **Auto model only**. A thread on another model stops and says so: choose **Auto**, or another login.

**Login** on a Grok Build account asks how to sign in. **In your browser** connects through the SDK. **With the grok command** runs `grok login` in a terminal and connects that account's threads through the command, so Ramu asks before commands and edits, and a free account gets Grok 4.7. It needs Grok Build 2 or newer (the unified `grok`) on the host. Each account keeps its own choice, and signing in again changes it; a thread that moves between the two starts a new Grok Build session with its conversation carried over. Through the command:

- Approvals, questions, plans, images, MCP connectors, token use, resuming a thread and `/goal` work. Ramu asks before commands and edits, which the SDK can't do.
- **Steer** stops the turn and continues with your message, where the SDK adds it to the running turn.
- You choose from the models the command lists, which on a free account can be a single one, without effort levels or Fast.
- Ramu doesn't show how much of the plan is left, as with the SDK. A limit appears once a thread reaches it.

Without the `grok` command, a command a Grok Build thread starts in the background, such as a dev server, keeps running after the turn ends or you press Stop. It stops when Ramu closes the thread's session.

#### Grok Build's sandbox on Ubuntu

Outside **Full access**, Grok Build runs commands in its own sandbox. Ubuntu 23.10 and later block that sandbox with AppArmor, and turns stop with "could not start its command sandbox". Allow it once on the host:

1. Save this as `/etc/apparmor.d/ramu-grok-build`:

   ```text
   abi <abi/4.0>,
   include <tunables/global>

   profile ramu-grok-build /**/node_modules/@cursor/sdk-linux-*/bin/cursorsandbox flags=(unconfined) {
     userns,
   }
   ```

2. Run `sudo apparmor_parser -r /etc/apparmor.d/ramu-grok-build`.
3. Restart Ramu.

The rule matches by path, so any program saved at a matching path is allowed too. Without it, use **Full access**, which runs commands without the sandbox. Windows has no such sandbox, so Grok Build threads there need **Full access**.

A sign-in that runs in a terminal (a provider login, `gh auth login`, `glab auth login`) opens on the host with its sign-in page, and closes once it succeeds. Ramu finds your tools the way your terminal does, even when opened from the Dock, so CLIs installed with fnm, nvm, Volta, mise, asdf or npm are found.

### Updates

A newer provider CLI shows on its card, with **Update all** when there are several. For Ramu itself and your other hosts, see [keeping hosts up to date](remote-hosts.md#keeping-hosts-up-to-date). With **Wait a day before offering updates** on (the default), a release is offered once it has been out 24 hours. **Update now** skips the wait after you confirm with **Install it anyway**.

A provider card stays quiet while Ramu can use the installed version. With **Auto-update CLI** on (**Auto-update runtime** for Antigravity), a new major version waits until it has been tested with Ramu. When a version can't be used, the card says so in red with the fix.

## Models

The model picker lists each provider's models. **In use now** marks the thread's current model. **Legacy** marks older or retired models (hidden unless you turn on **Show legacy models**), **New** marks one released in the last two weeks, and **Retires ‹date›** one retiring within 90 days. On the phone, picks only select; the button at the bottom (such as **Use Sonnet 5.5 Medium**) saves them.

The effort is always under the list. A new model keeps the effort you chose when it has it, otherwise it starts at its own default, and a model without levels shows **No effort setting**. On the desktop, changing the effort applies at once and leaves the menu open: **Tab** goes from the list to the effort, and **←** and **→** change it. On the phone, tap or drag to a level on the slider; a ring marks the model's default, and a model without one starts at **Default**, which leaves the effort to its provider. **Presets** in the same menu lists the model and effort pairs you saved. The automatic preset lists its models strongest first and marks the one new threads start on with **Default**; a preset you made or changed keeps your order.

The list is always that of the host the thread runs on. When a host cannot give its models for a moment, the picker keeps the last ones it had; with none yet, it says whether it is still loading them, could not read them (**Try again**), or has no provider that lists any (**Set up a provider**), and it fills in by itself once the host answers.

Release and retirement dates come from the public [models.dev](https://models.dev) and [LiteLLM](https://github.com/BerriAI/litellm) lists, read once a day. Nothing about you is sent. A model a provider has just added is tagged **New** in the model list; Ramu does not send a notice for it.

## Accounts

Each provider can hold several logins. The first enabled one in **Settings → Providers** is used for new threads; drag a login, or choose **Move up** on the phone, to change the order.

A login shows by its sign-in email, or as Main login or Login 2 where there is none. **Rename…** on its row gives it a name of your own, such as Work or Personal; clearing the name brings the default back. The name is only how Ramu shows the login, and its sign-in stays the same. With account names hidden (the eye button, or **Show account names** off), emails are masked and the names you gave still show. Whatever the screens show, Ramu's own tools tell an agent only that name or the login's place, never its email; a name that is itself an email counts as none.

That covers what Ramu says, not what a provider does. Claude Code adds the email of its signed-in subscription to every conversation and has no setting to leave it out; a login with an API key gets none. Ramu tells agents on every provider to treat such account details as private: not to use, repeat, save to memory or send them unless you ask. This lowers the risk but does not hide the email from the model. An agent that can run commands can also read a provider's own files on the host, where the login's email may be.

When a thread hits a limit, Ramu moves it on its own only to a login that uses an API key, then to the next model in your fallback list. It never switches to another subscription login by itself: plan limits are for one person's use, and stacking subscriptions to get around them can break the provider's terms. You can still pick any login yourself. When the original login has room again, the thread switches back. A provider or login turned off is never used.

A thread keeps to the subscription login it used on each provider. When the fallback list brings it back to a provider, it takes only that login or one with an API key, and waits if the login is at its limit, turned off or removed; a login you pick takes its place. A helper, or a thread an agent started, keeps to the logins of the thread that started it, and a provider none of them has used starts on the first login in your order. Turning off or removing the login a thread is on moves that thread to your next enabled login with its next message, even when that is another subscription.

Wherever a model is set up (model presets and the default model, **Provider fallback**, models for started threads, background and upkeep models, the advisor, the review model, routines and [Getting started](getting-started.md)), a provider with several logins shows the same **Login** picker. It starts on **Any login, chosen by Ramu**: work that belongs to a project keeps the project's login, anything else starts on the first login in your order, and at a limit only an API-key login takes over. Below it, each login shows its room, **At its limit until …**, **Signed out** or **Off**. A chosen login that was turned off or removed says so, with **Use any login** beside it. With one login there is no picker. For rows of the fallback order, see also [Usage limits and fallback](working-with-agents.md#usage-limits-and-fallback).

Ramu's own short work, such as thread titles and commit messages, follows the same rule and never moves to another subscription login at a limit.

To switch login, open the model menu under the message box: the **Account** row shows the login in use, how much is left of the limit closest to running out for that model, and when it resets, such as **42% weekly left · resets Thu 12:59**. Open it to see the same for each login, with a thin bar of what is left; logins at their limit come last. Pick one and the thread moves over with its conversation. Every limit of a login is in **Usage and limits** (**Plan usage** on the phone). To change the login or model of a project and the threads under it that are not done at once, each row on its own or all to one choice, use **Change model for this project and its threads…** from the project's menu (or **Change model…** in **Select** mode); see [Changing the model](working-with-agents.md#changing-the-model).

Threads an AI agent starts follow the project as it is at that moment: its login always, and its provider and model unless **Models for started threads** picks one. Changing any of them, in the picker, at a limit or while a turn still runs, changes it for the next ones. Threads it started before that and that have not begun, waiting to start or refused at a usage limit before doing anything, stay where they are until you press the button under the change, such as **Move to Work** or **Move 3 threads to Work**, which moves them all, each on its own model. An agent names another login with `thread_start` only when you ask for one (`login`, by display name or id; `agent_models` lists each provider's logins with their remaining room and marks the current one); the card then shows that login, and the thread keeps it until you change it. Logins turned off or belonging to a different provider than the thread's model are refused, your own choices in **Models for started threads** still win where set, and Ramu still never switches to another subscription login by itself at a limit.

### API keys

Claude Code, Codex, Grok Build and OpenCode logins can use an API key instead of a subscription: choose the key button on a login, or **Use an API key** beside a signed-out one. Usage is billed to the key, and a key login gives threads somewhere to go when your plan runs out. Keys stay in the host's OS credential store (Codex keeps its own). **Remove key** returns the login to its subscription.

Antigravity takes Gemini and Agent Platform keys in its **Login** dialog. Without your own `agy`, **Install runtime** downloads the CLI (about 85 MB) into Ramu's folder and checks it against Google's checksum. To sign in with a Google account, **Login** opens Google's page; paste the code it shows into Ramu.

## Environment variables

**Settings → Permissions → Environment variables** adds variables to every provider process on the host, for all providers or one. Paste `.env` text to fill several rows. Values stay in the host's OS credential store, and paired devices see only names. `RAMU_*` names are reserved. Provider processes also inherit the host's own environment; values Ramu knows are secrets are redacted from transcripts ([Agent secrets](../security-model.md#agent-secrets)).

Ramu never keeps a Claude.ai sign-in token: Anthropic lets only Claude Code's own sign-in handle one. Saving `CLAUDE_CODE_OAUTH_TOKEN` and its sibling token variables, or any value shaped like a subscription token or claude.ai session key (under `ANTHROPIC_AUTH_TOKEN` too), is refused, here and everywhere else a variable or secret is saved. Sign in with **Login** on the Claude card, on the desktop or the phone, or use an API key; gateway tokens and cloud credentials work as before. A token saved before this is no longer passed to agents: a Claude thread says so once, and it stays listed here until you remove it. A token you export in your own shell is yours: Ramu neither stores it nor changes what Claude gets, though an added login still clears `CLAUDE_CODE_OAUTH_TOKEN` so that it uses its own sign-in.

Claude Code runs with tool search on (`ENABLE_TOOL_SEARCH=true`), so it loads the schemas of Ramu's tools and your MCP servers' tools when it needs them instead of reading all of them on every turn. Set `ENABLE_TOOL_SEARCH` to `false` here to turn it off; any other value keeps it on.

## Access modes

Pick a thread's mode beside the message box. It applies from the next step. New threads start in **Full access** unless you change **Default access** in **Settings → Permissions**.

- **Allow edits:** the agent edits repository files and asks before other actions.
- **Auto:** Ramu's own tools run without asking; everything else follows the provider's automatic review, so risky commands still ask.
- **Full access:** commands, edits, deploys, pull request writes and starts on other hosts run without asking; Ramu shows no approval cards, connector tools included. The agent still asks you its own questions and plans, and a connector tool whose maker says a person must take part in every call still asks. Use it only for work you trust.

### Connector tools

Tools of connectors, MCP servers and plugins follow the same modes, unless you set one to always run or turn it off in [**Customize**](connectors.md#mcp-servers):

- **Allow edits:** every call asks. **Always allow** on the card covers that tool, or every tool of that server, ones it adds later too.
- **Auto:** the agent's own reviewer decides, on Claude Code and on Grok Build signed in through the browser. Codex decides where its own setup sends approvals to its reviewer. Codex without that, OpenCode, Antigravity and Grok Build with the grok command have no reviewer for these calls, so there a call asks only when the server marks the tool destructive. That mark is the server's word: a tool that deletes things without saying so runs.
- **Full access:** no call asks.

Production deploys keep [their own card](deploy.md) outside Full access. A thread that answers someone else in a chat app, or that another host's agent started, asks as **Allow edits** does in every mode.

In every mode and on every provider, a command that only reads inside the thread's folder or one of your repositories (such as `rg`, `ls`, `cat`, or `git status`, `diff` and `log`) runs without a card.

Approvals offer **Allow once**, **Always in this thread** and **Deny**. For a command you can save a prefix rule (such as `git diff *`) for the repository or every repository. **Saved approvals** in **Settings → Permissions** lists and removes them.

An approval for something that leaves your computer (a message, mail, comment, push, publish, payment or deletion) shows where it goes, every recipient and the exact content, and flags what differs from what you asked for. **Always allow this destination** skips later asks for the same place. Content with a card number, ID number, password, token or key shows with its values hidden and is never allowed by a saved choice. See [Outward actions](../security-model.md#outward-actions).

## Usage

Open **Usage** from **Usage and limits** under **More** in the sidebar, the command palette, or the usage meter in the status bar. On the phone, it is **Settings → Usage and limits**. With several logins on, the model picker's account list leads to it too. In a project or thread on the phone, **⋯ → Plan usage** and the model picker's **Account** show every plan's limits, with the one in use marked. Narrow it by period, host, provider or login.

The usage meter at the start of the desktop's status bar has one bar for each login the threads on screen use, and one for every other signed-in provider. With a project and a thread open side by side on two logins of one provider, it shows both, the project's first, each with its login's badge.

- **Plan limits:** one row per login across your hosts, the one in use first and those at their limit last. Each limit has the same place in every row: how much is left, and when it resets. The small mark on a bar, here and where you choose a login, shows how much would be left if use were spread evenly over the window: a bar that ends before the mark is being used up faster than time passes. A limit close to running out, or used faster than its window lasts, says so in words, such as **May run out before 3:39 PM**; one that is reached says when it is back. Account names and emails stay masked until you choose **Show account**. Claude, Codex and Antigravity report their own usage. OpenCode and Grok Build show a limit only once it is reached.
- **Cost & tokens:** what agents and Ramu's own model calls would cost at public API prices, beside what API keys were really billed, with tokens and cost by model. **Plans** says for each subscription whether it paid for itself: what it saved or fell short, how many times its price the work was worth, and under the bar the plan's cost for the days it was used against that work. The mark on the bar is the plan's cost. Models with no published price count in tokens only.

## Advisor

**Settings → Goals and advisor → Advisor** lets an agent ask a second model for an opinion. It starts a read-only thread on that model, given the conversation, which reads the checkout and reports back as a card. When both are Claude, Claude Code's own advisor answers instead.

## Artifacts using a provider

An artifact you allow to use AI calls the host's signed-in providers, never its own key. Each call counts against the artifact's daily limit and shows in **Activity**. See [Artifacts](artifacts.md#what-a-page-may-use).

## Provider notes

- OpenCode 1 is not supported; **Update** in its card upgrades to OpenCode 2. Ramu runs one `opencode serve` per thread.
- Antigravity uses ACP and lists the models your Google plan offers. Ramu identifies itself to it as Zed, since Google offers some models only to allowed ACP clients.
- ACP runtimes can't take input mid-turn, so **Steer** cancels the turn and continues with your message. Grok Build steers within the turn, except on a login that uses the `grok` command.
