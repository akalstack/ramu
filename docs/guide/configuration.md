# Configuration

## Host settings

The host keeps its settings in `settings.json` in its data folder, beside `ramu.db`. Settings writes it. You can also edit it by hand, and Ramu reloads it. An invalid file is ignored and the last valid settings stay active. Keep it private. It can hold provider paths and account configuration.

```json
{ "language": "en", "accent": "teal", "defaultCheckoutMode": "current" }
```

Settings has five groups, the same on the desktop and the phone (the phone leaves out the editor and shortcuts):

| Group | Sections |
| --- | --- |
| **You** | Ramu account, Providers (each provider's logins and CLI), Identities, Memory and learning, Notifications |
| **Agents** | Models, Usage and limits, Projects & threads, Permissions (default access, rules, environment), Goals and advisor, Review before pull requests |
| **Tools** | What Ramu can do, Browser, Computer, Test devices, Git, Repositories |
| **Hosts and devices** | Hosts and phones, Running in background, Chat apps |
| **App** | Appearance, Editor and terminal, Keyboard shortcuts, About |

On the desktop, connectors, MCP servers and skills have their own place, **Customize** in the sidebar ([Connectors](connectors.md)).

Search at the top of Settings finds any row by its title or related words and opens its section; a connector, MCP server or skill result opens **Customize** instead. A link to a section's old name, such as `ramu://settings/providers`, opens the section it moved to.

**Settings → Appearance → Open Ramu on** chooses what Ramu shows when it starts: **Where you left off** (the default), the page and thread on screen when it closed (on the phone, the tab or thread), or **Work**. It is kept on that device. A link or notification that opens the app goes where it points instead.

Each group opens on what needs you there, each with the button that fixes it: a provider that is signed out (**You**), a connector that needs sign-in again or Computer use missing its macOS permissions (**Tools**), a linked host running an older Ramu (**Hosts and devices**) and a new Ramu ready to install (**App**). The settings come below. On the phone these lines are together under **Needs you** at the top of Settings.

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
- **Every host, with overrides** (subagents, update checks): one value everywhere, and **Override…** beside the title gives one host its own. Each override shows as **Override on** *host*, and its × puts that host back on the shared value.

### Different on another host

A row kept on every host shows the value most hosts hold. Where a host holds another, the row says **Differs on 1 host**, with **Make all match**, which gives every host that value at once, with **Undo** for a few seconds. A host where this device may only view settings is still counted, but **Make all match** leaves it alone. On the desktop, the host icon beside the title lists each host's value and whether it is the default.

### Defaults

On the desktop and the phone, **Reset this page** at the foot of a Settings page asks first, then resets every row on that page. Every setting shows on its page.

### Asking an agent to change a setting

Say what you want ("stop suggesting my next message", "delete archived threads after 30 days") and the thread's agent changes it:

- `settings_find` searches the same titles and words as Settings search and returns each row's page, help, current value and allowed values.
- `settings_change` puts the change in a card in the thread: each row's title, old value → new value, its page, and the agent's reason. It applies at once and the card offers **Undo**, in every access mode. Goal settings and the agent's browser and its sign-ins always wait for **Apply**, **Open in Settings** or **Dismiss**, in Full access too. Undo is refused, with **Open in Settings**, if you changed that row since. Apply is refused the same way if the row changed after the agent asked.
- A [repository's own settings](#repository-settings) can be changed the same way: what threads do with finished work, which always waits for **Apply**, its other names and what it is for. A thread changes those of its repository, a project those of the repositories in its Context, or of another one you name.
- Besides the rows Settings shows on their own, an agent can change what happens after a usage limit resets, your favorite models, and the models in the picker. It cannot list a model this host does not have.
- Applying from a paired phone needs that phone's **Change settings** permission on the host.
- On the desktop and the phone, a Settings row an agent changed shows a dot and **Changed by an agent in** *thread name*, which opens the thread, until you change the row yourself.

Agents never change what widens what agents may do or who can reach the host: **Default access**, **Let threads start threads**, provider logins, executables, updates and whether a provider is on, the browser set for each provider, and everything without a typed setting (Permissions and saved approvals, Hosts and phones, pairing and device permissions, Identities, Account, environment variables, **Let threads use test devices**). `settings_find` still lists these, marked for you to change, with the page to open, so the agent points you to the right row. A setting Ramu no longer has, such as the former **Browser control** switch, is reported to the agent as no longer a setting, and a value still stored or sent by an older app is ignored. Claude's file tools refuse `settings.json` and the rest of the data folder (apart from the thread's own folders), so the card is the only way an agent changes settings. A refused edit to a skill, a memory note or a connector names the tool that changes it instead.

## Repository settings

An optional `ramu.json` at a repository's root (or `.ramu/config.json`) shares team defaults. Ramu reads it without running anything, and ignores credentials, paths and permissions in it. Creating a repository doesn't add the file. An agent may offer it, and adds it only when you ask or say yes; one that exists, it may update when the work calls for it, such as after renaming a test command.

```json
{
  "$schema": "https://getramu.dev/schema/ramu.json",
  "actions": [{ "id": "test", "name": "Test", "command": "pnpm test", "keys": "mod+shift+t" }],
  "heavyCommands": ["scripts/bench.sh", "scripts/engine/*.sh"],
  "agent": { "preferredProvider": "codex" },
  "workspace": { "defaultCheckoutMode": "worktree", "branchPrefix": "feat/" },
  "commit": { "commitStyle": "conventional" },
  "stack": {
    "id": "nextjs",
    "dev": "npm run dev",
    "build": "npm run build",
    "test": "npm run lint",
    "quickCheck": "npx tsc --noEmit"
  }
}
```

`"$schema"` lets your editor complete and check the file against [getramu.dev/schema/ramu.json](https://getramu.dev/schema/ramu.json), generated from the schema Ramu reads it with. Files Ramu writes include it and keep a `$schema` you already set.

- **No version field.** Ramu keeps reading older files: a renamed key keeps working until a later release removes it, and your editor marks it as deprecated with the name to use.
- **Two addresses.** `https://getramu.dev/schema/ramu.json` always follows the latest format; `https://getramu.dev/schema/v1/ramu.json` stays on format v1, the current one. A v2 comes only with a breaking change, and Ramu then migrates older files itself.
- **Unknown keys.** Your editor flags keys the schema doesn't know, so typos show. Ramu ignores them, so a file written for a newer release still loads, and says once in its log which keys it ignored.

- **Actions** appear in the repository menu and run only when you choose them. **Manage actions** reorders and hides them for this host. `heavy: true` makes agents wait for room before running one, as they do for installs and test suites.
- **Commands that wait for room** (`heavyCommands`) names more commands and scripts agents wait for room to run, up to 50. A command counts when it starts the same way, whatever arguments, redirections or wrappers come with it, and `*` stands for any text within a word. Most need no entry: see [Commands that wait for room](background-work.md#commands-that-wait-for-room).
- **Agent** (`preferredProvider`, `preferredModel`) applies to new threads until you pick another. If it isn't available, Ramu asks you to choose.
- **Workspace** (`defaultCheckoutMode`, `branchPrefix`, `branchNaming`, `branchTypes`, `branchInstructions`) and **commit** (`commitStyle`, `commitInstructions`) fields override the host's defaults for this repository. `defaultCheckoutMode` is `current` (new threads work in the repository's own checkout) or `worktree` (each gets its own branch and files); without it, the host's setting applies, which is `current` unless you changed it. `branchNaming` is `fixed` (`branchPrefix` before the title), `semantic` (one of `branchTypes`, such as `["feat/", "fix/"]`, by the type of work) or `custom` (`branchInstructions`).
- **Stack** says how to run, build and test the repository. `id` names one of Ramu's stacks; any other framework has a `name` instead. New threads in the repository read it, so the agent uses these commands without being told. `"quickCheck"` is a cheap check, such as a type check, that Ramu runs after each goal turn that changed files; `"test"` and `"build"` check goals the same way. All three are read only from the default branch. `"database": true` says the repository stores data in Postgres.

## About

**Settings → About** names the Ramu version on the selected host, with **What's new** for its release notes. It holds the host's updates (checking, waiting a day, installing automatically), links to the documentation, **Open an issue** (on GitHub, with the version and system filled in; **Report a problem** on the phone), **Share an idea** and the source code, the local diagnostics below, and the license. The phone's own **About** shows its version and the same links.

## Local diagnostics

See [Diagnostics](diagnostics.md).
