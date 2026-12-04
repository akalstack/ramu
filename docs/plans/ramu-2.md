# Plan: Ramu 2

Unfinished work, listed in [the roadmap](../roadmap.md#to-build). Delete this plan when 2.0 ships and move what stays true into the guides.

## The need

People now hand work to always-on assistants and talk to them like coworkers. Hosted bots (Grok Bot, ChatGPT dots, Claude Duet, Meta Muse) do this on the vendor's computer, on one vendor's model, with the person's data and sign-ins on its servers. Ramu has the engine for it on the person's own hosts, with their own plans, but not the front door: today a person picks a project, starts a thread, watches the thread list and chooses helpers.

In Ramu 2 the person says what they want once, in one chat; work shows up there as cards; the chat remembers them; Ramu tells them what needs them before they ask; and "every morning, check my pull requests" becomes a routine without opening Schedules.

People using bot products report that more bots often means more work: reports that claim changes never saved, routines that cost $1,048 in a month unnoticed, overlapping agents, picking the right agent by hand, and agents that ask instead of doing. Every part below is shaped to avoid those.

Ramu has few users, so 2.0 is a clean break: the app is redesigned around the chat, v1 compatibility code is removed, and a one-time migration carries each person's data over.

## What others do, and what Ramu 2 takes

Checked on 2026-12-04 from vendors' own pages and press where they exist, otherwise from comparison articles (marked below); vendors change these often.

| Product | What it does | What Ramu 2 does with it |
| --- | --- | --- |
| **Orca Bots** (open source, on the person's own computer) | Bots take jobs from Slack, Linear, GitHub, Gmail, a schedule or a webhook; a **Who can ask** list per bot; Google (Gmail, Calendar, Drive, Docs, Sheets) needs the person's own Google Cloud app and acts as the person, off per bot until turned on; "draft, don't send" is an instruction, not enforced; a read-only "look around" model run every 4 hours; no spend limit; 24 templates; imports from OpenClaw and Hermes | Same allowlist and per-bot switches. Google signs in without a Cloud app where the service allows, and sending is **Ask** in code, not in a prompt. Watching uses no model, and a monthly limit per agent exists. Event triggers from people not on the list start only read-only work (step 8) |
| **Grok Bot, ChatGPT dots, Claude Duet, Meta Muse** (hosted, always-on, on the vendor's cloud computer) | A Tasks list, approvals before sending, deleting, paying or signing, Slack and Teams teammates; Duet's **Allow Always** can switch the approval off; dots keeps memory on the vendor's side and clearing it means deleting the dot; Muse reaches WhatsApp | The same cards, **Needs you** and approvals, on the person's hosts and plans. Irreversible actions ask in every mode, with no **Always** (step 6). Memory stays local and editable |
| **Claude Cowork** (Dispatch and scheduled tasks) | Tasks from the phone to the desktop and scheduled tasks, on connectors and skills; they run only while the computer is awake with the app open | Keep working while away (step 1), the phone as a front door, and a headless host for when the laptop is closed |
| **ChatGPT scheduled tasks** | A Scheduled page; at most once an hour; unattended tasks pause after a period of inactivity | Routines ask again below hourly, and pause themselves when nobody has opened their results for 14 days (step 5) |
| **Cursor automations** | Several triggers on one automation; GitHub, GitLab, Slack (emoji reactions, new channels), Linear (new issue, status change, cycle end), Sentry, PagerDuty and webhooks | A routine can have several triggers; Slack reactions, Sentry and PagerDuty join the presets (steps 5 and 8) |
| **OpenClaw, Hermes** (self-hosted personal agents, per a comparison article) | Many chat channels, a heartbeat that costs tokens on expensive models, community skills, Hermes writing its own skills | Four channels at 2.0 with an allowlist, no model call for watching, skills stay reviewed, and **Automatic learning** is the self-written part. Importing from them is under **Later** |
| **Manus, Lindy** (credit-based, per comparison articles) | Credits that are hard to predict, billing complaints; Lindy moved to a Slack teammate | An estimate on every routine and a hard limit per agent, in dollars only for pay-per-token API keys |

Where Ramu 2 differs on purpose: it runs on the person's own plans and hosts, it never edits project files itself, and the card shows what it saw, not what the worker said.

## The model

- **Ramu** is the one chat a person talks to, on one host they choose (the one set to keep working while away, else the first host set up; **Settings → Hosts and devices** moves it). It answers questions itself and can read projects and the host's state, but never edits project files (artifacts are not project files, so it makes those itself): every change happens in a worker, so it always has a worktree, diff and undo. It hands the rest to an agent or a worker, on whichever linked host the project lives.
- **Agents** replace custom agents. An agent can help inside a thread (`@name`, **When to run**) and can have its own chat and routines, which makes it a specialist such as Ops or Triage. Few and earned: a new install has only the starters chosen in setup.
- **Work** is a thread: worktree, diff, terminal, browser, undo, review, pull request, recovery. It is the detail behind a card, not the main screen. Threads stay because provider sessions have a finite context and one folder, parallel work needs worktrees, and review and undo work per change.

## The redesign

The app is organized around the model, on the desktop and the phone alike:

- **Ramu** (where the app opens): the chat, with cards for work, questions, approvals and the morning brief. It replaces Home. Its message box has no project, model or access picker: Ramu works out the project, and the worker's model and access come from the agent and the person's defaults. All three show on the card, where the person changes them (step 3). Attachments, quotes and `@` mentions of a file, project, agent or running worker stay, so a person who knows where work belongs can say so in the message.
- **Agents**: each agent's chat, its work, routines, cost and limits, and **New agent**.
- **Work**: everything agents made, with three tabs: **Threads** (grouped by the agent or person that started it, filtered by project, host, identity and state, with **Done** and **Archived** as filters), **Pull requests** and **Artifacts**. It replaces the sidebar thread list, Inbox's **Running** and **Done**, and the separate Pull requests and Artifacts pages. Search (Cmd/Ctrl+K) searches all of it.
- **Needs you**: the one queue for approvals, questions, failures and learning reviews waiting for **Apply**, from every chat and thread, also a badge on **Ramu**. Finished threads are **Work**'s **Done** filter, and what Ramu learned is under **Settings → You → Memory**.
- **Projects**: files, Git, pull requests, deploys and the project's threads, as today, reached from a card or from **Work**.
- **Settings**, regrouped into **You** (identities, accounts, providers, memory, notifications), **Agents** (what Ramu can do, agents and starters, models, connectors, skills, rules and environment, cost and limits), **Hosts and devices** and **App**. Customize and the Usage page move in; each setting has one place, on the desktop and the phone alike (step 10).
- **The phone** has the same four places as tabs (**Ramu**, **Work**, **Needs you**, **Agents**) and Settings; Chats, Inbox, Pull requests, Artifacts and the iOS Compose tab go.

Thread, editor, diff, terminal, browser and review screens keep their behavior. Built from the app-owned components in `apps/web/src/components`, every string through `t()` with Indonesian.

## How it connects to the rest of Ramu

Bots add no parallel systems. Each piece uses what exists:

| Ramu feature | How bots use it |
| --- | --- |
| [Identities](../guide/identities.md) | A worker's identity comes from its project, looked up when it acts: Git author, provider login, GitHub account, connector accounts, browser profile and the guardrail are unchanged. Ramu's chat runs on its host's default identity's login and never borrows another's. An agent can be limited to one identity; its chat then runs on that identity's login and reaches only its projects, accounts and notes. |
| [Memory and learning](../guide/memory-and-learning.md) | Bots save to the existing levels (project, identity, everywhere). Ramu's chat and unlimited agents' chats read everywhere-level notes; an agent limited to an identity also reads that identity's notes; project notes load in the workers that work there. So Work notes never reach a Personal chat. **Automatic learning** saves what a chat should keep and **Memory cleanup** tidies it; no separate bot memory. |
| [Session checkpoint](../guide/memory-and-learning.md#session-checkpoint) | Rebuilds a chat's context when a session rolls over, instead of a summary of a summary. |
| [Goals](../guide/goals.md) | A worker gets a goal, with the project's verification command when it has one. Its card uses goal completion's check of reported files against the repository. |
| [Access modes](../guide/providers.md#access-modes) | Workers run at the person's default access, a read-only agent stays read-only, and production deploys and destructive commands ask in every mode. A worker started from the person's own request counts as theirs, so it needs no extra approval card. **Let agents start threads** off turns delegation off. |
| [Usage](../guide/providers.md#usage) and fallback | Each card, agent and routine shows its usage from Usage's data, in dollars on an API key and as a share of the plan's limit on a subscription (step 5). A worker at its limit falls back only within its identity's logins. |
| [Schedules](../guide/background-work.md#schedules) | Routines are schedules owned by an agent: steps, approvals, webhook and GitHub triggers, and pausing after failures all apply. |
| [Remote hosts](../guide/remote-hosts.md) | Ramu's chat lives on its one host and starts workers on linked hosts, with the identity warning when the Git author differs. Other hosts have no Ramu chat of their own; an agent's chat lives on its default host. |
| [Artifacts](../guide/artifacts.md) | Made from any chat and listed in **Work → Artifacts** (step 9). Records, AI, runs, sharing and installing stay; their services come from connectors. |
| [Plugins and MCP](../guide/plugins.md) | Become connectors (step 8). An agent can be limited to some connectors, so a new one does not reach every agent. Default: all its identity may use. |
| [Settings backup](../guide/account.md#backing-up-settings) | Agents and routines are part of settings backup and **Copy settings from…**. |

## Delivery

### 1. Agents and setup

- **Agents** replace custom agents: name, avatar, job, instructions, model, read-only, **When to run**, identity, default host, connectors, routines and a limit. **Chat** opens an agent's long-lived chat.
- **An avatar for each agent**, so its cards, chat, **Work** rows, **Needs you**, notifications and channel messages are recognisable at a glance. New agents get initials on a colour no other agent uses. The agent's page and **New agent** offer three ways to change it:
  - **Pick** from a built-in set of icons and colours (CI, review, triage, docs, mail, calendar and more), with no model call.
  - **Upload** an image, cropped to a circle.
  - **Generate** with the existing image generation (`generate_image`), drawn from the agent's name and job. It shows four options to choose from, regenerates on request, and runs only on a tap. When the host has no image model, the button explains why instead of appearing broken.

  Channels that allow a profile picture (Telegram, Slack, Discord) get the same avatar. On the phone, the avatar picker is the same sheet.
- **Three starters.** `reviewer` (one read-only second look, problems first, then what could be simpler, on a second provider's model when one is signed in), `security-reviewer` (before commit or pull request) and `test-writer`.
- **Setup** (`apps/web/src/onboarding`) shrinks from nine steps to four, ending in Ramu's chat instead of a project:
  - **Agents:** sign in to providers, as today. Each provider's model and effort take the recommended defaults, changed later in **Settings → Agents → Models**; the model-mode, per-provider model, limits and project steps go.
  - **How much help:** **Just Ramu** (no starters, fewest tokens), **Recommended** (preselected: `reviewer` and `security-reviewer`, with today's token switches at their defaults) or **Everything**. **Customize** shows the starters and token switches as switches marked **Uses more tokens**. **Add a starter** in **Agents** brings any back later.
  - **Access:** default access, as today.
  - **While you're away:** **Keep working while I'm away** (start at login and keep the host awake), notifications, the morning brief time and pairing the phone. Off for **Just Ramu**, on for the others.
  - Identities are not a step: when Ramu finds projects with different Git authors, it offers identities in its chat.
  - A headless host gets **Recommended** helpers and keeps working; it has no desktop notifications, so its messages reach the paired phone.

### 2. Ramu's chat

- A long-lived thread in a home folder under Ramu's data folder, not listed with projects. It answers "what's running?" and "what did Ops do last night?" from the host's state, not its transcript.
- **Rolling sessions keep it accurate.** The person sees one chat; behind it, a new provider session starts each day, near a token budget well below the model's limit, or after the cache expires on a long chat. A new session gets the agent's instructions, memory as above, open work read from the host, the last checkpoint and the last few exchanges verbatim, never an earlier summary. Job details stay in workers. Older messages stay scrollable and searchable through session recall. **Start fresh** begins a new session at once.

### 3. Work as cards

- A worker (`apps/server/src/background/agentThreads.ts`) shows as a card in the chat that started it: job, owner, project, identity chip, host, state and result (pull request, deploy, files), live.
- **The card shows what Ramu saw.** Files from the thread's **Changes**, checks from exit codes, pull request and deploy from the forge and platform. A claim Ramu did not see is marked beside it, and the bot reports facts, not the worker's prose.
- **Where it runs is chosen for the person and shown first.** Ramu picks the project with the matching that Home's **Auto** does today (`apps/server/src/workspace/projectRouter.ts`): the message, the chat's recent work, mentions, and projects on linked hosts. The card shows the project, model and access before the worker changes files, with **Change** for each. When no project fits, the card offers the likely ones and **New project** instead of guessing; when several fit equally, Ramu asks in one line.
- **Talk to a worker directly.** `@` in the message box also lists running workers (by job, with project and host), and a card has **Reply**. A message sent that way goes straight into that worker's session on its own host, with no Ramu turn, so it costs only the worker's turn, as typing in a thread does in v1. Opening the worker from **Work** gives the same box. Ramu learns of it from the host's state, not a relay. A worker on an offline host says so instead of queuing; a finished worker's session reopens (one model turn); and starting new work always goes through Ramu. The worker's project, host and identity do not change.
- **Stop**, approvals and questions work on the card; **Open** opens the thread. Bots never answer approvals for the person.

### 4. Routing

- Ramu answers questions itself and does simple changes in one worker, with no extra routing turn. It hands work to an agent when one fits, showing the choice on the card before files change; **Give to…** reassigns in one step and `@name` picks directly.
- After several requests of one kind, Ramu offers an agent for it (**Create** / **Not now**), never one overlapping an existing agent. An agent unused for 30 days, or overlapping another, is offered for removal.
- Every bot's default instructions: take the obvious path, ask only what is costly, public or hard to undo, and answer in a few plain lines.

### 5. Routines

- A routine said in a chat becomes a schedule owned by that agent (`apps/server/src/background/schedules.ts`), confirmed in one card with its frequency and its estimate (step 5: dollars on an API key, share of the plan on a subscription). More often than hourly asks again; a duplicate of another agent's routine offers to move it instead.
- **Several triggers, one routine.** A routine can start on a schedule and on connector events together (a nightly run plus a failed check), and runs when any fires, as Cursor's automations do. Each shows the trigger that started it.
- **Self-pausing.** A routine whose results nobody opened for 14 days pauses and says so in **Needs you**, instead of running for months unread.
- Runs post as cards in the owner's chat. The agent's page lists routines with **Pause**, **Run now**, history and cost.
- **Limits follow how the login pays.** On a pay-per-token API key, routines show an estimated monthly cost and an agent has a monthly dollar limit. On a subscription (Claude, ChatGPT and other plans), a dollar figure would mean nothing, because the plan costs the same however much it is used. There, an estimate is runs a month and the share of the plan's usage window it takes (for example "about 3% of your weekly Claude limit"). The agent's limit is a share of that window, so one agent's routines cannot use up the plan the person needs for their own work. Cards and agent pages use the same units, read from Usage's data for that login.
- An agent at its limit pauses its routines and says so in **Needs you**. Pausing or removing an agent stops its routines, triggers and workers.

### 6. Permissions and control

- **Asked when first needed.** Computer use (macOS Accessibility and Screen Recording), the browser, a connector account, a linked host or a production deploy are asked through their existing cards, in the chat that needs them, with the reason. Declining makes the bot take another way or say it can't.
- **Blocked, not silent.** A bot missing a grant says so with the one action that fixes it (**Connect GitHub**, **Keep working while I'm away**), never retrying in a loop; a routine blocked this way pauses after its first failure.
- **What Ramu can do**, at the top of **Settings → Agents** on the desktop and phone, lists every grant with its state and a switch or **Set up**, opening the setting itself. Any grant can be turned off at any time, taking effect at the next step. Per agent the person narrows further: read-only, one identity, some connectors, a monthly limit, no proactive messages.
- Irreversible actions (destructive commands, production deploys, pushes the guardrail stops, purchases) ask in every mode. A bot never grants itself anything: a `settings_change` to a grant under **What Ramu can do** waits for the person's approval even in **Full access**.

### 7. Proactive Ramu

- **Watching without a model.** The host already follows pull requests and their checks and reviews, deploys and live addresses, schedules, new issues, usage limits and **Needs you**. Ramu's chat looks at these every few hours and on each change with no model call. Only when something needs the person (a red check on their pull request, a review waiting on them, an app down, a routine failing, a plan near its limit) does a model turn say it in a line with the next step, such as **Fix it** or **Open**.
- **A morning brief** at the time chosen in setup: what finished overnight, what waits on them, what is running and the day's routines. It is assembled from the host's state as cards, with no model call; a model turn runs only to explain an item that needs the person.
- **Offers, not actions.** Ramu may start read-only work on its own (look into why a check failed) but asks before changing files, spending beyond a small budget, or anything public or hard to undo.
- **Quiet by default.** A few messages a day at most, merged when several arrive together, none outside the person's hours, never repeating a phone notification; **Don't tell me about this** on each kind, saved as a memory note.

### 8. Connectors, channels and triggers

**Connectors** replace plugins, Shared MCP servers and the separate channel and trigger setups. The word matches what people now meet elsewhere (Claude, Mistral, Replit and Orca say connectors; ChatGPT instead folded its apps into a Plugins directory in July 2026, so that one name is not settled), and one connector per service replaces four places to look. **Skills** stay separate: they are know-how, not a connection.

A connector is one card per service (GitHub, Linear, Slack, Sentry, Notion, Gmail, Vercel, a webhook, any MCP server) with up to four things it can give, each shown only when the service has it:

- **Act:** the tools agents use, today's MCP servers and plugin tools. Reading is allowed by default; each writing tool is **Ask**, **Allow** or **Off**, per connector.
- **Trigger:** events that can start a routine (a new issue, a review requested, a Sentry error, a webhook), so trigger presets come from the connector, not a separate list.
- **Chat:** the connector is also a channel to Ramu or one agent (Slack, Discord, Telegram, WhatsApp; below).
- **Data:** read-only queries for artifacts and dashboards, today's plugin data sources.

Each card shows its **accounts per identity** (Work and Personal can each have their own Slack), **which agents may use it** (all its identity's agents by default), and **its health**: last success, sign-in expiry and the last error. A connector that breaks (expired sign-in, a failing server) goes to **Needs you** with **Reconnect**, and the routines and agents that depend on it say so instead of failing silently, which was a common complaint about hosted bots.

- **Finding one:** **Settings → Agents → Connectors** lists the connected ones first and a directory below. When an agent needs a service, Ramu suggests its connector in the chat with **Connect**, as plugin suggestions do today. **Add your own** takes an MCP server address or command, or a webhook.
- **One card per sign-in, with parts.** A vendor that signs in once for several products is one connector with a switch per part, so the person signs in once, sees one health and one account list, and still turns a part off. **Atlassian** is Jira and Confluence (and Bitbucket where the account has it), **Google** is Gmail, Calendar, Drive, Docs, Sheets and Slides, **Microsoft** is Outlook, Calendar, OneDrive, SharePoint and Teams. A service with its own sign-in stays its own card (Linear, Notion, Asana). Parts matter for safety: **Gmail** can be read while sending stays **Ask**, and **Calendar** can be on while Gmail is off.
- **Directory at 2.0**, by what people use now, each shown only if its service offers the matching kind of access (hosted MCP servers first, so a person signs in instead of pasting keys). Each lists which of Act, Trigger, Chat and Data it gives:
  - **Code and delivery:** GitHub, GitLab, Bitbucket, Sentry, Vercel, Cloudflare, Netlify, Supabase, Datadog, PagerDuty.
  - **Work tracking and docs:** Atlassian (Jira, Confluence), Linear, Asana, monday.com, ClickUp, Notion, Figma, Canva, Box, Dropbox.
  - **Mail, calendar and files:** Google (Gmail, Calendar, Drive, Docs, Sheets, Slides), Microsoft (Outlook, Calendar, OneDrive, SharePoint, Teams).
  - **Chat:** Slack, Discord, Telegram, WhatsApp, Microsoft Teams.
  - **Customers and sales:** HubSpot, Salesforce, Intercom, Zendesk, Stripe.
  - **Meetings and notes:** Zoom, Granola, Fireflies, Obsidian.
  - **Open:** webhook, any MCP server, a CLI.
  - Ramu ships the first-class ones with tested triggers and write defaults; the rest come through the same directory as plain MCP connectors with the default (**Reading** allowed, writing **Ask**). Adding one later is a catalog entry, not code, unless it needs triggers or **Chat**.
- **Mail and calendar are the sensitive ones.** Their text is untrusted data like any message from outside, so an email cannot instruct an agent; sending, deleting, inviting others and sharing a file are always **Ask** at first, and a routine like "every morning, summarize my unread mail" reads only. Jira and Confluence content is treated the same way.
- **Bundles.** A directory entry can install a connector and the skills that go with it in one tap (Jira with a triage skill, Gmail with an inbox-summary skill), shown as one entry with its parts listed. The person sees a connector and skills, never a "plugin"; sharing an entry shares both.
- **On the host:** connectors run on the person's hosts, with secrets in `credentials/`, never on a Ramu server. The plugin package format becomes the connector format; a v1 plugin's skills become skills and its servers, CLIs and data sources become one connector.
- **Agent tools:** `plugin_search`, `plugin_install` and `plugin_create` become `connector_find`, `connector_add` and `connector_create`.

People already live in chat apps, so Ramu's chat and each agent's chat can be reached from them. A channel is another door into the same chat: one conversation, one memory, the same cards rendered as the app allows.

- **Channels** are connectors with **Chat**: Slack, Discord, Telegram and WhatsApp, each run by the host (`apps/server/src/channels`). Each links to Ramu's chat or one agent.
- **Who may talk: an allowlist per channel.** Anyone can message a WhatsApp number or a Slack bot, so a channel acts only for senders on its list in the connector card. The person links their own account with a one-time code from the app (**Owner**). They can add others by phone number or user ID (**Can ask**): those senders' questions are answered and their requests start work under the agent's limits, but anything that changes files, spends beyond a small budget or posts publicly waits for the owner in **Needs you**. A sender not on the list gets no reply at all, so the number does not reveal it is a bot; the card counts ignored messages ("12 from 3 senders this week") with **Allow** beside each. A message from a channel is a request, but its text is untrusted data like any message from outside.
- **Direct messages and groups.** Both work. A group must be added to the channel's list too. In a group, the bot answers only when mentioned or replied to, and only to a sender on the list; others in the group can mention it without effect. It reads the message it was called with and the one it replies to, not the group's history, and answers in that group's thread or as a reply. Anything private (costs, other projects, **Needs you**, the morning brief and proactive messages) goes to the owner's direct messages instead of the group.
- **What works there.** Requests, questions, the morning brief and proactive messages, and **Stop**. Approvals for anything irreversible (pushes the guardrail stops, production deploys, destructive commands, grants) open the app or phone instead of being answered in the channel.
- **WhatsApp, two ways:**
  - **WhatsApp Business Cloud API** (official, recommended): needs a Meta business account and a dedicated number; Ramu walks through it.
  - **Linked device through Baileys** (unofficial, for personal setups): Ramu shows before setup that it is not allowed by WhatsApp's terms and the number can be banned, and asks for a separate number, never the person's own. It sends only replies to senders on the list, in direct messages or in the allowed groups that called it, never bulk or first messages, and paces them.
- **Trigger presets** come from connectors and join the existing ones for routines: **Linear issue assigned to me**, **Review requested from me** (GitHub, GitLab), and **Nightly dependency check** (outdated or vulnerable packages, a pull request when updates pass the checks).
- **More triggers from connectors:** **New mail matching…** (Gmail), **Before a meeting** (Calendar), **Slack message reacted to with an emoji** (hands that message over without typing), **New Sentry error** and **PagerDuty incident**. Google parts are off for each agent until turned on there.
- **Events from people not on the list.** A trigger fired in a shared place (a public issue, a shared Slack channel) is not an allowlist sender, as in Orca where such events run for anyone. Here such an event starts read-only work or a card in **Needs you**, never a change, and its text is untrusted data.

### 9. Artifacts

The person sees one word, **Artifacts**, for everything an agent makes to keep. **App** stays only as the label of the interactive kind and in **Install as app**, never as a separate place or button; "Apps" beside **Connectors** would also repeat ChatGPT's mix-up of the two. An App artifact already does what Claude's artifacts now do: it keeps data, calls AI, runs on its own and installs on the desktop. 2.0 keeps all of it, lets Ramu's chat make artifacts and lets them use connectors, and keeps one way to make an artifact (ask), two ways to change it (ask, or type for text) and one way out for code (**Make it a project**).

| Capability | Today | In 2.0 |
| --- | --- | --- |
| Keep data (records, up to 10,000 and 20 MB, export and CSV import) | There | Unchanged |
| Call AI (`ai.ask`, `ai.run`, `ai.image`) with a daily budget, **Ask this artifact** | There | The budget shows in **Settings → Agents → Cost and limits** with each agent's |
| Run on its own (hourly, daily, weekly), record triggers, webhook, notifications | There, listed on the Schedules page | Shown on the artifact; its asks and failures go to **Needs you**, its notifications follow quiet hours |
| Install as a desktop app, phone home-screen widget, **Add to Home Screen** link | There | Unchanged |
| Share links to paired devices, **Open to anyone**, **Publish to the web**, **Make it a project** | There | Unchanged |
| Use outside services | Partial: Shared MCP servers allowed one by one, plugin data sources, declared HTTPS sites | Through connectors: **Act** tools (with the connector's **Ask**/**Allow**/**Off**) and **Data** queries, on the account of the artifact's identity. A share link's viewers still can't reach them |
| Start from the chat | Partial: a thread's agent makes one; **Make an artifact from this thread** | Ramu's chat makes and revises artifacts itself, since an artifact is not a project file, and opens one by name ("open my ledger") |
| Start on a connector event | Not there (webhook and record triggers only) | A connector **Trigger** can start an artifact run, as it starts a routine |
| Where they live | **Artifacts** page and phone tab, filtered by kind | One list in **Work → Artifacts**: newest first, pinned on top, searchable by title and kind, each row labeled with its kind. No kind filter and no starters gallery: like Claude's Artifacts page and ChatGPT's Library, it is for finding again, and **Duplicate** starts from an existing one |

- **Changing an artifact.** Asking is the default for every kind: in any chat, or **Edit** to point at an element and say what to change. Words are also typed directly, since fixing a typo by asking costs a model turn: **Edit text** for docs, decks and designs, **Edit text** and **Edit labels** for Mermaid diagrams, as today. Saving keeps today's versions and line-by-line merging with an agent's or another device's version.
- **No code editing inside artifacts.** **View code** stays read-only. Changing an app's code by hand goes through **Make it a project**, which gives a real folder with Git, the diff view and undo, edited in the person's own editor or by an agent in a thread, instead of a second, weaker editor.
- **Live co-editing goes.** The presence line ("Also being edited on MacBook · Goals"), the once-a-second sync between open editors and the quiet-minute save are removed. Two devices editing the same text still merge on **Save**, and a clash still refuses the save and keeps the person's text.
- **Who owns it.** An artifact made in Ramu's chat belongs to the person, in no project unless one was named; one an agent made in a thread belongs to that thread's project. An artifact's runs use its own AI budget, not an agent's monthly limit.

### 10. Settings

Today's Settings has 22 sections in four groups named for v1 (Personal, Agents, Agent tools, Access & host, in `packages/shared/src/settingsMenu.ts`), plus a separate Customize page, a Usage page and an Agent setup wizard. A person looking for "connect Jira" or "why did Ops stop" has to know which one it is in. In 2.0 Settings follows the same model as the rest of the app and is reworked as a whole, not just regrouped.

- **Four groups, named for what the person is doing there:**

| Group | Sections | From v1 |
| --- | --- | --- |
| **You** | Identities, Accounts and providers (each login says whether it is a subscription or an API key), Memory and learning, Notifications and morning brief | Identities, Account, Providers, Memory & learning, the notification parts of Background |
| **Agents** | What Ramu can do, Agents and starters (defaults for new agents; each agent's own settings stay on its page), Models, Connectors, Skills, Tools (Browser, Computer, Test devices, Git), Rules and environment, Usage and limits | Models, Cost & tokens, Agent setup, Plugins, Customize, Goals & delegation, Browser, Computer, Test devices, Git, Permissions |
| **Hosts and devices** | Where Ramu lives, linked hosts with their version and **Update**, paired phones, keep working while away | Devices & access, Background |
| **App** | Appearance, Editor and terminal, Keyboard shortcuts, Updates, About, the kept v1 profile copy | Appearance, Editor & Terminal, Keyboard shortcuts, About; what is left of Threads after the sidebar list goes |

- **Each group opens on its state and next action, not a form.** The top of a group says what needs the person, such as "Sentry sign-in expired, 1 routine paused", "old-laptop is on 1.1, **Update**" or "Ops used 9% of the Claude plan this week", with the button that fixes it. The settings come below.
- **One place per setting, and settings that belong to an agent live on the agent.** An agent's model, connectors, routines, limit, avatar and channels are edited on its page under **Agents**. **Settings → Agents** holds only the defaults and what all agents share, so the same switch never appears in two places.
- **Changes apply at once, with Undo.** Switches, grants and choices apply immediately and show **Undo**, matching "any grant can be turned off, taking effect at the next step". Only multi-field editors (rules, environment, an agent's instructions) keep an explicit **Save** with the existing staged changes (`stagedChanges.tsx`), and leaving with unsaved edits still asks.
- **The host is visible, not a hidden scope.** A setting that lives on a host shows the host's name next to it. Where it differs between linked hosts, it shows **Different on home-server** with a way to match, which replaces the global host picker at the top of Settings (`SettingsScope.tsx`).
- **Search and chat find the same place.** Settings search covers every section's settings by their 2.0 names. Asking Ramu ("turn off the morning brief") uses the existing `settings_find` and `settings_change` tools and answers with a card that changes it and links to the setting.
- **The same on the phone.** The groups and section names come from the one shared list, so the phone (`apps/mobile/src/runtime/settingsModel.ts`) shows the same four groups with the desktop-only sections (Editor and terminal, Keyboard shortcuts) left out.
- **Built from the existing pieces.** Sections reuse the current setting components (`ToggleRow`, `ProviderCard`, `PermissionRules`, `Usage`, `Identities` and the rest) inside the new groups. `settingsMenu.ts` gets the new groups and section ids, `settingsSearch.ts` and the Customize routing (`desktopCustomizeSection`, `openPluginSettings.ts`) follow, and the renames in step 11 apply to their files and strings.

### 11. The v2 break

- **One migration from v1.** On first start, 2.0 converts a profile written by the last 1.x release in one transaction: its database (projects, threads, sessions, schedules, reviews), settings, custom agents (to agents; untouched `second-opinion` and `simplifier` become `reviewer`, edited ones stay the person's own), memory and credentials references. It keeps a copy of the v1 profile beside it until the person removes it from **Settings → App**, and refuses a profile older than the last 1.x with a message to update to it first. Settings backups and exports from v1 are converted on import the same way.
- **A new baseline.** `apps/server/src/db.ts` starts over from a 2.0 schema; the v1 migrations and the pre-0.1.0 baseline check go, replaced by the v1 converter.
- **Compatibility code removed.** Fallbacks for older hosts, phones and saved settings, old names kept for renamed settings, tools and links, and readers for retired formats come out across the server, web, phone, desktop and shared packages (a rough search finds about 360 comment lines marking such code in about 130 files). Each removal keeps or adds a test of the current behavior.
- **Protocol 2.** `PROTOCOL_VERSION` becomes 2. A v1 phone, desktop or linked host connecting to a 2.0 host, or the reverse, gets **Update Ramu to connect** instead of partial behavior. The one exception: a 2.0 device seeing a v1 host offers **Update this host**, using the host update v1 already has ([Keeping hosts up to date](../guide/remote-hosts.md#keeping-hosts-up-to-date)), so no host is left unreachable. The phone and desktop apps release 2.0 together.
- **What 2.0 removes**, because the chat, **Work**, **Needs you** and the agent pages do it now. Each goes with its code, settings, strings and tests; the v1 converter maps any saved value it had.
  - **Screens:** Home and its feed (`NewThread.tsx`, `Home.tsx`, `HomeAgents.tsx`, `HomeSection.tsx`); Inbox with its one-host and many-host versions (`apps/web/src/inbox`, `HostsInbox.tsx`); the sidebar thread list and its usage footer; the Schedules page (`Automation.tsx`), since routines live on agent pages and artifact schedules on their artifact; the Customize page; Settings' **Cost & tokens** redirect; the Archived threads dialog; the **Artifacts** kind filter and live co-editing of artifacts (step 9); thread summaries and their view (`apps/web/src/summaries`), replaced by the morning brief and cards. On the phone, the matching tabs and screens.
  - **Settings:** `autoProjectSelection` (Ramu always picks), `recentChats`, `recentChatMode` and `threadRowBranches` (no sidebar list), `warnModelChange` (the model is changed on the card), `showUsageLimits` (cost shows on cards and agent pages), `autoWatchPullRequests` and `followPushChecks` (always on: proactive Ramu depends on them), `notifyAgentDone` (folded into **Notifications** with quiet hours), the summary settings (`summaryInterval`, `summaryMemory`, `summarySkills`), and `keepAwake` / `keepAwakeWhen` as separate choices (one **Keep working while I'm away**).
  - **Ramu tools,** fewer and plainer for agents: `schedule_*` become `routine_create`, `routine_update` (pausing included), `routine_delete`, `routine_list` and `routine_run_now`, owned by an agent; `memory_archive`, `memory_restore` and `memory_merge` go (Memory cleanup merges, `memory_forget` retires, and restoring is the person's, in Settings); the twelve `skill_*` tools become `skill_find` (list, search and inspect), `skill_install`, `skill_create`, `skill_update` (including from its source and moving) and `skill_remove` (including disabling); `watch_pull_request` and `unwatch_pull_request` go, since Ramu follows every pull request a worker opens and the person's own.
  - Anything else a screen, setting or tool duplicates is removed in the same pass: one place to see usage (the Usage page under **Settings → Agents**, plus each card), one way to reach archived threads, one inbox implementation.
- **Names follow the new model.** Code, files, routes, database tables, settings keys, RPC methods, tool names, docs and strings use the words the person sees, so a reader of the code finds what the app says. Done in the same pass as the removals, in one mechanical commit per rename with no behavior change, so each is reviewable, and `rpcResults.generated.ts` regenerated after the RPC ones. The v1 converter maps old table names and settings keys; nothing in 2.0 keeps an old name as an alias.

  | v1 word | 2.0 word | What changes |
  | --- | --- | --- |
  | Plugin, Shared MCP server | **Connector** | `apps/server/src/plugins` becomes `connectors` and `apps/server/src/mcp`'s shared-server code joins it; settings `sharedMcp*`, `mcpServers` and the `plugin*` keys; web plugin screens and strings; tools `plugin_*` to `connector_*`; `/plugins` to `/connectors`; the on-disk package folder and manifest name |
  | Custom agent | **Agent** | `settings/CustomAgents.tsx`, `customAgents` settings and tables, `ramu_agent` types and their docs |
  | Schedule, Automation | **Routine** (owned by an agent) | `Automation.tsx`, `ScheduleSteps.tsx`, `WebhookSchedule.tsx`, `background/schedules.ts`, the `schedules` table, `schedule_*` tools and RPC methods; an artifact's own timer stays an artifact run |
  | Home, New thread | **Ramu** (the chat) | `Home*.tsx`, `NewThread.tsx` replaced by `ramu/` in `apps/web/src`; the phone's matching screens |
  | Inbox | **Needs you** | `apps/web/src/inbox`, `HostsInbox.tsx`, its RPC methods, strings and docs |
  | Thread list, Pull requests and Artifacts pages | **Work** (tabs **Threads**, **Pull requests**, **Artifacts**) | page and route names, the sidebar components, search scopes |
  | Background thread, agent thread | **Worker** where the code means one a chat started | `background/agentThreads.ts` becomes `workers.ts`; **Thread** stays the name of the screen and record behind a card |
  | Channel (as its own setup) | **Connector with Chat** | `apps/server/src/channels` stays as the host's chat runner under `connectors/`, settings and docs say connector |

  Also renamed in the pass: settings groups to **You**, **Agents**, **Hosts and devices** and **App**; feature guides in `docs/guide` (`plugins.md` to `connectors.md`) with every link to them; i18n keys and Indonesian strings for each renamed word; and test files and fixtures named after the old words. A rename is skipped when the word is only an implementation detail the person never sees (for example a provider's own "session" or MCP in a protocol file), and the plan's own file names (`ramu-2.md`) stay until 2.0 ships.

- **Docs rewritten** for 2.0: the guides describe the new navigation and nothing of v1; the release notes list what moved and what was removed.
- **A new tagline**, since "Every coding agent. One workspace." describes the v1 app (pick a provider, work in a workspace) and not a chat that does the work. 2.0 says: **Tell Ramu. Your agents ship it.** The line under it: "One chat runs Claude Code, Codex and your other coding agents on your own computers. It picks the project, hands out the work, shows what really changed and tells you when something needs you, even from Telegram or WhatsApp. Free and open source, on accounts you own." The short form, where one line fits: "One chat for every coding agent, on your own computers." It changes together, when 2.0 is released and not before:
  - `README.md`: the heading, the paragraph under it, and the sections that list Home, Inbox and plugins (**What's inside**, **Why Ramu**), rewritten for Ramu's chat, **Work**, **Needs you**, agents, connectors and channels.
  - getramu.dev (`apps/site/src/pages/index.astro`): the page title, description, link-preview title and text, the hero heading and line, and the sections showing v1 screens; the footer line (`apps/site/src/components/footer.astro`); the plugins directory (`apps/site/src/pages/plugins.astro`) becomes **Connectors** at `/connectors`, with `/plugins` redirecting there since outside pages link to it; the link-preview image (`apps/site/scripts/og.html`, regenerated) and its alt text.
  - The Linux listing (`packaging/flatpak/dev.getramu.Ramu.metainfo.xml` summary and description, the `Comment` in `dev.getramu.Ramu.desktop`) and the `description` in the root and desktop `package.json`.

## Acceptance

- **Representative task:** on a fresh install, "CI is red on main in ramu, fix it and open a pull request" in Ramu's chat produces a card in the right project under its identity, the pull request link in the same chat and a phone notification when it is ready, with no project, thread or helper chosen.
- **Migration:** a profile from the last 1.x opens in 2.0 with every project, thread (reachable from **Work** and search, with diff and undo), schedule, agent, memory note, identity and paired device; untouched starters became `reviewer`; the v1 copy is kept. An older profile is refused with the update message. A v1 phone connecting to a 2.0 host says to update.
- **Setup:** four steps from first launch to Ramu's chat. **Just Ramu** ends with no agents and the host not kept awake; **Recommended** with `reviewer` (on a second provider when signed in) and `security-reviewer`, starting at login, kept awake and notifying.
- **Identities:** with Work and Personal identities, a request about a Work project commits as the Work author on the Work login; a Personal project's notes never appear in a Work agent's chat; an agent limited to Personal cannot start work in a Work project.
- **Long chat:** after a week of daily use across providers, no session exceeds its budget or starts from a summary of a summary, a corrected preference applies in its corrected form, and "what's open?" lists exactly the host's open work, including a job changed since it was last mentioned.
- **Trust and cost:** a worker claiming an unsaved change or unrun tests shows the mismatch and the bot does not repeat the claim; a 15-minute routine asks again, shows its estimate and stops at the agent's limit; an agent on a subscription shows no dollar figure, only runs and its share of the plan's limit, and one on an API key shows dollars; a generated avatar takes one tap and shows four options, and a picked one needs no model; a paused agent leaves nothing running.
- **Permissions:** a routine needing GitHub on a host without it pauses after one run with **Connect GitHub**, and **Run now** succeeds once connected; no grant changes without the person.
- **Proactive:** a check failing overnight on the person's pull request appears in the morning brief with **Fix it**, which starts a worker; a day with nothing new costs no model turn at all, brief included.
- **Direct message:** `@` a running worker on a linked host and send a line; it reaches that worker's session with no Ramu turn, shows in its thread and card, and an offline host says so without queuing.
- **Routing:** a misrouted request is reassigned with **Give to…** in one step, and a wrong project is corrected with **Change** on the card, both shown before files changed. A request naming no project that fits none gets the likely projects and **New project**, not a guess.
- **Atlassian and Google:** one sign-in to Atlassian gives a Jira and Confluence card with a switch each; "summarize my unread mail every morning" works from Google with Gmail on and sending still **Ask**, and turning Gmail off leaves Calendar working.
- **Connectors:** GitHub is one card with its Work and Personal accounts, its tools, its triggers and its health; an expired sign-in shows in **Needs you** with **Reconnect** and the Ops routine that uses it says why it paused; a v1 plugin arrives as one connector plus its skills.
- **Channels:** a message from the linked Telegram account starts work and gets the card's result back there; a message from a sender not on the list gets no reply and is counted on the card; a **Can ask** sender's request that would push waits for the owner in **Needs you**; in an allowed WhatsApp group the bot answers only an allowed sender who mentions it, and a cost question asked there is answered in the owner's direct messages; a push the guardrail stops is approved only in the app or phone. WhatsApp setup through Baileys shows the ban warning and asks for a separate number before linking.
- **Artifacts:** "make me an app to track my expenses" in Ramu's chat keeps an App artifact with records, without opening a thread; **Work → Artifacts** finds it by searching its title, and **Duplicate** copies it to start another; a typo in a doc is fixed with **Edit text** without a model turn, and an app's code is changed only through **Make it a project**; two devices saving the same doc merge without live sync; an artifact reading GitHub through the connector uses the Work account in a Work project; a failing scheduled run shows in **Needs you**; no screen or button says "Apps".
- **Tagline:** after the 2.0 release, the README, getramu.dev (page, footer, link preview and its image) and the Linux listing all say "Tell Ramu. Your agents ship it." and none still says "One workspace".
- **Triggers and cost:** a routine with both a nightly schedule and a failed-check trigger runs from either and shows which; one whose results nobody opened for 14 days pauses and says so in **Needs you**; a public issue comment from someone not on the list starts only read-only work.
- **Names match:** a search of code, settings, routes, tables, tools, strings and docs for the retired words (plugin, Shared MCP, custom agent, schedule as a feature name, Automation, Inbox, Home) finds nothing outside the v1 converter, third-party protocol names and release notes, and `/plugins` redirects to `/connectors`.
- **Less to learn:** the desktop and phone each have Ramu, Work, Needs you, Agents and Settings and nothing else at the top level; no setting, tool or screen listed as removed remains in code, strings or docs; a saved v1 value for a removed setting migrates or is dropped without error.
- Desktop and phone both work, every string has an Indonesian translation, the full test suite and typechecks pass, and `pnpm build` then `pnpm test:desktop-smoke` pass.

- **Settings:** each v1 settings section, Customize and the Usage page maps to exactly one 2.0 section, and a search for any setting's name finds one result; the desktop and the phone show the same four groups; turning a grant off applies without **Save** and **Undo** restores it; a setting that differs between linked hosts says so next to it; an agent's model or limit is changed only on its page.

## Later

- **Import from OpenClaw or Hermes**, as Orca offers: bring over a personal agent's memory, skills and routines, skipping keys and sign-ins (reconnected as connectors) and arriving with routines paused. Only if people ask once 2.0 is out.
- **More channels** (Signal, iMessage, email, Matrix) by demand, each as a connector with **Chat** and the same allowlist. Hosted bots mostly stop at Slack, Teams and WhatsApp, so these are not a reason to delay 2.0.
- Group chats inside Ramu with several of its bots (groups in Slack, Discord, Telegram or WhatsApp already work, step 8), only if people ask for them after 2.0: Ramu already hands work between agents, and in hosted products several bots in one chat answered the same message and multiplied cost. If built, only the addressed bot answers.
