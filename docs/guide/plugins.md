# Plugins

A plugin is a signed bundle that gives agents more to work with: connectors, skills, MCP servers, safe CLI commands, routine templates. Plugins are data, not code inside Ramu: Ramu reads the manifest and adds each part where it always lives (Connectors, Skills, MCP servers, Routines), so every agent provider gets them and each part is changed the usual way.

Ramu installs plugins only from Ramu's plugin index, [akalstack/ramu-plugins](https://github.com/akalstack/ramu-plugins), which uses Claude Code's marketplace format. A plugin written for Claude Code installs in Ramu as it is, and Ramu's own fields sit under `extensions["dev.getramu"]`, where Claude Code ignores them.

## Customize → Browse

**Browse** is the first section of **Customize**. It is one catalogue of plugins, connectors, MCP servers and skills, with:

- One search across all of them, the kinds as chips with their counts, and a category menu (Deploy and hosting, Issues and projects, Monitoring, Design, Data, Productivity, Development, Other).
- **Installed** on everything already here. Opening an installed connector, server or skill goes to its own section. Opening a plugin shows its details.
- **Suggested for your projects**: plugins that files in your projects point to, such as `fly.toml` for Fly, `project.godot` for Godot, `wrangler.toml` for Cloudflare, `vercel.json` for Vercel or `sentry.properties` for Sentry. Each one is offered once per project. **Review** opens its permission screen, and **✕** dismisses it for good. A thread in that project shows the same offer once as a suggestion card.
- **Installed plugins**, each with its trust level and an **Update** mark when a newer version is waiting.

The refresh button reads the index again and checks for updates.

