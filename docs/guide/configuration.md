# Configuration

## Host settings

The host keeps its settings in `settings.json` in its data folder, beside `ramu.db`. Settings writes it. You can also edit it by hand, and Ramu reloads it. An invalid file is ignored and the last valid settings stay active. Keep it private. It can hold provider paths and account configuration.

```json
{ "language": "en", "accent": "teal", "defaultCheckoutMode": "worktree" }
```

Settings has five groups, the same on the desktop and the phone (the phone leaves out linking chat apps, the editor and shortcuts):

| Group | Sections |
| --- | --- |
| **You** | Accounts (your Ramu account and each provider's logins), Identities, Memory and learning, Notifications |
| **Agents** | Models, Usage and limits, Threads, Permissions (rules, environment, default access and what agents do by themselves), Goals and advisor, Review before pull requests, Routines (such as the **Holiday country** working-day routines skip) |
| **Tools** | What Ramu can do, Browser, Computer, Test devices, Git |
| **Work and tools** | What Ramu can do, Review before pull requests, Models, Threads, Routines (such as the **Holiday country** working-day routines skip), Browser, Computer, Test devices, Git, Rules and environment (with default access), Usage and limits |
| **Hosts and devices** | Hosts and phones, Running in background, Chats (linking chat apps on the desktop only) |
| **App** | Appearance, Editor and terminal, Keyboard shortcuts, About |

On the desktop, connectors, MCP servers and skills have their own place, **Customize** at the foot of the sidebar ([Connectors](connectors.md)).

Search at the top of Settings finds any row by its title or related words and opens its section; a connector, MCP server or skill result opens **Customize** instead. A link to a section's old name, such as `ramu://settings/providers`, opens the section it moved to.

**Settings → Appearance → Open Ramu on** chooses what Ramu shows when it starts: **Where you left off** (the default), the page and thread on screen when it closed (on the phone, the tab or thread), or **Work**. It is kept on that device. A link or notification that opens the app goes where it points instead.

Each group opens on what needs you there, each with the button that fixes it: a provider that is signed out (**You**), a connector that needs sign-in again or Computer use missing its macOS permissions (**Tools**), a linked host running an older Ramu (**Hosts and devices**) and a new Ramu ready to install (**App**). The settings come below. On the phone these lines head each group in the Settings list.

### What Ramu can do

**Settings → Tools → What Ramu can do**, on the desktop and the phone, starts with what new threads start with, **Default access** and **Default model**, each with **Change**. Below, it lists every grant on the host with its state: **Let threads use test devices**, **Let threads start threads**, **Keep working while I'm away**, **Notifications**, each connector and each channel, and **Computer use** while it still needs macOS permissions. A grant that is set up has a switch; one that isn't has **Set up**, which opens its setting. **Open** opens the setting itself. The browser, the computer and terminals have no switch here: the thread's access mode decides how agents use them ([Browser, computer use and test devices](browser-and-computer.md)).

### Saving changes

On the desktop and the phone, a change applies at once, with **Undo** for a few seconds. On the desktop a text or number field saves when you leave it or press Enter, and shorter **Delete archived threads after** asks first, since it deletes threads sooner. A row you have changed from its default has a reset button beside its title, and a menu marks its default option with **(default)**. A row marked **New threads** applies to threads started after the change; running threads keep what they started with.

### Which host Settings changes

Each setting lives in one of four places, and on the desktop a save puts it there:

- **Every host** (models, autonomy, notifications, review rules and most others): one save writes it to every connected host. The line under the Settings header says **Saved on 3 hosts**, or **Saved on 2 of 3 · Ahmads-mini offline, will apply when it's back** with **Retry**. A host that is offline gets the change when it connects again.
  With more than one paired host, **Every host** under the page's title (on the desktop, in the line under the header) is a menu that also lists each host. Pick one to change that host alone: the page shows its own values, without **Differs** or overrides, says **Changes apply only to** *host*, and a change goes to that host only. An offline host shows the values this device last read from it, under **Last known values, from** *time*; a change you make there waits on this device, each changed row says **Will apply when** *host* **connects** with **Discard**, and the change is applied when the host connects. If the setting was changed on that host meanwhile, your change still applies and a one-line notice says so. A host never read on this device shows its settings once it connects. Settings with overrides become that host's own value. Device settings on the page stay on this device. The choice lasts for each page until you pick **Every host** again or close the app (on the desktop, the window).
- **One host** (paths, Computer use, test devices, the agent browser, environment, **Running in background**): the line under the header names the host, and with several hosts connected it is a menu to pick another. It starts on the host **Work**'s host filter shows, or this window's own host when it shows **All hosts**.
- **This device** (appearance, language, editor and terminal layout): stays on this desktop and never goes to another host.
- **Every host, with overrides** (how many agents and heavy commands run at once, update checks): one value everywhere, and **Override…** beside the title gives one host its own. Each override shows as **Override on** *host*, and its × puts that host back on the shared value.

### Different on another host

A row kept on every host shows the value most hosts hold. Where a host holds another, the row says **Differs on 1 host**, with **Make all match**, which gives every host that value at once, with **Undo** for a few seconds. A host where this device may only view settings is still counted, but **Make all match** leaves it alone. On the desktop, the host icon beside the title lists each host's value and whether it is the default. On the phone, the row says **Different on** *host*, with **Match**.

### Defaults and Advanced

On the desktop and the phone, **Reset this page** at the foot of a Settings page asks first, then resets every row on that page. Rows few people change sit under a closed **Advanced** fold, on Models, Threads, Goals and advisor, Git, Notifications and Running in background among others. Searching for one opens it.

### Asking an agent to change a setting

Say what you want ("stop suggesting my next message", "delete archived threads after 30 days") and the thread's agent changes it:

- `settings_find` searches the same titles and words as Settings search and returns each row's page, help, current value and allowed values.
- `settings_change` puts the change in a card in the thread: each row's title, old value → new value, its page, and the agent's reason. It applies at once and the card offers **Undo**, in every access mode. Goal limits and the agent's browser and its sign-ins always wait for **Apply**, **Open in Settings** or **Dismiss**, in Full access too. Undo is refused, with **Open in Settings**, if you changed that row since. Apply is refused the same way if the row changed after the agent asked.
- Besides the rows Settings shows on their own, an agent can change what happens after a usage limit resets, your favorite models, and the models in the picker. It cannot list a model this host does not have.
- Applying from a paired phone needs that phone's **Change settings** permission on the host.
- On the desktop and the phone, a Settings row an agent changed shows a dot and **Changed by an agent in** *thread name*, which opens the thread, until you change the row yourself.

Agents never change what widens what agents may do or who can reach the host: **Default access**, **Let threads start threads**, provider logins, executables, updates and whether a provider is on, the browser set for each provider, and everything without a typed setting (Permissions and saved approvals, Hosts and phones, pairing and device permissions, Identities, Account, environment variables, **Let threads use test devices**). `settings_find` still lists these, marked for you to change, with the page to open, so the agent points you to the right row. A setting Ramu no longer has, such as the former **Browser control** switch, is reported to the agent as no longer a setting, and a value still stored or sent by an older app is ignored. Claude's file tools refuse `settings.json` and the rest of the data folder (apart from the thread's own folders), so the card is the only way an agent changes settings. A refused edit to a skill, a memory note or a connector names the tool that changes it instead.

