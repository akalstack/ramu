# Roadmap

Work that is not finished yet. What already works is in the [guide](README.md#guide). Ramu is in a stability push: fixes are welcome any time, but open a [discussion](https://github.com/akalstack/ramu/discussions/categories/ideas) or an issue before starting anything here.

| Section | What it holds |
| --- | --- |
| [To build](#to-build) | Code to write; nothing blocks it |
| [Blocked](#blocked) | Waiting on another project's release or on hardware |
| [Later](#later) | Options, not planned |

Every change needs focused tests and typechecks for the packages it touches; desktop-facing changes also run `pnpm build` then `pnpm test:desktop-smoke` ([Contributing](../CONTRIBUTING.md#checks)).

## To build

- **Windows:** CI builds the installer, installs, starts and uninstalls it, and a release attaches it with its update package; the checks about Windows itself pass there (the local service over a named pipe, finding provider CLIs, `gh` and ripgrep, keeping the host awake, the installer's start-up events). Still to do: try the installer, `ramu://` links, starting at sign-in and a WSL distribution added as a host on a real machine; run the whole suite on Windows (a job for it runs when CI is started by hand and never fails the run), fix what it finds and make it required; install an update through the app on a real machine; for the SignPath Foundation application (sent 2026-12-04), publish the code signing policy on getramu.dev (their terms require it, and it is not on the site yet), and once approved add its settings so releases are signed ([how](contributing/packaging.md#sign-a-windows-build)).
- **Media services as connectors:** a person signs in to ElevenLabs once instead of copying an API key, and every agent can make speech, sound effects and music. ElevenLabs' hosted server (`api.elevenlabs.io/v1/mcp`) makes all three, sound effects and music through its Flow tools, and needs no client registration from a client with a hosted metadata document. The document is `apps/site/public/oauth/client.json`, published with the site. Once it is online, sign in to ElevenLabs with `RAMU_MCP_CLIENT_METADATA_URL` set to its address, checking that the service takes any port on this computer. Make it the default only after that, since every service that accepts such a document would then use it instead of registering. A host with its own sign-in address keeps registering, since that address cannot be in a shared document. Then move the built-in ElevenLabs key to that connector while keeping saved keys working. Accept when a signed-in ElevenLabs account makes each kind from a thread and the result plays there.
- **Install Claude-format plugins:** people want ready-made bundles of skills and MCP servers, and most of them are published for Claude Code. Accept Claude Code's plugin and marketplace format (`.claude-plugin/plugin.json` and a marketplace's list of plugins), so a person adds a marketplace once and installs a plugin from it in one step instead of copying its skills and server settings by hand. Give a plugin's skills and MCP servers to every provider through the skills and MCP services threads already use, and let Claude Code threads load the whole plugin natively, so its commands, agents and hooks work there too. Accept when installing a plugin from a marketplace makes its skills and MCP tools available in a Codex thread and in a Claude thread.

## Blocked

- **Computer use on Windows and Linux:** Ramu's own screen capture, input and lock checks are for macOS only, so each system needs its own, checked on a real desktop. On Linux, Open Computer Use 1.1.2 and 1.1.6 cannot stand in for app control: tested on X11 (Ubuntu 24.04, a virtual screen, with `gir1.2-gtk-3.0`, which its pictures and named keys need), its picture of an app is a crop of the whole screen that also shows any window over it, its keys go to whichever app has the focus, and clicks at a point move the real pointer, all reported as successful. Access to one app would reach others. Linux therefore waits for a release that keeps pictures and input to the chosen app, or for whole-screen control with its own approval, which also needs Wayland. Windows has not been tested.

## Later

- **Games and 3D:** Rapier beside three.js if games keep shipping their own physics; an App docked as a panel across a project's threads if asked for; Unity checks through computer use; a Blender plugin for retopology and levels of detail.
- **Tools across hosts:** sending a key to another host, sealed and confirmed with a matching number, if re-entering keys proves the main friction (needs a [host pairing](security-model.md#host-pairing)-level review); installing from the phone; adopting provider-folder skills and servers so they travel; one server following several projects ([On your other hosts](guide/plugins.md#on-your-other-hosts)).
- **Cloud hosts:** Ramu hosts attached to the account and listed in the host switcher, with a web app to reach them.
- **Ramu Link, sealed:** a channel sealed to the host identity key inside the [Ramu Link](guide/remote-hosts.md#ramu-link) tunnel, so Cloudflare's edge sees only ciphertext; it needs every call over one connection first.
- **Codex call costs:** price Codex calls in cost-aware Auto once Codex reports cost; Ramu keeps no price table of its own, since published prices change and disagree.
- **Browser recording:** change videos on pull requests, if people ask for them; it needs a video encoder Ramu does not ship.
- **Certificate pinning:** only with a threat that HTTPS pairing and host-identity checks do not cover; it needs a native transport replacement.
- **Import from OpenClaw or Hermes:** a personal agent's memory, skills and routines, skipping keys and sign-ins and arriving with routines paused, if people ask.
- **The WhatsApp Business Cloud API** for a verified business number; it needs a Meta business account and message templates, so it waits until someone asks.
- **More channels** (Microsoft Teams, Signal, iMessage, email, Matrix) by demand, each a connector with **Chat** and the same allowlist.
- **Groups of routines** sharing a scope and a limit, if people ask.
- **Not planned unless people ask:** a full mobile editor, mobile provider sign-in, chunked large-file upload, a theme marketplace, plugin code inside Ramu and plugin hooks, automatic provider-file or credential sync, local grounding models and VMs for computer use, and vector retrieval for learning.
