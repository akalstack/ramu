# Configuration

## Host settings

The host keeps its settings in `settings.json` in its data folder, beside `ramu.db`. Settings writes it. You can also edit it by hand, and Ramu reloads it. An invalid file is ignored and the last valid settings stay active. Keep it private. It can hold provider paths and account configuration.

```json
{ "language": "en", "accent": "teal", "defaultCheckoutMode": "worktree" }
```

Settings has four groups, the same on the desktop and the phone (the phone leaves out Chat apps, the editor and shortcuts):

| Group | Sections |
| --- | --- |
| **You** | Identities, Accounts and providers, Memory and learning, Notifications |
| **Work and tools** | What Ramu can do, Review before pull requests, Models, Connectors (built-in services and MCP servers), Plugins, Skills, Threads, Routines (such as the **Holiday country** working-day routines skip), Browser, Computer, Test devices, Git, Rules and environment (with default access), Usage and limits |
| **Hosts and devices** | Hosts and phones, Chat apps (desktop only), Keep working while away |
| **App** | Appearance, Editor and terminal, Keyboard shortcuts, About |

Search at the top of Settings finds any row by its title or related words and opens its section.

**Settings → Appearance → Open Ramu on** chooses what Ramu shows when it starts: **Ramu’s chat** (the default) or **Where you left off**, the page and thread on screen when it closed (on the phone, the tab or thread). It is kept on that device. A link or notification that opens the app goes where it points instead.

Each group opens on what needs you there, each with the button that fixes it: a provider that is signed out (**You**), a connector that needs sign-in again or Computer use missing its macOS permissions (**Work and tools**), a linked host running an older Ramu (**Hosts and devices**) and a new Ramu ready to install (**App**). The settings come below. On the phone these lines head each group in the Settings list.

### What Ramu can do

**Settings → Work and tools → What Ramu can do**, on the desktop and the phone, lists every grant on the host with its state: **Computer use**, **Browser control**, **Let threads use test devices**, **Let threads start threads**, **Default access**, **Keep working while I'm away**, **Notifications**, the **Morning brief**, each connector and each channel. A grant that is set up has a switch; one that isn't has **Set up**, which opens its setting. **Open** (or **Change**, for **Default access**) opens the setting itself. Turning a grant off takes effect at the thread's next step: with **Browser control** off, every browser tool refuses and tells the agent where you turn it back on.

### Saving changes

On the desktop, changes in Settings wait for **Save changes** at the bottom of Settings; **Cancel** closes Settings without saving them. A grant that is a connector or a channel switches at once, with **Undo** for a few seconds. On the phone every change applies at once, with **Undo** for a few seconds.

### Which host Settings changes

Settings changes the host you are on: the one **Work**'s host filter shows, or this window's own host when it shows **All hosts**. With several hosts, the line under the Settings header names it. To change another host's settings, choose that host in **Work**'s host filter and open Settings again. Pages about one machine, such as **Accounts and providers**, **Computer** and **Keep working while away**, change that host only and are not compared with others.

### Different on another host

On the desktop and the phone, a row whose value differs on another linked host says **Different on** *host*, with **Match**, which gives those hosts this host's value at once, with **Undo** for a few seconds. To change a setting on every host, change it here and press **Match**. A host where this device may only view settings is still named, but **Match** leaves it alone. On the desktop, the host icon beside the title lists each host's value and whether it is the default.

### Defaults and Advanced

On the desktop and the phone, the reset button at the foot of a Settings page asks first, then resets every row on that page. Rows few people change, such as how long archived threads and unused memories are kept, sit under a closed **Advanced** fold. Searching for one opens it.

### Asking an agent to change a setting

Say what you want ("stop suggesting my next message", "delete archived threads after 30 days") and the thread's agent changes it:

- `settings_find` searches the same titles and words as Settings search and returns each row's page, help, current value and allowed values.
- `settings_change` puts the change in a card in the thread: each row's title, old value → new value, its page, and the agent's reason. It applies at once and the card offers **Undo**, in every access mode. Goal limits, the agent's browser and its sign-ins, and abilities always wait for **Apply**, **Open in Settings** or **Dismiss**, in Full access too. Undo is refused, with **Open in Settings**, if you changed that row since. Apply is refused the same way if the row changed after the agent asked.
- Besides the rows Settings shows on their own, an agent can change what happens after a usage limit resets, your favorite models, the models in the picker, and each ability's provider and model. It cannot choose, see or clear an MCP connector tool or media service you picked for an ability, or list a model this host does not have.
- Applying from a paired phone needs that phone's **Change settings** permission on the host.
- On the desktop and the phone, a Settings row an agent changed shows a dot and **Changed by an agent in** *thread name*, which opens the thread, until you change the row yourself.

Agents never change what widens what agents may do or who can reach the host: **Default access**, **Let threads start threads**, **Browser control**, **Ask before using another provider**, provider logins, executables, updates and whether a provider is on, the browser set for each provider, abilities routed to MCP connector tools, and everything without a typed setting (Permissions and saved approvals, Hosts and phones, pairing and device permissions, Identities, Account, environment variables, **Computer use** and **Let threads use test devices**). `settings_find` still lists these, marked for you to change, with the page to open, so the agent points you to the right row. Claude's file tools refuse `settings.json` and the rest of the data folder (apart from the thread's own folders), so the card is the only way an agent changes settings. A refused edit to a skill, a memory note or a connector names the tool that changes it instead.