## Repository settings

An optional `ramu.json` at a project's root (or `.ramu/config.json`) shares team defaults. Ramu reads it without running anything, and ignores credentials, paths and permissions in it.

```json
{
  "$schema": "https://getramu.dev/schema/ramu.json",
  "actions": [{ "id": "test", "name": "Test", "command": "pnpm test", "keys": "mod+shift+t" }],
  "agent": { "preferredProvider": "codex" },
  "workspace": { "defaultCheckoutMode": "worktree", "branchPrefix": "feat/" },
  "commit": { "commitStyle": "conventional" },
  "stack": {
    "id": "nextjs",
    "dev": "npm run dev",
    "build": "npm run build",
    "test": "npm run lint",
    "quickCheck": "npx tsc --noEmit"
  },
  "ship": { "finishLine": "review", "maxCiFixes": 3, "maxReviewRounds": 5 },
  "deliver": {
    "mode": "merge",
    "checks": ["pnpm test"],
    "fullSuite": "auto",
    "generated": [{ "files": ["src/api.generated.ts"], "run": "pnpm gen:api" }],
    "keyed": ["src/locales/*.ts"]
  }
}
```

`"$schema"` lets your editor complete and check the file against [getramu.dev/schema/ramu.json](https://getramu.dev/schema/ramu.json), generated from the schema Ramu reads it with. Files Ramu writes, such as **Set up checks** and a new project's scaffolding, include it, and keep a `$schema` you already set.

- **No version field.** Ramu keeps reading older files: a renamed key keeps working until a later release removes it, and your editor marks it as deprecated with the name to use.
- **Two addresses.** `https://getramu.dev/schema/ramu.json` always follows the latest format; `https://getramu.dev/schema/v1/ramu.json` stays on format v1, the current one. A v2 comes only with a breaking change, and Ramu then migrates older files itself.
- **Unknown keys.** Your editor flags keys the schema doesn't know, so typos show. Ramu ignores them, so a file written for a newer release still loads, and says once in its log which keys it ignored. Deploy stages in `deliver.after` are the exception: an unknown key there makes the file invalid, so a misspelt `approve` never deploys without the approval you meant.

- **Actions** appear in the project menu and run only when you choose them. **Manage actions** reorders and hides them for this host.
- **Default model** applies to new threads until you pick another. If it isn't available, Ramu asks you to choose.
- **Workspace** and **commit** fields override the host's defaults for this project.
- **Ship** limits [shipping a change](git-hosting.md#shipping-a-change): `finishLine` (`pull-request`, `review`, `merged`, `main`, `preview` or `live`) is the furthest an agent may carry a change here, and `maxCiFixes` and `maxReviewRounds` (0 to 20) cap its rounds. A limit of `merged` or earlier also rules out `main`, which skips the pull request. `"sendReplies": false`, `"autoMerge": false`, `"autoDeploy": false`, `"autoShip": false`, `"push": false` and `"archive": false` keep that step with a person here, whatever a host's project is set to; `true` grants nothing. It can only lower what the host allows. Ramu reads it from the default branch on the Git host, and a `ship` it can't read stops at `pull-request` and keeps every step with a person.
- **Deliver** sets what a thread's [Deliver](git-hosting.md#deliver) does: `mode` `pr` (the default), `merge` or `push`, which applies until someone picks a finish line in **Delivery…** and then limits it: a host's choice can be more careful than `mode`, never less ([Where each delivery setting comes from](git-hosting.md#where-each-delivery-setting-comes-from)); `checks` are the full suite the repository's lander runs once per batch before main moves (the stack's test and build without it), each a command or `{ "run": "pnpm test:e2e", "label": "End-to-end tests" }` to name it on the delivery card; `fullSuite` says where it runs, `local` (the default), `ci` or `auto` (on CI while the host is busy), which the project's delivery settings can override per host; `generated` names files Ramu rebuilds with `run` after every batch and on a conflict, `keyed` names files whose conflicts merge by key, and `autoFix: true` hands a failed delivery (a conflict, a failing check or a landing that could not finish) to the thread's agent once by itself instead of waiting for **Fix with agent**. Ramu reads it from the default branch, never a thread's copy, since it runs these commands itself.
- **Stack** says how to run, build and test the project. `id` names one of Ramu's stacks; a framework an agent looked up has a `name` instead. New threads in the project read it, so the agent uses these commands without being told. The agent fills this in when it scaffolds a new project. `"migrate"` (an argument list, such as `["npx", "prisma", "migrate", "deploy"]`) runs against the production database before each production deploy ([Migrations first](deploy.md#migrations-first)). `"healthPath"` (such as `"/api/health"`) is the path the uptime watch checks on the live address ([Live address and uptime](deploy.md#live-address-and-uptime)). `"quickCheck"` is a cheap check, such as a type check, Ramu runs after each goal turn that changed files ([Quick check after each turn](goals.md#quick-check-after-each-turn)); like `test` and `build` for goals, Ramu reads it from the default branch, never a thread's copy.

## About

**Settings → About** names the Ramu version on the selected host, with **What's new** for its release notes. It holds the host's updates (checking, waiting a day, installing automatically), links to the documentation, **Report a problem** (a GitHub issue with the version and system filled in), **Share an idea** and the source code, the local diagnostics below, and the license. The phone's own **About** shows its version and the same links.

## Local diagnostics

See [Diagnostics](diagnostics.md).
