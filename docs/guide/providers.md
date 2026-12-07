# Providers

Ramu runs the agent tools you already use, with your own accounts.

## Setup

| Provider    | Install                                                                              |
| ----------- | ------------------------------------------------------------------------------------ |
| Claude Code | Install Claude Code and sign in                                                      |
| Codex       | Install Codex and sign in                                                            |
| OpenCode    | Install OpenCode and configure a model provider                                      |
| Cursor      | **Login** in Settings (Cursor's browser sign-in), or set `CURSOR_API_KEY`            |
| Antigravity | Install the Antigravity CLI (`agy` 1.5 or newer), or **Settings → Accounts and providers → Antigravity → Install runtime**; then **Login** |

A new profile opens a four-step setup that ends in Ramu's chat:

1. **Sign in** finds installed tools and offers their sign-ins. Each agent there has a switch to turn it on or off (the same switch as in **Settings → Accounts and providers**), and with more than one on, **Default agent** picks the one new threads start on. Each agent that is on starts on its recommended model and effort: the default agent's is where new threads start, the others are kept as steps in your default model set, so any thread can switch to them. Change them in **Settings → Models**.
2. **A second look** has one switch, **Review my changes before pull requests** ([Review before pull requests](working-with-agents.md#review-before-pull-requests)). It is on when two providers are signed in, so the review comes from a different model.
3. **Access** suggests **Auto**, so the provider's own reviewer stops risky commands; a host that already chose another mode keeps it.
4. **While you're away** keeps the host working when the app is closed (**Keep working while I'm away**: it starts at login where the computer supports it and stays awake while plugged in), turns on notifications, sets the time of the **Morning brief** (08:00 unless you pick another, or **Off**), pairs your phone, and offers the optional [Ramu account](account.md).

Everything else keeps its default and changes in Settings. **Settings → Accounts and providers** handles sign-in, accounts, updates and executable paths (`RAMU_CLAUDE_BIN`, `RAMU_CODEX_BIN`, `RAMU_OPENCODE_BIN`, `RAMU_CURSOR_BIN`, `RAMU_ANTIGRAVITY_BIN`). Ramu stores no provider passwords.

A sign-in that runs in a terminal (a provider's login, `gh auth login`, `glab auth login`) opens it on the host and opens the sign-in page for you. The terminal closes itself once the sign-in succeeds and the row shows the account, with no **Check again**. A sign-in that fails leaves the terminal open with its error. Ramu finds your tools the way your own terminal does, even when the app was opened from the Dock: it reads the PATH your shell's profile and rc files build, so Node from fnm, nvm, Volta, mise, asdf or nodenv, npm, and CLIs in your own folders are found.

Newer provider CLIs and newer Ramu releases on every connected host come as one notice: **Update all**, or **Choose** to update one at a time from a list grouped by host. **Settings → Accounts and providers** has **Update all** beside each provider's own **Update**, and a host card on the phone lists each update with its own button. With **Wait a day before offering updates** on (the default, in **Settings → About** on the desktop, or **Settings → Keep working while away** on the phone), a release is offered once it has been out 24 hours, so a bad release is usually pulled before it reaches you. For provider CLIs the day counts from when the host first saw the version, and for Ramu from its GitHub release. A Codex you installed yourself (standalone, Homebrew or npm) runs its own `codex update`; the copy Ramu installs with npm installs exactly the version that waited. CLIs that update themselves are held until their newest release has waited. When an update fails, the card shows the reason the CLI gave. A waiting release shows when it will be offered, and **Update now** installs it at once after a confirmation.

A provider card shows no version message while Ramu can use the installed version, even one nobody has tested yet. Ramu tests each provider's releases and trusts the rest of that release line up to the next major version, so the weekly patch and minor releases keep updating automatically. With **Auto-update** on, a new major version waits until it has been tested with Ramu; the card says so, and **Update to** still installs it at once. When the version can't be used with this Ramu release, the card says so in red with the fix: **Update to** a tested release, **Update Ramu** for a bundled runtime, **Change executable path**, or **Check again**.

## Models

The model picker lists each provider's models. On the phone, tapping a model, effort, step, account or **Fast mode** only selects it. The bar at the bottom shows what is selected, with the model's default effort already chosen (a step brings its own), and one button, such as **Use Sonnet 5.5 Medium**, saves all of it. Closing the picker any other way changes nothing. **In use now** marks the model or step the thread runs on. **Legacy** marks an older version once a newer one of the same family is listed, or a model its provider calls deprecated or has retired. **Show legacy models** reveals them. **New** marks a model released in the last two weeks, and **Retires ‹date›** one whose retirement is announced within 90 days.

Release and retirement dates come from two public model lists, [models.dev](https://models.dev) and [LiteLLM's](https://github.com/BerriAI/litellm). Each host reads them once a day and keeps a small copy. An unchanged list is not downloaded again, and if one list fails the other still works. Nothing about you is sent. Offline, the host uses its last copy.

When a provider offers a model your host hasn't seen it offer before, every device shows it once (**See models**), and the list tags it **New** for two weeks unless a release date says otherwise. Turning a provider on doesn't announce everything it has. **Tell me about new models** (Settings → Models) turns this off. **Look up model dates online** (Settings → Models) turns the lookups off, and Legacy then comes from versions alone.

## Accounts

Every provider can hold several logins. The first enabled one in **Settings → Accounts and providers** applies to new threads. When a thread hits a limit, Ramu moves it on its own only to another login that uses an API key, before trying another model. The next model in your fallback list starts on your usual login for its provider (the thread's own, when it stays on the same provider) or one with an API key, never on another subscription. It never switches to another subscription login by itself, because plan limits are meant for one person's ordinary use and providers' terms bar working around them. You can still pick any login yourself. Once a Claude, Codex or Cursor subscription is signed in, **Settings → Accounts and providers** notes beside **Add account** that separate personal and work logins are fine, but stacking your own subscriptions to get past limits can break the provider's terms, with a link to them. When the login it left has room again, the thread switches back. A provider or login turned off starts nothing: new threads, threads continuing after a stop or restart, and fallback switches all refuse it and say why.

When the login and model a thread uses reach 80% of a limit, a chip above the message box says so, on the desktop and the phone. On the phone, tapping it shows every limit and when each resets.

To pick a login yourself, open the model menu under the message box (on the phone, the model sheet). The **Account** row lists the provider's logins once more than one is turned on. Each shows its label (or its sign-in email), whether it uses an API key, and how much room it has for the thread's model, such as "58% of the weekly limit used" or "Limit reached · resets Thu 12:59", so you don't move to a login that is also at its limit. The thread moves over with its conversation. While a thread waits at a usage limit, a model or login you choose applies at once, so **Try anyway** and the automatic resume use it. Signing a login in, changing its key, or signing it in from a terminal and refreshing **Settings → Accounts and providers** updates its name and usage on every device. On the phone, **Settings → Accounts and providers** lists each login with how it signs in, and marks the one new threads use first with **Used first**. Its **⋯** menu signs it in again (Claude, Codex and OpenCode, in a terminal on the host), opens **Upgrade plan**, renames it, moves it up or down the order, turns it on or off, and removes it, as on the desktop. A change saves at once and offers **Undo**. **Add account** sits under the list, and a removed default login comes back with **Add the default CLI account back**.

### API keys

Claude Code, Codex, Cursor and OpenCode logins can use an API key instead of a subscription: choose the key button on a login in **Settings → Accounts and providers** on the host, or **Use an API key** beside a signed-out login. Usage is then billed to the key, and a login with a key gives a thread somewhere to continue when your plan's limit is reached. OpenCode asks which model provider the key is for. Codex keeps the key in its own login file. For the others, the key stays in the host's OS credential store and reaches only that login's processes. **Remove key** returns the login to its subscription (for Codex, sign in again). Antigravity takes Gemini and Agent Platform keys in its own **Login** dialog, which opens on the method the login used last. A Gemini key already saved under **Media** fills **Gemini API key**, and a key Antigravity signs in with also makes Gemini's video, speech and music. Under **Google account** it notes that Google may limit personal plans used outside its own apps, which a Gemini API key avoids. Ramu checks the Antigravity runtime it downloads against Google's published checksum before unpacking it.

Antigravity runs on Google's Antigravity CLI. An `agy` you installed (1.5 or newer) is used as it is, with nothing to download; **Update** runs its own `agy update`, which also brings an older `agy` up to 1.5. Without one, **Install runtime** downloads the CLI, about 85 MB, into Ramu's own folder. A download that drops or stalls continues where it stopped, including the next time you choose **Install runtime**. Each login keeps its own sign-in in a file under its profile, never in the OS keychain, so logins stay separate from each other and from the `agy` you use in a terminal. To sign in with a Google account or Gemini Enterprise, **Login** opens Google's page in your browser, on whichever device you are using. Allow access there, then paste the code the page shows into Ramu.

## Abilities

A provider offers an [ability](working-with-agents.md#abilities) to other providers' threads only after a live check passes on the installed version. The check is one small request using only that tool. It runs a minute after the host starts or when Settings asks, once per version and sign-in of the provider's chosen login. A failure is kept too, and isn't retried until the version or login changes. Each provider card in **Settings → Accounts and providers** lists the results under **Abilities**, with why one isn't available and **Check again**.

| Provider    | Checked abilities                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| Codex       | Web search (built-in search). Image generation and editing (built-in image tool), only where the login and model offer it. |
| Claude Code | Web search (`WebSearch`).                                                                                               |
| Both        | Long documents, when a model reports a context window of 400,000 tokens or more.                                        |

Cursor, Antigravity and OpenCode offer web search, long documents and reading images, each checked with a sample on that login first. Antigravity also makes and edits images with its image generator on the signed-in plan, including a Google account plan with no API key. Its plans include no speech or music model, so speech and music need a Gemini API key: the one Antigravity signs in with, or one saved under **Media**. OpenCode runs models from many providers, so each ability is checked on the model that suits it (the one with the largest context for long documents, otherwise its default), the ability's tooltip names that model, and helpers that need the ability run on it.

## Artifacts using a provider

An artifact you allow to use AI calls the host's signed-in providers, never a key of its own. **Fast** uses the maintenance model and **Smart** the default model. Each call counts against the artifact's daily limit, follows the same usage-limit fallback as other background work, and shows in **Activity** with the artifact's name. It is refused with a clear error when the provider is signed out or limited. See [Artifacts](artifacts.md#what-a-page-may-use).

## Environment variables

**Settings → Rules and environment → Environment variables** adds variables to every provider process on the host, for all providers or one. Paste `.env` text to fill several rows. Values stay in the host's OS credential store, and paired devices see only names. `RAMU_*` names are reserved. Other variables of the host's environment whose name or value looks like a credential are left out of provider processes, unless the project passes them through ([Agent secrets](../security-model.md#agent-secrets-and-exfiltration)); variables set here are kept.

## Access modes

Each thread runs at one of three modes, picked beside the message box: the button by the model on the desktop, and the button after the model on the phone. A change applies from the thread's next step.

- **Allow edits:** the agent edits files in the project and asks before other actions, where the provider supports asking. Ramu tools that ask you themselves (questions, starting threads, settings changes, the browser and computer) and tools of your [MCP servers](working-with-agents.md#rules-and-mcp), whose approvals Ramu applies on every call, never show a second card from the provider. This works the same in every provider.
- **Auto:** Ramu's own tools run without asking. Everything else follows the provider's automatic review, so risky commands still ask.
- **Full access:** commands and edits run without asking, as in T3 Code. What still asks comes from the agent itself: Claude's own safety checks, ask rules in your Claude settings, and the commands Codex judges dangerous. A production deploy asks too, in every mode. Each asks once, with its reason on the card, and can't be saved as a rule. Cursor's SDK can't pause a command, so Cursor threads in Full access never ask. Use it only for work you trust.

Approvals default to **Allow once**. On the phone an approval opens as a sheet, the same from the thread, **Needs you** (**Review**) and a notification: the thread and its host, the question, the exact command, why it is needed, then **Allow once**, **Always in this thread** and **Deny**, with **Open thread to reply instead**. A request that sends sensitive data, creates a project or links a host shows its full card there instead. For a command you can save a prefix rule (such as `git diff *`) for the project or for every project, from the card in the thread on desktop or on the phone (**Don't ask again for**). A saved approval can be forgotten from the card. **Saved approvals** in **Settings → Rules and environment** lists and removes them on the desktop and the phone, and **Remove displayed approvals** clears them all.

An approval for something that leaves your computer (sending a message or mail, commenting, pushing, publishing, paying or deleting) shows what it does, where it goes, every recipient and the exact content, the same on the desktop and the phone. Under them, Ramu's own check says what differs from your messages in the thread, such as a recipient you never mentioned or a push to `main` you never asked for. **Always allow this destination** lets later ones to the same place and recipients go without asking, until you remove it from **Saved approvals**. Content with a card number, an ID number, a password, a token or a key always asks, has its values hidden, and needs **I checked it and want to send this data** before **Allow once**. See [Outward actions](../security-model.md#outward-actions).

## Plan usage

**Plan limits now**, on the **Plan limits** tab of **Usage** (**Settings → Usage and limits** on the phone), has a section per provider with a row for every login on every connected host, showing its windows side by side with reset times, its plan, and the hosts it is signed in on, with a dot on each host whose threads use it. A login signed in on several hosts shows once, matched by the provider's account id or its sign-in email. A login no host can name that way is listed under its own host. With three or more hosts, a login names one host and a **+N hosts** button that lists the rest. Percentages are never added together. Account names stay hidden, and emails show masked (such as `a•••@g•••.com`), until you choose **Show accounts**, which this device remembers. A login with no name or email is the **Main login** (the CLI's own sign-in) or **Login 2**, **Login 3** and so on. Claude and Codex report their own usage. OpenCode, Cursor and Antigravity share usage only with their own apps, so their logins show a limit once one is reached, with its reset time when the provider gives it. Cursor's row links to its usage page. On the phone, **Plan usage** (from a thread's menu or the chip above the message box) lists the same login cards with the same **Show accounts** toggle, marks hosts that are offline and shows their last-known readings, and offers **Refresh usage**.

## Usage

**Usage** shows usage across every connected host. On the desktop it is the page **Usage and limits** opens in the [hosts footer](needs-you.md#hosts-footer) at the foot of the sidebar (⌘9); **Show usage** in the command palette opens it too. The footer's list shows each host's plan usage beside it: each provider's fullest window, colored as the limit nears, with its reset time in the tooltip. The page's list has **All accounts**, then each provider and, when a provider has several, its logins, each with its top limit or its cost for the period; choosing one narrows every figure beside it. The page has two tabs:

- **Plan limits:** the login cards described under [Plan usage](#plan-usage), with **Show accounts**.
- **Cost & tokens:** what agents' finished turns and Ramu's own model calls would cost at each model's public API price, beside what API keys were really billed. It shows how much each subscription saved against its price, the daily cost, the tokens (fresh input, cache reads and writes, output) and the cost by model. Each turn or call is counted by the model and login it ran on. **Agents and Ramu** splits the work into agents' turns and **Ramu's own work**: thread titles, commit messages, pull request drafts, branch names, asides, next-message suggestions, change and learning reviews, memory cleanup, tool reviews, theme drafts, page AI, project and model choices and ability checks, each with its own line. A host keeps its own calls for as long as the longest period.

Choose **Today**, **7 days**, **30 days** or **90 days**. With several hosts, **Host** narrows them to one host. The period and filters are remembered on this device, as is the second currency shown beside US dollars.

Turns on a model with no published price count in tokens only, and a host that could not be read is named rather than counted as zero. An aside answered on a Codex or OpenCode thread's own session counts as a call without tokens, because those providers report none for it.

On the phone, **Settings → Usage and limits** opens the same two tabs, and **Cost & tokens** in **Plan usage** opens the second. It has the same period and **Host** choices, an **Account** choice in place of the desktop's list, and the same **Agents and Ramu** split.

## Advisor

**Settings → What Ramu can do → Advisor** lets the agent ask a second model for an opinion. Asking starts a read-only thread on that model, briefed with the conversation so far; it reads the asking thread's checkout in place, cannot change anything, and reports its advice back into the asking thread, which shows it as a card you can open. Later questions from the same thread go to the same advisor thread while it fits. When the advisor model is a Claude model and the thread runs on Claude Code, Claude Code's own advisor answers inside the thread instead.

## Provider notes

- Ramu supports OpenCode 2 and runs one `opencode serve` per thread. A thread on OpenCode 1 does not start; its card in **Settings → Accounts and providers** offers **Update**, which runs `opencode upgrade --major` and replaces OpenCode 1 with 2. Antigravity uses ACP.
- Antigravity lists the models your Google plan offers, including its Claude and GPT models. Ramu identifies itself to the runtime as Zed, because Google offers those models only to the ACP clients it allows. Thinking levels show only on models that have them.
- ACP runtimes can't take input mid-turn, so **Steer** cancels the turn and continues with your message.
- Cursor steers within the turn.