## Repository settings

An optional `ramu.json` at a project's root (or `.ramu/config.json`) shares team defaults. Ramu reads it without running anything, and ignores credentials, paths and permissions in it.

```json
{
  "actions": [{ "id": "test", "name": "Test", "command": "pnpm test", "keys": "mod+shift+t" }],
  "agent": { "preferredProvider": "codex" },
  "workspace": { "defaultCheckoutMode": "worktree", "branchPrefix": "feat/" },
  "commit": { "commitStyle": "conventional" },
  "abilities": { "image_generation": "off", "web_search": { "provider": "claude-code", "model": "" } },
  "stack": {
    "id": "nextjs",
    "dev": "npm run dev",
    "build": "npm run build",
    "test": "npm run lint",
    "quickCheck": "npx tsc --noEmit"
  },
  "ship": { "finishLine": "review", "maxCiFixes": 3, "maxReviewRounds": 5 },
  "security": { "passEnv": ["NPM_TOKEN"], "networkHosts": ["api.example.com", "*.internal.example.com"] },
  "deliver": {
    "mode": "merge",
    "checks": ["pnpm test"],
    "fullSuite": "auto",
    "generated": [{ "files": ["src/api.generated.ts"], "run": "pnpm gen:api" }],
    "keyed": ["src/locales/*.ts"]
  }
}
```

- **Actions** appear in the project menu and run only when you choose them. **Manage actions** reorders and hides them for this host.
- **Default model** applies to new threads until you pick another. If it isn't available, Ramu asks you to choose.
- **Workspace** and **commit** fields override the host's defaults for this project.
- **Abilities** override **Settings → Models → Abilities** for threads in this project, ability by ability: `"auto"`, `"off"`, or one provider and model (an empty model uses the one its check ran on). An ability turned off here is refused with this file named as the reason ([Abilities](working-with-agents.md#abilities)).
- **Ship** limits [shipping a change](git-hosting.md#shipping-a-change): `finishLine` (`pull-request`, `review`, `merged`, `main`, `preview` or `live`) is the furthest an agent may carry a change here, and `maxCiFixes` and `maxReviewRounds` (0 to 20) cap its rounds. A limit of `merged` or earlier also rules out `main`, which skips the pull request. `"sendReplies": false`, `"autoMerge": false`, `"autoDeploy": false`, `"autoShip": false`, `"push": false` and `"archive": false` keep that step with a person here, whatever a host's project is set to; `true` grants nothing. It can only lower what the host allows. Ramu reads it from the default branch on the Git host, and a `ship` it can't read stops at `pull-request` and keeps every step with a person.
- **Deliver** sets what a thread's [Deliver](git-hosting.md#deliver) does: `mode` `pr` (the default), `merge` or `push`; `checks` are the full suite the repository's lander runs once per batch before main moves (the stack's test and build without it); `fullSuite` says where it runs, `local` (the default), `ci` or `auto` (on CI while the host is busy), which the project's delivery settings can override per host; `generated` names files Ramu rebuilds with `run` after every batch and on a conflict, and `keyed` names files whose conflicts merge by key. Ramu reads it from the default branch, never a thread's copy, since it runs these commands itself.
- **Security** widens what [Ramu's secret guard](../security-model.md#agent-secrets-and-exfiltration) lets agents have in this project: `passEnv` names environment variables that look like credentials but that agents here need (their values stay in your environment, never in the file), and `networkHosts` names hosts (`*.example.com` covers its subdomains) commands may reach without a card. Ramu reads it from the default branch on the Git host, never a thread's copy, so an agent cannot widen it for itself.
- **Stack** says how to run, build and test the project. `id` names one of Ramu's stacks; a framework an agent looked up has a `name` instead. New threads in the project read it, so the agent uses these commands without being told. A project Ramu creates gets it filled in. `"migrate"` (an argument list, such as `["npx", "prisma", "migrate", "deploy"]`) runs against the production database before each production deploy ([Migrations first](deploy.md#migrations-first)). `"healthPath"` (such as `"/api/health"`) is the path the uptime watch checks on the live address ([Live address and uptime](deploy.md#live-address-and-uptime)). `"quickCheck"` is a cheap check, such as a type check, Ramu runs after each goal turn that changed files ([Quick check after each turn](goals.md#quick-check-after-each-turn)); like `test` and `build` for goals, Ramu reads it from the default branch, never a thread's copy.

## About

**Settings → About** names the Ramu version on the selected host, with **What's new** for its release notes. It holds the host's updates (checking, waiting a day, installing automatically), links to the documentation, **Report a problem** (a GitHub issue with the version and system filled in), **Share an idea** and the source code, the local diagnostics below, and the license. The phone's own **About** shows its version and the same links.

## Local diagnostics

See [Diagnostics](diagnostics.md).