[getramu.dev/plugins](https://getramu.dev/plugins) lists the same index with each plugin's permissions. Its **Open in Ramu** button is a `ramu://plugin/<name>` link, which opens Browse on that plugin on the desktop: its details when it is installed, else its permission screen. The link never installs anything by itself.

Agents can search and install plugins too. `plugin_search` searches the index. `plugin_install`, used only when you asked for the tool, shows the same permissions in an approval card in the thread, asks a second time for a community plugin, and installs only once you approve. Keys are always added by you on the plugin's connector, never through the agent. `tool_suggest` can suggest a plugin that would help a thread.

## Trust levels

Every plugin and every connector a plugin adds shows its trust level, in Browse, on the permission screen, in Connectors and on routine templates:

| Level | What it means |
| --- | --- |
| **Ramu official** | A folder in the index's `plugins/`, made by Akalstack and signed with its key. |
| **Verified** | Another repository, pinned to a commit signed by the author's key named in the index entry, and reviewed before it was listed. |
| **Community** | Listed but not reviewed. Installing asks a second time: **Install a community plugin?** |
| **Development** | A folder on this host, linked with `ramu plugin dev`. |

A plugin Claude Code installed shows where it comes from instead, in Browse's **Claude Code** group, its details and the permission screen:

| Label | What it means |
| --- | --- |
| **Claude official** | Its marketplace is Anthropic's official one, the GitHub repository `anthropics/claude-plugins-official`. The author named may be another company, and Ramu has not checked the plugin itself. |
| **From \<marketplace\>** | Any other marketplace, such as your company's own. Nothing vouches for it. |

The host decides this from the address Claude Code added the marketplace from, never from the marketplace's name or what the plugin says, so another marketplace named `claude-plugins-official` shows **From claude-plugins-official**. The label gives a plugin no extra rights: Ramu checked no signature, and it never updates by itself.

What is not known is left out. A plugin that states no version shows the commit it was installed from (**Commit c9308d8**), or nothing when that is not known either.

Ramu checks signatures before it reads anything. The index's newest commit must be signed by Akalstack's key, which ships inside Ramu. A plugin in another repository must be pinned to a commit (`sha`), and that commit must be signed by the `signingKey` in its entry. An entry without both is listed with the reason it can't be installed.

## Installing and permissions

Ramu uses one screen for installing both Ramu plugins and Claude Code plugins, on one page rather than a wizard. The screen opens at once with what the index says about the plugin, and its permissions fill in as the host fetches the plugin and checks its signature. **Install** stays off until the permissions of that exact commit are shown. If the read fails, the screen says why and offers **Try again**. On the desktop, resting the pointer or focus on a plugin reads its permissions ahead; on the phone, touching it does.

- **What it is:** icon, name, trust level, version, author and a one-line description. The source, commit and signature sit in a folded **Source** line.
- **Who gets it:** providers (each with its icon and logins underneath) and projects. Everything is chosen by default, summed up as **All providers, all logins, all projects**. **Select all** and **Clear** work for providers, logins and projects, with a mixed state when only some are chosen. **All** includes logins and projects added later, and says so. Projects have a search field, project icons, chosen ones first and a count, staying fast with hundreds.
- **What it adds and may do:** a compact list with counts that open to details. Commands that run without asking, scripts its skills bring and secrets it stores are never folded away.
- **Install button:** names what will happen, such as **Install for all providers** or **Install for 3 providers**, and is disabled with a reason when nobody or no project is chosen. Focus starts on **Install** rather than **Cancel**, except for community plugins where focus starts on **Cancel**.

The tools a plugin adds still ask before they run, like any connector or server's, until you let them. Adding a login or project later never carries tool approvals over.

## Claude Code plugins across providers

Browse's **Claude Code** group lists the plugins Claude Code has across every signed-in Claude login on the host (each with its own `CLAUDE_CONFIG_DIR`), and what their marketplaces offer. If one of those marketplaces is Ramu's own index, its plugins show only once in Browse, as Ramu's entry.

Installing or editing a Claude Code plugin uses the same screen as a Ramu plugin. For chosen Claude logins, Ramu runs `claude plugin install` with each login's `CLAUDE_CONFIG_DIR`; for other providers, Ramu adds the parts that work there. Each provider row says briefly what it gets (such as `Skills 5, MCP 1` or `Hooks work only in Claude`). Exact `claude` commands sit in a folded **Commands to run** line and run only after **Install**. Partial failures show which login worked, which failed and why, with **Try again** for just the failed logins.

A plugin from a marketplace nobody known vouches for asks a second time. A **Claude official** one asks once, but only when the screen shows every script and command it brings: scripts outside its skills, files too long to show, servers that run the plugin's own files and servers with preset variables bring the second question back. Nothing runs before you confirm, and Ramu reads the plugin where Claude Code keeps it, so there is no second copy.

| Claude Code part | Other providers get |
| --- | --- |
| `skills/<name>/SKILL.md` | The skill, with its files |
| `commands/<name>.md` | A skill of the same name (`$ARGUMENTS` becomes "what the person asked") |
| `agents/<name>.md` | A helper skill; read-only when its `tools` list nothing that writes (`Bash`, `Write`, `Edit`) |
| `.mcp.json` and `mcpServers` | MCP connections, with `${CLAUDE_PLUGIN_ROOT}` filled in |
| Hooks, language servers, output styles | Nothing; only Claude Code runs them |

Claude Code keeps using its own copy on the Claude logins where it is installed, so Ramu never loads a plugin twice in a Claude session. A skill whose name you already use is skipped, and so is an MCP server that needs values only Claude Code fills in (`${CLAUDE_PLUGIN_DATA}`, `${user_config.*}`). Variables such as `${GITHUB_TOKEN}` are not copied: no secret leaves Claude Code's configuration, so give the server its key in Customize → MCP. The manifest's Ramu fields (`extensions["dev.getramu"]`) are ignored here, so a plugin from a Claude Code marketplace cannot add connectors or command-line tools.

The **On** switch in a plugin's details turns it off or on across Claude Code logins and every other provider it was added to. When Claude Code updates the plugin, **Review update** shows what changes. **Stop using on other providers** removes the skills and servers from the other providers and leaves Claude Code's plugin alone. A plugin added this way is managed from this group, not from the Ramu list.

**Remove** in a plugin's details or in its row's menu uninstalls it from Claude Code for that login and takes its skills and servers out of the other providers. The confirmation names each part and shows the exact command, `claude plugin uninstall <plugin>@<marketplace>`. A project that installed the plugin for itself keeps it, because that choice is in the project's own `.claude` settings; the confirmation gives the command to run in that folder. A plugin your organisation's settings add stays in Claude Code too, and only its parts on the other providers can be removed.

## Updates

Ramu checks the index once a day, and whenever you press refresh in Browse. A newer pinned commit for an installed plugin shows **Version … is ready** in its details. **Review update** shows only what changes (additions marked **+**, removals struck through) and the newest section of the plugin's `CHANGELOG.md`, and nothing changes until you press **Update**.

**Update by itself** is offered only for Ramu official plugins and is off by default. Even when it is on, an update that asks for more (new connectors, servers, domains, commands, CLIs or secrets) still waits for you.

## Where a plugin applies and removing it

Installed rows sum up who has each plugin (such as **All providers, all logins, all projects**). Opening a plugin's details shows the same **Who gets it** control used at install time (also for plugins installed before). Removing a provider, login or project takes the plugin's parts away there and nothing else. The host enforces the choice for skills, MCP servers, connectors, commands and CLIs across threads, started threads, routines and helpers. If removing a login leaves a plugin with nobody to use it, it turns itself off instead of silently widening to every login.

Existing plugins keep the exact providers and per-project switches they had before. Older hosts that do not support the new choice hide the picker and keep working with the per-project switches.

**Remove** takes the plugin away everywhere it was installed: for a Ramu plugin, its connectors, skills, MCP servers, routine templates and saved keys; for a Claude Code plugin, every Claude login that has it and its copy for other providers, with per-login failure details and **Try again** for any login that failed.

A plugin's details have an **On** switch and one switch per project under **Use in projects**. A plugin turned off in a project hides its connectors, skills, MCP servers and commands from that project's threads, and nothing is removed.

## Removing a plugin

**Remove** is in every installed plugin's details and in its row's menu: **⋯** or a right-click on the desktop, a long press on the phone. The confirmation names the connectors, skills, MCP servers and routine templates that go, and says when saved keys and sign-ins are deleted with them. A skill, server or connector you already had under the same name stays yours. A command-line tool the plugin uses stays on the host.

If a part cannot be removed, for example because the host's credential store is locked, the dialog says so, and **Try again** removes the rest. Running threads lose the plugin at their next turn. The plugin's row in Browse offers **Install** again at once.

When a plugin has been installed for some logins or projects only, **Remove** here takes it away from all of them; to remove it from only some, edit who gets it in its details.

## Routine templates

**Routines → Templates** opens a new routine on its template list: Ramu's own and those your installed plugins bring. **Use** fills the form, and nothing is saved until you press **Create routine**.

Ramu's own **Daily Jira worklog from my pull request activity** runs at 17:30 on weekdays. It reads the pull requests you authored, reviewed or approved that day through your Git host (the `pull_request_activity` tool), matches each one to its Jira issue from the issue key in the title or branch, and drafts worklogs with estimated time. It logs them in Jira only after you confirm. It needs the Jira connector signed in.

## Making a plugin

```sh
ramu plugin new my-plugin     # from akalstack/ramu-plugin-template, or a minimal skeleton offline
ramu plugin dev ./my-plugin   # link the folder to this host; changes reload as you save
ramu plugin check ./my-plugin # problems, the permissions it would ask for, and whether HEAD is signed
```

A linked folder shows as **Development** and applies everywhere until you remove it. To get a plugin listed, open a pull request on the index with its entry; [Build a plugin](https://getramu.dev/plugins/build) walks through it. Ramu reviews entries from other repositories before it lists them as verified.

### The plugin folder

```
my-plugin/
  .claude-plugin/plugin.json   the manifest (plugin.json at the root works too)
  skills/<name>/SKILL.md       skills, with any files beside them
  commands/<name>.md           Claude Code commands, installed as skills
  .mcp.json                    MCP servers (or "mcpServers" in the manifest)
  CHANGELOG.md                 the newest section is shown with each update
```

`${CLAUDE_PLUGIN_ROOT}` in an MCP server's command, arguments or environment is the installed plugin's folder.

### The manifest

```json
{
  "name": "fly-cli",
  "version": "1.0.0",
  "description": "Deploy and inspect apps on Fly.io",
  "author": { "name": "Akalstack" },
  "license": "MIT",
  "keywords": ["fly", "deploy"],
  "extensions": {
    "dev.getramu": {
      "category": "deploy",
      "network": ["api.fly.io"],
      "signals": ["fly.toml"],
      "connectors": [],
      "cli": {
        "binaries": ["fly", "flyctl"],
        "reads": [["status"], ["logs"], ["apps", "list"]],
        "connector": "fly"
      },
      "routines": []
    }
  }
}
```

The Claude Code fields are `name` (lowercase words joined by dashes), `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords` and `mcpServers`. Ramu's fields under `extensions["dev.getramu"]`:

| Field | What it is |
| --- | --- |
| `category` | One of `deploy`, `issues`, `monitoring`, `design`, `data`, `productivity`, `development`, `other`. |
| `network` | Every domain its servers, CLI and sign-ins reach. Listed on the permission screen. |
| `signals` | File names or globs (`*.tf`) whose presence in a project's root suggests the plugin there, once. |
| `connectors` | Up to 4 connectors, in the same shape Ramu's built-in connectors use (below). |
| `cli` | The plugin's CLI: `binaries` to look for, an optional `npx` package to run instead, `reads` (argument prefixes that only read and run without asking), and the `connector` whose key signs it in. Agents run it with `platform_cli`, and anything not in `reads` asks first. |
| `routines` | Up to 10 routine templates: `id`, `name`, `description`, `prompt`, `schedule` (`{ "kind": "daily", "time": "09:00" }` or `{ "kind": "weekly", "time": "17:30", "weekdays": [1, 2, 3, 4, 5] }`), `readOnly`, and the `connectors` its runs need. |
| `officialSkills` | Up to 12 skills the vendor publishes, used as they are: `{ "repo": "owner/name", "commit": "<40-character commit>", "path": "skills/<folder>" }`. Ramu fetches them from GitHub at that commit when the plugin is installed or updated, beside the plugin's own `skills/`. |
| `requires` | `{ "ramu": ">=1.1.0" }`, the Ramu version it needs. |

### Connectors in a plugin

```json
{
  "name": "fly",
  "label": "Fly.io",
  "description": "Apps, machines and deploys on Fly.io",
  "keywords": ["flyio"],
  "key": {
    "id": "token",
    "label": "Fly API token",
    "env": "FLY_API_TOKEN",
    "kind": "token",
    "page": "https://fly.io/user/personal_access_tokens",
    "account": { "url": "https://api.fly.io/v1/user", "field": "email" }
  },
  "servers": {},
  "skills": ["fly-deploy"]
}
```

A connector's `key` is the sign-in. A `token` key is saved in the host's credential store and checked against `account.url` (sent as `Authorization: Bearer`) when you save it. A `sign-in` key uses OAuth through `signIn` (`authorizeUrl`, `tokenUrl`, `scopes`, `clientPage`, `account`). `servers` are hosted MCP servers that the key signs in to, and `skills` names folders in `skills/` that belong to this connector. The key reaches only the plugin's own servers and CLI, never other threads' environments, and never comes from `ramu.json`.

## The index format

The index is a Claude Code marketplace: `.claude-plugin/marketplace.json` with a `plugins` list. An official plugin is a folder inside the index:

```json
{ "name": "vercel", "source": "./plugins/vercel", "description": "Deploy to Vercel", "category": "deploy" }
```

A plugin in another repository is pinned to a signed commit, with its author's key:

```json
{
  "name": "godot",
  "source": { "source": "github", "repo": "someone/ramu-godot", "sha": "0123456789abcdef0123456789abcdef01234567" },
  "description": "Run and test Godot projects",
  "category": "development",
  "extensions": {
    "dev.getramu": {
      "signingKey": "ssh-ed25519 AAAA… someone",
      "signals": ["project.godot"],
      "adds": { "skills": 2, "cli": "godot" }
    }
  }
}
```

`{ "source": "url" | "git", "url": "…", "sha": "…" }` works for other Git hosts. Under `extensions["dev.getramu"]`, `signingKey` is the author's SSH public key line or armoured GPG key, `trust: "community"` lists an entry before it is reviewed, `signals` adds project files that suggest it, and `adds` summarises what it adds (`connectors`, `skills` as a count, `mcpServers`, `cli`, `routines`), so Browse can show it before anything is fetched. Every commit on the index must be signed with Akalstack's key.
