# Plugins

A plugin is a signed bundle that gives agents more to work with: connectors, skills, MCP servers, safe CLI commands, routine templates and deliver targets for [deploy stages](deploy.md#deploy-stages-after-deliver). Plugins are data, not code inside Ramu: Ramu reads the manifest and adds each part where it always lives (Connectors, Skills, MCP servers, Routines), so every agent provider gets them and each part is changed the usual way.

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

Ramu checks signatures before it reads anything. The index's newest commit must be signed by Akalstack's key, which ships inside Ramu. A plugin in another repository must be pinned to a commit (`sha`), and that commit must be signed by the `signingKey` in its entry. An entry without both is listed with the reason it can't be installed.

## The permission screen

Ramu shows the permission screen before it installs a plugin, and again before any update that changes what the plugin may do. It names who vouches for the plugin, the exact source and commit and who signed it, and then, kind by kind:

- **Commands it runs without asking:** the read-only CLI commands, such as `fly status`.
- **Network domains** its servers, CLI, sign-ins and health checks reach.
- **Secrets it stores:** the keys and sign-ins kept in the host's credential store.
- **MCP servers it starts or calls**, with the command or address.
- **Command-line tools**, **Deploy targets**, **Connectors**, **Skills** and **Routine templates**.

The tools a plugin adds still ask before they run, like any connector or server's, until you let them. Claude Code parts that Ramu doesn't run, such as hooks and agents, are named on the screen.

## Updates

Ramu checks the index once a day, and whenever you press refresh in Browse. A newer pinned commit for an installed plugin shows **Version … is ready** in its details. **Review update** shows only what changes (additions marked **+**, removals struck through) and the newest section of the plugin's `CHANGELOG.md`, and nothing changes until you press **Update**.

**Update by itself** is offered only for Ramu official plugins and is off by default. Even when it is on, an update that asks for more (new connectors, servers, domains, commands, CLIs, secrets or deploy targets) still waits for you.

## Where a plugin applies

A plugin's details have an **On** switch and one switch per project under **Use in projects**. A plugin turned off in a project hides its connectors, skills, MCP servers and commands from that project's threads, and nothing is removed. **Uninstall** removes everything the plugin added, including the keys it saved.

## Routine templates

**Routines → Templates** lists Ramu's own templates and those your installed plugins bring. **Add** saves the template as a routine with your default agent in one click, and you edit it like any other routine.

Ramu's own **Daily Jira worklog from my pull request activity** runs at 17:30 on weekdays. It reads the pull requests you authored, reviewed or approved that day through your Git host (the `pull_request_activity` tool), matches each one to its Jira issue from the issue key in the title or branch, and drafts worklogs with estimated time. It logs them in Jira only after you confirm. It needs the Jira connector signed in.

## Making a plugin

```sh
ramu plugin new my-plugin     # from akalstack/ramu-plugin-template, or a minimal skeleton offline
ramu plugin dev ./my-plugin   # link the folder to this host; changes reload as you save
ramu plugin check ./my-plugin # problems, the permissions it would ask for, and whether HEAD is signed
```

A linked folder shows as **Development** and applies everywhere until you uninstall it. To get a plugin listed, open a pull request on the index with its entry; [Build a plugin](https://getramu.dev/plugins/build) walks through it. Ramu reviews entries from other repositories before it lists them as verified.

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
      "routines": [],
      "deliverTargets": []
    }
  }
}
```

The Claude Code fields are `name` (lowercase words joined by dashes), `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords` and `mcpServers`. Ramu's fields under `extensions["dev.getramu"]`:

| Field | What it is |
| --- | --- |
| `category` | One of `deploy`, `issues`, `monitoring`, `design`, `data`, `productivity`, `development`, `other`. |
| `network` | Every domain its servers, CLI, sign-ins and health checks reach. Listed on the permission screen. |
| `signals` | File names or globs (`*.tf`) whose presence in a project's root suggests the plugin there, once. |
| `connectors` | Up to 4 connectors, in the same shape Ramu's built-in connectors use (below). |
| `cli` | The plugin's CLI: `binaries` to look for, an optional `npx` package to run instead, `reads` (argument prefixes that only read and run without asking), and the `connector` whose key signs it in. Agents run it with `platform_cli`, and anything not in `reads` asks first. |
| `routines` | Up to 10 routine templates: `id`, `name`, `description`, `prompt`, `schedule` (`{ "kind": "daily", "time": "09:00" }` or `{ "kind": "weekly", "time": "17:30", "weekdays": [1, 2, 3, 4, 5] }`), `readOnly`, and the `connectors` its runs need. |
| `deliverTargets` | Up to 4 deliver targets (below). |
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

### Deliver targets

A deliver target takes a landed commit to an environment through the plugin's CLI, signed in with the plugin's connector key. Every target follows the same contract: `start(ref, env)` returns a run with its id, the deployed address and the provider's log page while its output streams to the card, then an optional health check, and `rollback(run)` undoes it.

| Field | What it is |
| --- | --- |
| `id`, `label` | What `deliver.after` names (`target`) and what the card says. |
| `envs` | The environments it deploys to, such as `preview` and `production`. |
| `start` | CLI arguments per environment, or `*` for any other. `{ref}` is the landed commit and `{env}` the environment. |
| `url` | A pattern whose first group is the deployed address, read from the start's output (the last match wins). |
| `deployment` | A pattern whose first group names the deployment, for rollback. Without it, the address is used. |
| `logs` | A pattern whose first group is the provider's log page. |
| `health` | `{ "path": "/" }`: fetched on the deployed address. A 2xx or 3xx answer within a minute means it is live. |
| `rollback` | CLI arguments per environment, or `*`. `{deployment}` is the deployment to undo. |

Vercel:

```json
{
  "id": "vercel",
  "label": "Vercel",
  "envs": ["preview", "production"],
  "start": { "preview": ["deploy", "--yes"], "production": ["deploy", "--prod", "--yes"] },
  "url": "(https://[\\w.-]+\\.vercel\\.app)",
  "deployment": "(https://[\\w.-]+\\.vercel\\.app)",
  "logs": "Inspect: (https://vercel\\.com/\\S+)",
  "health": { "path": "/" },
  "rollback": { "*": ["rollback", "{deployment}", "--yes"] }
}
```

with `"cli": { "binaries": ["vercel"], "npx": "vercel", "connector": "vercel" }` and a connector whose key's `env` is `VERCEL_TOKEN`.

Cloudflare (Workers with static assets, deployed locally with Wrangler):

```json
{
  "id": "cloudflare",
  "label": "Cloudflare",
  "envs": ["preview", "production"],
  "start": { "preview": ["versions", "upload"], "production": ["deploy"] },
  "url": "(https://[\\w.-]+\\.(?:workers\\.dev|pages\\.dev)|https://(?:www\\.)?[\\w-]+\\.(?:com|dev))",
  "deployment": "Version ID:\\s*([0-9a-f-]{36})",
  "health": { "path": "/" },
  "rollback": { "production": ["rollback", "--message", "Rolled back from Ramu", "--yes"] }
}
```

with `"cli": { "binaries": ["wrangler"], "npx": "wrangler", "connector": "cloudflare" }` and a connector whose key's `env` is `CLOUDFLARE_API_TOKEN`, with an account ID field (`CLOUDFLARE_ACCOUNT_ID`).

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

`{ "source": "url" | "git", "url": "…", "sha": "…" }` works for other Git hosts. Under `extensions["dev.getramu"]`, `signingKey` is the author's SSH public key line or armoured GPG key, `trust: "community"` lists an entry before it is reviewed, `signals` adds project files that suggest it, and `adds` summarises what it adds (`connectors`, `skills` as a count, `mcpServers`, `cli`, `routines`, `deliverTargets`), so Browse can show it before anything is fetched. Every commit on the index must be signed with Akalstack's key.
