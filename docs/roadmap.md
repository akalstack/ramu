# Roadmap

Work that is not finished yet. What already works is in the [guide](README.md#guide). Ramu is in a stability push: fixes are welcome any time, but open a [discussion](https://github.com/akalstack/ramu/discussions/categories/ideas) or an issue before starting anything here.

| Section | What it holds |
| --- | --- |
| [To build](#to-build) | Code to write; nothing blocks it |
| [Blocked](#blocked) | Waiting on another project's release or on hardware |
| [Later](#later) | Options, not planned |

Every change needs focused tests and typechecks for the packages it touches; desktop-facing changes also run `pnpm build` then `pnpm test:desktop-smoke` ([Contributing](../CONTRIBUTING.md#checks)).

## To build

- **Sealed connections, the rest:** the desktop and phone apps encrypt to the host's key ([sealed connections](security-model.md#sealed-connections)). Still to do: audio, video and attachment downloads, which load by URL through the tunnel; and keeping the key for connections between hosts and from the `ramu` command line. Accept when a relay that records traffic sees no file content and no token from any app, host or command.
- **Windows:** CI already builds, installs, starts and uninstalls the installer. Still to do: try the installer, `ramu://` links, starting at sign-in and a WSL host on a real machine; make the Windows test job required once it passes; update through the app on a real machine; and sign releases once the SignPath Foundation application is approved, which first needs a code signing policy on getramu.dev ([how](contributing/packaging.md#sign-a-windows-build)).
- **Media services as connectors:** sign in to ElevenLabs once, instead of copying an API key, and every agent can make speech, sound effects and music through ElevenLabs' hosted MCP server (`api.elevenlabs.io/v1/mcp`). It needs Ramu's client metadata document (`apps/site/public/oauth/client.json`) online first; test sign-in with `RAMU_MCP_CLIENT_METADATA_URL` set to it before making it the default. Accept when a signed-in account makes each kind from a thread and the result plays there.
- **Cost and tokens for every provider:** plan usage for subscriptions and money for API keys, the same way for Claude Code, Codex, OpenCode, Antigravity and Cursor (now Grok Build), with refreshed plan prices, reasoning tokens, and per-thread and per-project views ([plan](plans/provider-cost-and-tokens.md)).
- **Official plugins in the index:** publish the Vercel, Cloudflare, Fly, Godot and Sentry plugins in `akalstack/ramu-plugins`, signed with Akalstack's key, following [Plugins](guide/plugins.md), and the `akalstack/ramu-plugin-template` repository `ramu plugin new` clones. Accept when a project with `vercel.json` gets the Vercel plugin offered once, installs it through the permission screen, and its agent deploys a preview and, once approved, production, and when the same works for getramu.dev on Cloudflare.

## Blocked

- **Computer use on Windows and Linux:** Ramu's screen capture, input and lock checks are macOS only. On Linux, Open Computer Use (tested up to 1.1.6 on X11) captures and types into whatever is on screen rather than the chosen app, so access to one app would reach others; Linux waits for a release that keeps pictures and input to that app, or for whole-screen control with its own approval (which also needs Wayland). Windows is untested.

## Later

- **Games and 3D:** Rapier beside three.js if games keep shipping their own physics; an App docked as a panel across a project's threads if asked for; Unity checks through computer use; a Blender plugin for retopology and levels of detail.
- **Tools across hosts:** sending a key to another host, sealed and confirmed with a matching number, if re-entering keys proves the main friction (needs a [host pairing](security-model.md#host-pairing)-level review); installing from the phone; adopting provider-folder skills and servers so they travel; one server following several projects ([On your other hosts](guide/connectors.md#on-your-other-hosts)).
- **Identities kept in step across hosts:** an opt-in switch in **Settings → Identities**, per identity or for all, that keeps the definitions (name, color, Git author, rules; never accounts, logins or tokens) the same on linked hosts. It needs a change time and the last-synced version on each identity, so a difference changed on both hosts shows as a conflict to choose from instead of overwriting; the desktop app, which already reaches every linked host, would carry the changes. Today **Copy settings from…** does it once, after a review.
- **Cloud hosts:** Ramu hosts attached to the account and listed in the host switcher, with a web app to reach them.
- **Cloud VMs on demand:** create, start and stop a VM at a cloud provider from **Run on**, so a thread gets a machine without setting one up first. Today any VM reachable over SSH runs threads ([Run a thread on an SSH host or a VM](guide/remote-hosts.md#run-a-thread-on-an-ssh-host-or-a-vm)).
- **Codex call costs:** price Codex calls in cost-aware Auto once Codex reports cost; Ramu keeps no price table of its own, since published prices change and disagree.
- **Browser recording:** change videos on pull requests, if people ask for them; it needs a video encoder Ramu does not ship.
- **Certificate pinning:** only with a threat that HTTPS pairing and host-identity checks do not cover; it needs a native transport replacement.
- **Import from OpenClaw or Hermes:** a personal agent's memory, skills and routines, skipping keys and sign-ins and arriving with routines paused, if people ask.
- **The WhatsApp Business Cloud API** for a verified business number; it needs a Meta business account and message templates, so it waits until someone asks.
- **More channels** (Microsoft Teams, Signal, iMessage, email, Matrix) by demand, each a connector with **Chat** and the same allowlist.
- **Groups of routines** sharing a scope and a limit, if people ask.
- **Not planned unless people ask:** a full mobile editor, mobile provider sign-in, chunked large-file upload, a theme marketplace, plugin code inside Ramu and plugin hooks, automatic provider-file or credential sync, local grounding models and VMs for computer use, and vector retrieval for learning.
