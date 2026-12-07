# Plugins

A plugin is a package from a plugin index, such as Ramu's own index ([akalstack/ramu-plugins](https://github.com/akalstack/ramu-plugins)). One install adds what it bundles: skills, MCP servers (which become [connectors](connectors.md)), slash commands, agent definitions, a rule, the credential it needs, the CLI an agent may run with it and which of its commands are safe, the abilities its tools provide, and tables a Page can read. Every part is shared with every provider. Plugins use the folder layout Claude Code and Codex already use, so one repository works in all three.

Plugins are where you browse, install, update and remove packages, in **Settings → Connectors and skills → Plugins** on the desktop (⌘8) and **Settings → Work and tools → Plugins** on the phone. What you sign in to (Jira, Linear, Google, Microsoft and MCP servers) is in [Connectors](connectors.md), next to it. A connector that came from a plugin says so.

## Installing

**Plugins** lists plugins that need a key first, then what's installed, then **Recommended** (Ramu's own, signed), **Claude plugins** (Claude's plugin directory, filtered by category, a page at a time until **Show all**) and **More plugins** from other indexes. A plugin in two indexes shows once, from Ramu's index first, and its review offers the other listing with **Review that one**. Search filters all of them, and the chips above the list narrow it to what each plugin is for, with a count on each: **All**, **Themes**, **Tools** (skills, slash commands, agents, MCP servers or a CLI), **Sign-in** (a key or an account it signs in with), **Data sources** and **Translations**. Ramu reads what a plugin is for from what its folder holds, never from what it says about itself. A plugin kept in another repository than its index counts by what its index entry says it adds until you review it, and one whose entry says nothing shows under **All** only. A row opens an installed plugin's card, or a short card about one you don't have; only its **Install** (or **Sign in** for a service built into Ramu) fetches the install review, so looking adds nothing. **Add → From a GitHub address or folder** takes a Git address (GitHub, GitLab, or anywhere `git` can clone) or a folder on the host. [getramu.dev/plugins](https://getramu.dev/plugins) lists the same plugins, and **Open in Ramu** there opens the install review in the app.

Every card and plugin page says how far to trust it. **By Ramu** marks Ramu's own plugins, from its index checked against Akalstack's signing key. **By Anthropic** marks Anthropic's own plugins in Claude's directory, and **In Claude's directory** a third-party plugin Anthropic accepted there; Anthropic does not vouch for that plugin's code, so review what it runs. Every other plugin says **Community · not reviewed**. **Runs code** marks a plugin with an MCP server, a CLI or scripts its skills call. On the phone the same words follow each plugin's name.

Nothing is saved until you've seen the review. A plugin with only themes and translations runs nothing and gives agents nothing, so its review is lighter: it says so, and has no agents or projects to choose and no safety check. Any other plugin gets the full review, which lists:

- The skills, with their files, including the scripts their instructions call. Ramu never runs them itself.
- Each MCP server with the exact command and arguments it runs, or its address.
- A rule from the plugin's `AGENTS.md`.
- The credentials it asks for, its CLI and the commands that run without asking, the abilities it maps and the data sources it provides.
- Its source pinned to a commit, its license, and **Signed by ‹author›** or **Unsigned**.
- Parts Claude Code or Codex use that Ramu doesn't (hooks, language servers, output styles, monitors and app connectors), as **Not used in Ramu**. They never run. A plugin with nothing else can't be installed, and the review says why.
- Slash commands (`commands/*.md`) as skills of the same name, which every agent reads. `$ARGUMENTS` stands for what the person asks with them.
- An MCP server you already added by hand at the same address. The plugin takes it over instead of adding a copy, and turns its tools on again after installing.
- **Agents** and **Projects:** every agent and all projects by default. Untick an agent to keep its skills, MCP servers and rule from it, or choose one project so a client's plugin reaches only that project. The plugin's card changes both later, keeping keys and tool choices. To limit a plugin to an [identity](identities.md), use the identity chip on its card.
- **Safety check:** **Check with AI** has the host's maintenance model read what the plugin hands agents (skills and scripts, MCP server commands, agent and rule instructions, the commands it lets run without asking) and answer **Looks safe**, **Look before you use it** or **Not safe as it is**, with each finding and its file. The model reads in an empty folder with every tool refused and treats the plugin's text as data. It can still miss things, so read the review too. Skills and MCP servers offer the same check, before installing and in their details.

The review shows one kind per row, with the first few of a long list and the rest on demand. After **Install**, a plugin that needs a key opens on it, and each credential asks for its value there. A variable a plugin's MCP server reads from the environment (`${GITHUB_TOKEN}` in a Claude Code plugin's `.mcp.json`) that no declared credential fills is asked for the same way, named after the variable. A plugin that needs no key opens its first MCP server's tools next, so you choose which ones ask before they run. A token is checked with the service before it's kept, and the card shows whose it is. A sign-in opens the service's page in your browser and returns to Ramu. Skipping a key leaves the plugin installed, and its card says what's missing. Credentials are pasted and signed in only on the computer running the host.

An installed plugin's card lists **What it added**: each MCP server, a connector you choose tools for in **Settings → Connectors and skills → MCP servers**, and each skill, which opens in **Settings → Connectors and skills → Skills**. Its MCP servers are listed there with **From the ‹plugin› plugin** and turned on the same way. **Choose tools** on the plugin's card opens each one. The plugin owns what they run, so they show **Open plugin** instead of **Remove** and **Edit**. A local command is saved with its lasting path, so a version manager's per-shell folder (fnm's) going away after a restart doesn't break it. An ability a plugin maps (an image generator, a search tool) is offered in **Settings → Models → Abilities**, and Auto tries it for an ability you haven't chosen once its live check passes.

### Updates and removal

Ramu checks each plugin's source once a day (and on **Check for updates**). The card shows **Update** with what changed. Updating opens the review again, and a change to an MCP server's command, a credential, the commands that run without asking, or a script asks for approval again. Nothing updates by itself.

**Remove** takes out the plugin's skills, MCP servers, rule and saved credentials together. The switch on its card turns it off: the plugin and its credentials stay, but its MCP servers, skills, CLI and data sources stop until you turn it on again.

### When an agent needs a service

An agent that needs a service Ramu doesn't know ("deploy this to Render") can call `plugin_search`. When you asked for it, `plugin_install` shows you the same review as an approval card, on the desktop or a phone. The agent can't approve it and never handles the credential. It asks you to add it in **Settings → Connectors and skills → Plugins**. A plugin's CLI runs through `platform_cli` with its name, in threads started after the install. When you haven't asked, the agent [suggests the tool](#suggested-while-a-thread-runs) instead.

### Suggested while a thread runs

When a plugin, skill or MCP server that isn't on would clearly help a thread, a card in the thread names it, says what it does and why, and offers **Turn on for this project**, **Turn on everywhere** and **Not now**.

Most suggestions come from the thread's agent, which calls `tool_suggest` when it judges a tool would help and you haven't asked for one. It names the tool as `plugin_search` or `skill_find` returned it, or a recommended MCP server, never an address or a command, and gives one sentence the card shows as **Suggested by the agent: …**. Its recommended scope is the card's main button. The agent carries on without waiting, and uses `plugin_install` or `skill_install` only when you asked for the tool. Each thread takes at most three suggestions from its agent.

Two rules add the clearest cases without asking a model:

- A service's link in your message or a tool's input, such as a page the agent fetches, suggests its recommended MCP server: Figma designs, Linear, Notion, Sentry, Jira and Confluence (`atlassian.net`), DeepWiki, the Stripe dashboard, the Supabase dashboard and a Vercel project. A GitHub issue or pull request suggests GitHub's plugin, only when Ramu has no GitHub sign-in (Settings → Git, or `gh`).
- The project's stack (from `ramu.json`, or its `package.json`, `manage.py`, `go.mod`, `pyproject.toml` or `Gemfile`) suggests the plugin made for it, when exactly one listed plugin names that stack.

A thread shows one waiting card at a time and each tool once. A tool already added or installed, on or off, is never suggested, and neither is one you chose **Not now** for in that project. The card turns nothing on by itself. A server is added as in **Settings → Connectors and skills → MCP servers** and asks for its sign-in on the card. A plugin or skill opens its install review with this project or every project chosen, and a key it needs is asked for on its card. The card then says **On**, or shows what failed with its buttons to try again.

Turning a tool on works on the computer running the host. Elsewhere, the phone included, the card says so and keeps **Not now**, which hides that tool's suggestions for the project and is kept on the host. Viewer devices see the card without buttons. **Settings → Threads → Suggest tools while threads run** turns the cards off, and the agent's `tool_suggest` with them. Each tool's own switch stays in **Settings → Connectors and skills**.

### A plugin made by asking

For a service no index lists ("connect Rodin for 3D models"), the agent offers `plugin_create`. It starts a folder in `~/Ramu Plugins/<name>`, writes the manifest, the MCP server and a skill from the service's own documentation, runs the same check as `ramu plugin check` until it passes, and then shows the usual review card. Approving installs it as a Development plugin whose abilities are used at once. The agent never sees the key. You paste it on the plugin's card. When you ask it to share the plugin, `plugin_create` with step `publish` runs the same [Publish](#getting-listed) flow, and asks you on a card before anything goes public, whatever the thread's access.

### On your other hosts

A plugin, skill or MCP server can be on every host you use. **Available on** in its details (**Settings → Connectors and skills → Plugins**, **Skills** or **MCP servers**) lists your other connected hosts and whether each has it (**Installed**, **Waiting for review there**, **Not there**). Ticking a host sends it the setup. **All your hosts** also reaches hosts you connect later, including those in your [Ramu account](account.md#your-hosts). Paired hosts work the same without an account. A plugin kept for an identity, such as Work, goes through **All your hosts** only to hosts with that identity, but a host you tick gets it either way. A wiped host that comes back under the same name counts as the one you ticked.

Tools travel through a desktop app connected to both hosts, or without one: a host offers its tools to the hosts its agents may use (**Linked hosts** in **Settings → Hosts and phones**, or `ramu hosts add`) when they change and every 30 minutes. That pairing only offers tools for review, never installs them.

What travels is the setup: a plugin's source and pinned commit, an installed skill's source (or the text of one you wrote), a server's address or command, and which tools are on and which ask before they run. Keys, sign-ins, header and variable values, and folders never travel. A plugin from a folder stays on its host and says so.

A plugin, skill or server for one project goes only to hosts with a project on the same Git remote and installs there for that project. A project's `stdio` server runs in that project's folder. One whose project has no remote, or a server for several projects, stays on its host.

On the receiving host the item waits under **From your other hosts** at the top of its Settings section, with a notice. **Review** opens the usual install review. A plugin installs (or updates) to the same commit as on the other host, through its index when this host has it so the index's signing key still checks it. One kept for an identity is offered for that identity's projects when this host has it. Once installed, its servers' tools are turned on as on the other host, and the plugin card asks for its key. A server that needs a header or variable opens its editor first and gets the other host's tools when you turn it on. One whose command this host lacks is added turned off, marked with the command to install. A server of the same name already there moves to the new address, keeping the secrets it still needs. **Dismiss** drops an item until a newer version is sent.

On a host with no desktop app, `ramu tools` lists what's waiting, and `ramu tools install <name>` shows the same review in the terminal, asks before installing, and takes any key without showing it. `ramu tools remove <name>` and `ramu tools dismiss <name>` handle the rest. An OAuth server asks you to sign in after it's added, or later with `ramu tools sign-in <server>`. Open the page it prints on any device, such as your phone. A host with an HTTPS address finishes on its own. Otherwise paste the address of the page the service returns to (which won't load) into the terminal, where it isn't shown.

Removing a tool offers **Also ask your other hosts to remove it**, checked when it's on other hosts. Each lists it as **Removed on ‹host›** with **Remove here** or **Keep it here**, and a host that connects later is asked then. Unticking a host in **Available on** only stops sending to it.

If a host refuses what the desktop app sends (it hasn't allowed **Change settings** for this device), a notice says which host and what to allow.

An agent can do the same: `plugin_install` and `skill_install` take `hosts: "all"` when you ask for a tool on all your hosts, and the approval card says so. **Copy settings from…** and **Export settings** also carry Plugins, Skills and MCP servers groups ([Moving settings](identities.md#moving-settings)). **Export tools** there saves only those three, to share with a colleague, who imports it with **Import settings** and reviews each tool as one from another host.

**Continue on ‹host›** lists the plugins, skills and servers the thread used that the other host lacks, with **Install there**: the servers it called, the skills its agent opened and the plugin command lines it ran in a shell.

### On the phone

**Settings → Work and tools → Plugins** on the phone lists each host's plugins with what each still needs and what it added, filtered by the same chips, and what other hosts sent it to review. Installing, credentials and removal stay on the host. An agent's install card and every CLI command card reach the phone like any approval.

## Where plugins come from

Ramu hosts no plugins. A plugin is its author's Git repository or a folder. An **index** lists plugins with their source and pinned commit in `.claude-plugin/marketplace.json`, the same file Claude Code reads as a marketplace.

- [akalstack/ramu-plugins](https://github.com/akalstack/ramu-plugins) is listed by default. Its plugins, maintained by Akalstack, are marked **By Ramu**: `fly-cli` (flyctl with your saved token, for Fly.io, which Claude's directory has no plugin for), `grafana-data`, `amplitude-data` and `salesforce-data` (data sources for Pages), `higgsfield-media` (Higgsfield's own MCP server on your Higgsfield account: video through `make_video`, and its image, audio, upscaling and editing tools for agents, with Higgsfield's own plugin offered beside it), Meshy and Tripo (3D models) and Godot. They hold only what Ramu adds. Where the service has its own plugin in Claude's directory, Ramu's names it as its `companion`: the service's skills teach agents the service, and Ramu's short skill says how to run it here. Installing either one offers the other's review next (**Also review … next**, on by default), and each card shows **Pairs with** and whether the other is installed. Every commit in it is signed with Akalstack's key, which ships in Ramu, and an unsigned clone is refused before anything in it is read.
- [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official), Claude's plugin directory, is listed by default too. Its plugins are their authors' (Atlassian, Notion, Figma, Stripe, Vercel, Unity and hundreds more), pinned to a commit in the directory, and reviewed like any other before they install. A listing Ramu can't fetch (one installed by running a command) is left out without hiding the rest of the index.
- **Indexes** under **Settings → Connectors and skills → Plugins** adds any other marketplace repository, such as a company's own list. Claude Code marketplaces work as indexes too.
- An index entry can name its author's signing key (an SSH public key or an armored GPG key). Ramu then installs only a pinned commit signed by that key, checked against that key alone. An update signed by another key asks for approval again and says so.

## Building a plugin

A plugin is built as a plugin folder, with the `ramu plugin` commands.

```sh
ramu plugin new render-deploy --cli     # or --mcp for an MCP server skeleton
cd render-deploy
ramu plugin dev .                        # install this folder as a Development plugin
ramu plugin check .                      # validate everything, naming each problem and its file
```

`ramu plugin dev` installs the folder unpinned and reloads it on every file change, so the next thread uses your edits. Its card says **Development**, and Auto doesn't try its abilities. **Publish…** on a Development plugin's card sends it to Ramu's index ([Getting listed](#getting-listed)). `ramu plugin check` validates the manifest, parses every skill, starts each local MCP server and lists its tools, checks that ability mappings name real tools and that every `${VAR}` a server reads comes from a credential, and says whether the latest commit is signed. The [template repository](https://github.com/akalstack/ramu-plugin-template) has the same files and a CI workflow that runs the check.

### Layout

| Path | Becomes |
| --- | --- |
| `plugin.json`, `.claude-plugin/plugin.json` or `.codex-plugin/plugin.json` (read in that order) | The manifest: `name` (lowercase words joined by dashes), `version`, `description`, `author`, `homepage`, `license`, `keywords` |
| `skills/<name>/SKILL.md` | Installed skills naming the plugin as their source, named by the skill's `name`. A folder without a `SKILL.md` is ignored |
| `commands/*.md` | Slash commands, installed as skills of the same name |
| `.mcp.json` (or `mcpServers` in the manifest) | MCP connectors, with or without the `mcpServers` wrapper. `${CLAUDE_PLUGIN_ROOT}` is the installed copy |
| `agents/<name>.md` | Agent definitions, installed as skills of the same name. One whose `tools` lists no editing tool tells the agent not to edit files |
| `AGENTS.md` | A rule for every project the plugin applies to |
| `themes/*.ramu-theme.json` | [Themes](#themes) to pick in **Settings → Appearance** |
| `locales/<code>.json` | [Translations](#translations): languages to pick in **Settings → Appearance → Language** |

Editors check a manifest against [getramu.dev/schema/plugin.json](https://getramu.dev/schema/plugin.json) when it names it in `$schema`.

### Themes

A theme in a plugin is the same `.ramu-theme.json` file **Settings → Appearance** exports and imports, placed in `themes/`. Pictures it uses go beside it, as an exported `.ramu-theme` package carries them: backgrounds in `themes/pictures/` and icons in `themes/icons/`, each named by the SHA-256 of its bytes and its type (`<sha256>.webp`, `.png`, `.jpg`, `.gif` or `.svg`). A plugin has at most 10 themes.

Installed and enabled, each theme is listed in **Settings → Appearance → From plugins**, marked with the plugin, and the plugin's card lists it under **What it added**. `ramu plugin check` reports a theme file that does not parse, colors that are hard to read, two themes with one id, and a picture that is missing or whose bytes do not match its name. A theme whose colors are hard to read is not offered.

### Translations

A translation is `locales/<code>.json`, named by its language code (`fr.json`, `pt-BR.json`), holding one object that maps Ramu's English text to the translation, the same shape as Ramu's own Indonesian. English and Indonesian are built in and can't be replaced. A plugin has at most 20 translations.

Installed and enabled, each language is offered in **Settings → Appearance → Language** by its own name, marked with the plugin. Text it doesn't translate stays in English, and if the plugin is turned off or removed, the language setting you had before takes over. The phone offers the languages its reachable hosts' plugins add in its own **Settings → Appearance → Language**, and keeps the chosen one so it starts in it before any host answers; while no host offers it any longer, the phone shows English until the plugin is back or you pick another. `ramu plugin check` reports an entry for text Ramu doesn't show and a translation whose `{placeholders}` don't match the English, and those entries are left out.

### Ramu's fields

Ramu-only parts go under `extensions["dev.getramu"]` in the manifest, which other tools ignore.

**Credentials** are one to four slots. Each has an `id`, a `label`, the environment variable (`env`) a CLI or MCP server reads it from, and a `kind`:

```json
{
  "id": "token",
  "label": "Render API key",
  "env": "RENDER_API_KEY",
  "kind": "token",
  "page": "https://dashboard.render.com/u/settings#api-keys",
  "scope": "Read and deploy, for one workspace",
  "pattern": "^rnd_",
  "fields": [{ "id": "region", "label": "Region", "env": "RENDER_REGION", "values": ["oregon", "frankfurt"] }],
  "check": { "request": { "url": "https://api.render.com/v1/owners" }, "identity": "0.owner.email" }
}
```

- `fields` are values a service needs beside the token: `text`, `secret`, or `url` (an https address, which becomes an origin the plugin's requests may call, such as a Grafana stack's address). `values` makes a field a menu.
- `check` is one HTTPS request made with the value before it's kept. `identity` is a path in the answer naming whose it is.
- A `sign-in` slot runs OAuth with PKCE through the person's own client, whose id they paste. `signIn` names `authorizeUrl`, `tokenUrl`, `scopes`, an optional `sandbox` pair of URLs, the `clientPage` where the client is made, and `instanceField` when the token answer names the address later calls go to (Salesforce's `instance_url`, then usable as `{field.instance}`). `clientSecret: true` asks for the client's secret beside its id, for a service whose token endpoint wants it even from an app on the person's computer (Google's), and `params` adds authorize parameters such as `access_type: offline`. The client registers `http://localhost:7417/plugin/callback`. Ramu renews the token before it expires.

**Accounts** name remote MCP servers that sign in with the service's own account, with no key or client to paste: `"accounts": [{ "server": "higgsfield", "label": "Higgsfield account" }]`. After **Install**, the service's sign-in page opens in your browser and returns to Ramu. The card says **Needs** the account until then, and shows **Sign in** or **Sign out** beside it. The tokens stay in the host's OS credential store and are renewed before they expire. A sign-in for a server that isn't remote is a problem `ramu plugin check` names.

Every value is kept in the host's OS credential store and reaches only that plugin's MCP servers, CLI and data sources, in their environment or request headers. It's never put in an argument, a transcript or a phone's payload, and it's replaced with `[token]` in anything the CLI prints.

**A CLI** names its `binaries`, an optional `npx` package for when none is installed, and the argument prefixes that only read:

```json
{ "binaries": ["render"], "npx": "@render/cli", "reads": [["whoami"], ["services", "list"], ["logs"]] }
```

The agent runs it with `platform_cli` and the plugin's name. Reads run straight away, and every other command asks the person with a card naming it. Deploys need no marking. Ramu recognises them from the command itself, so a preview deploy runs without a card and a production one asks with **Allow production deploys in this thread** as its widest choice and runs the project's migrations first ([Deploying an app](deploy.md#deploying)). The CLI gets a home folder of Ramu's own, so the person's CLI login is never read or changed. `credential` names the slot that signs it in when there are several. A plugin with no credential slot runs a local tool that signs nothing in (a game engine such as Godot), so it keeps the person's own home folder, where the tool's settings live.

**Abilities** map an ability to a server and tool: `{ "image_generation": { "server": "images", "tool": "generate" } }`. Image generation and editing, web search, long reads, music, sound effects, speech, video and 3D models can be mapped. Video, speech, music, sound effects, 3D models and any ability a service makes as a background job spend the account's credits, so a plugin's tool for them runs only after you approve the first call in a thread, on a card naming the service. A tool that takes its fields inside one object names it in `params` (Higgsfield's `{ "params": { "prompt": … } }`), and `arguments` gives fixed values the tool always gets, such as `{ "model": "…" }`. A service that makes each file as a background job (most image, audio, video and 3D services) returns a job id instead of the file, so its mapping says more:

```json
{
  "model_3d": {
    "server": "meshy",
    "tool": "meshy_text_to_3d",
    "fromImage": "meshy_image_to_3d",
    "refine": "meshy_text_to_3d_refine",
    "status": "meshy_get_task_status",
    "balance": "meshy_check_balance",
    "downloads": ["https://assets.meshy.ai", "https://*.meshy.ai"]
  }
}
```

- `status` makes any ability that makes a file (images and image edits, speech, music, sound effects, video and 3D models) a background job. It's called with each job id the first call returned (all of `results[].id` or `job_ids` when it starts one job per file, and `wait: false` when it takes one) a few seconds apart, then less often, or after the wait the service gives in `poll_after_seconds`. It stops when the job's `status` fails or is refused (`nsfw`, `ip_detected`, `rejected`), or after 5 minutes for images, speech and sound effects and 10 for music, video and 3D models. Stop in the thread or in Activity ends the wait. Each finished file is downloaded into the thread's files and kept only when its bytes are what was asked for: an image (PNG, JPEG or WebP), audio (MP3, WAV, Ogg or M4A), a video (MP4, MOV or WebM) or a GLB model. Ramu finds it by its extension or by a field named for a result (`rawUrl`, `result_url`), never a thumbnail. An answer saying the account is out of credits ends the call with that, so the agent tells you. A mapping without `status` waits for the tool's own answer.
- `fromImage` takes an image instead of words, as a local `file_path` when the tool reads one. `refine` textures a text preview, given the preview's task id.
- `balance` is what the live check calls, so checking costs nothing. `downloads` lists the https origins a file may come from (`https://*.domain` for a CDN's subdomains), and a link anywhere else is refused.

**Data sources** are tables a page artifact reads by `id` through its `services` capability, declared without code:

```json
{
  "id": "render",
  "label": "Render services",
  "credential": "token",
  "request": { "url": "https://api.render.com/v1/services?limit={query.limit}" },
  "query": [{ "name": "limit", "type": "number", "min": 1, "max": 100, "default": 20 }],
  "rows": { "shape": "objects", "path": "" }
}
```

- `request` is one GET, or a POST to an endpoint that only reads (marked `"readOnly": true`), to an https origin fixed in the template or taken from a `url` field. With no `headers`, the value goes as `Authorization: Bearer`. Templates fill `{token}`, `{field.<id>}`, `{query.<name>}`, `{basic.<id>}` (Basic credentials from the token and that field), `{date.today}` and `{date.since.<name>}` (YYYYMMDD). `:json` writes a value as JSON, and in a body `"...": "{query.x}"` merges an object field in.
- `query` declares each field a table fills in: `type` (`string`, `number`, `boolean` or `object`), `values`, `default`, `min`, `max`, `maxLength`, `pattern` (such as `^\s*select\s` for a SOQL query that only reads) and `required`. A field the source doesn't declare is refused.
- `rows` turns the answer into rows: `objects` (a list, columns read by path, so `Account.Name` follows a relationship), `columns` (names at one path, values as one list per column, as Grafana returns frames) or `series` (dates and series, as `date`, `series` and `value`).

Ramu bounds the answer's size and time, and a page reads a source only after you allow it.

A data source that lists issues adds `issues`, the path of each issue's fields in an `objects` row, and its issues appear in [Issues](needs-you.md#issues):

```json
"issues": {
  "key": "key",
  "title": "fields.summary",
  "url": "webUrl",
  "status": "fields.status.name",
  "project": "fields.project.name",
  "updatedAt": "fields.updated",
  "assignedToMe": true
}
```

`key`, `title` and `url` are required, and a row without them is skipped. `status` words in `closed` (by default Done, Closed, Resolved, Canceled, Completed and Duplicate) count as closed. `project` is matched to a Ramu project with the same name or alias. `assignedToMe` says the source's query asks only for your issues. Issues are read with the query's defaults.

`link` is an optional request that puts a thread's pull request on the issue the thread was started from, as Jira and Linear get one. It is sent with the source's credential to the same origins as `request`, and its templates also fill `{query.issueKey}`, `{query.issueUrl}`, `{query.pullRequestUrl}` and `{query.pullRequestTitle}`. Ramu asks in the thread before each link:

```json
"link": {
  "method": "POST",
  "url": "https://api.example.com/stories/{query.issueKey}/links",
  "body": { "url": "{query.pullRequestUrl}", "title": "{query.pullRequestTitle}" }
}
```

**Stacks** (`nextjs`, `django`, `fastapi`, `go`, ...) let **New project** and a [running thread](#suggested-while-a-thread-runs) suggest the plugin, `keywords` help search find it, and `requires.ramu` names the oldest Ramu version it works with. `companion` names the service's own plugin in Claude's directory when yours only connects it to Ramu, so installing yours offers that one too. A service that publishes its plugin in its own marketplace instead is named in your index entry as `"companionFrom": { "name": "…", "index": "https://github.com/owner/repo" }`; that plugin installs through the same review, and Ramu's daily update check follows its marketplace.

### Getting listed

**Publish…** on a Development plugin's card lists it in [akalstack/ramu-plugins](https://github.com/akalstack/ramu-plugins) in one step, through the host's `gh` sign-in:

1. It runs the same check as `ramu plugin check` and shows any problems instead of going on.
2. It asks once: **Make a public repository on ‹account› and send it to Ramu's plugin index?**
3. It creates a public repository named after the plugin, or makes public the repository the folder already pushes to, and pushes a signed commit. The commit is signed with your own Git signing key when Git is set up to sign (SSH or GPG). Otherwise Ramu makes an SSH key for publishing, kept in its credentials folder on the host and never in the plugin, and signs with that.
4. It forks the index and opens a pull request adding the plugin's entry: its repository pinned to the signed commit, the public signing key, and what the folder adds (skills, MCP servers, sign-ins, a CLI, data sources, themes, translations). A plugin of only themes and translations says in the pull request that it runs no code, for a light review.

The card then shows **Waiting for review** with the pull request, the repository, and **Copy install link**: a `ramu://plugin/install` link that opens the install review from the repository, and from Ramu's index once it is listed. CI runs `ramu plugin check`, and a maintainer reviews the manifest, the MCP commands and how the credential is used before merging. Once the index lists it, the card says so.

When the folder changes after a publish, the card offers **Publish update**: a new signed commit, and the same pull request (or a new one, once the first is merged) pinned to it, so installs get it through the daily update check.

When publishing stops, the card says why with the next step: **Open Git settings** when the host has no GitHub sign-in, a field for another repository name when the plugin's is taken on your account, and **Try again** when the pull request failed (the repository and commit are already pushed, so it continues from there).

Without `gh`, list a plugin by hand: sign the commit you want listed (`git config gpg.format ssh`, `git config user.signingkey ~/.ssh/id_ed25519.pub`, `git commit -S`), then open a pull request adding an entry to the index's `.claude-plugin/marketplace.json` with your source, the signed commit and your public signing key.
