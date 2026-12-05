# Roadmap

Work that is not finished yet. What already works is in the [guide](README.md#guide). Ramu is in a stability push: fixes are welcome any time, but open a [discussion](https://github.com/akalstack/ramu/discussions/categories/ideas) or an issue before starting anything here.

| Section | What it holds |
| --- | --- |
| [To build](#to-build) | Code to write; nothing blocks it |
| [Blocked](#blocked) | Waiting on another project's release or on hardware |
| [Later](#later) | Options, not planned |

Every change needs focused tests and typechecks for the packages it touches; desktop-facing changes also run `pnpm build` then `pnpm test:desktop-smoke` ([Contributing](../CONTRIBUTING.md#checks)).

## To build

- **Ramu 2, the parts still to build.** 2.0 ships Ramu's chat, **Work**, **Needs you**, routines, connectors, channels and the 1.x conversion; these parts of the redesign are not in yet. Each extends what 2.0 has rather than adding a parallel system.
  - **Requests across projects:** one card listing the parts with **Start all** and **Edit**; a part that needs another starts by itself once that part's branch is pushed with passing checks, briefed with its diff of the shared files; the host compares parallel branches in one project for conflicts; a request matching a running thread offers **Reply** and **Start anyway**. Accept with the `api`, `web` and `mobile` example: one card, dependent parts start with no Ramu turn, and the final card links the three pull requests with a merge order.
  - **Channels, like a person in the chat:** **Like a person** reactions and reactions set per group; a reaction on Ramu's message counts as an answer where one was asked (never for anything irreversible); following reply chains and edited or deleted messages; **Stop**, the morning brief and proactive messages in the owner's direct messages; threads from a channel's **Can ask** senders grouped under the channel in **Work → Threads**, which also gets an identity filter.
  - **Routines in Work → Routines:** the editor gains the monthly limit with its estimate, read-only and identity scope, connector triggers, heads-ups and "until done" timing, a **Reminders** filter, **New thread every run**, and **Just the next one** or **All from now** when changing a repeating one; these exist today only through `routine_create` and `routine_update`. Trigger presets from connectors: **Linear issue assigned to me**, **Review requested from me**, **Nightly dependency check**, new mail, before a meeting, a Slack reaction, a new Sentry error and a PagerDuty incident.
  - **Settings without a host picker:** the phone edits one host at a time, so it does not yet say **Different on ‹host›**, and the desktop still has **Apply settings to** at the top of Settings (`SettingsScope.tsx`), which the per-row **Different on ‹host›** with **Match** should replace. Accept when the picker is gone and a row on the phone says where another host differs.
- **Windows:** CI builds the installer, installs, starts and uninstalls it, and a release attaches it with its update package; the checks about Windows itself pass there (the local service over a named pipe, finding provider CLIs, `gh` and ripgrep, keeping the host awake, the installer's start-up events). Still to do: try the installer, `ramu://` links, starting at sign-in and a WSL distribution added as a host on a real machine; run the whole suite on Windows (a job for it runs when CI is started by hand and never fails the run), fix what it finds and make it required; install an update through the app on a real machine; for the SignPath Foundation application (sent 2026-12-04), publish the code signing policy on getramu.dev (their terms require it, and it is not on the site yet), and once approved add its settings so releases are signed ([how](contributing/packaging.md#sign-a-windows-build)).
- **Media services as connectors:** a person signs in to ElevenLabs once instead of copying an API key, and every agent can make speech, sound effects and music. ElevenLabs' hosted server (`api.elevenlabs.io/v1/mcp`) makes all three, sound effects and music through its Flow tools, and needs no client registration from a client with a hosted metadata document. The document is `apps/site/public/oauth/client.json`, published with the site. Once it is online, sign in to ElevenLabs with `RAMU_MCP_CLIENT_METADATA_URL` set to its address, checking that the service takes any port on this computer. Make it the default only after that, since every service that accepts such a document would then use it instead of registering. A host with its own sign-in address keeps registering, since that address cannot be in a shared document. Then move the built-in connector to a connector while keeping saved keys working. Accept when a signed-in ElevenLabs account makes each kind from a thread and the result plays there.

## Blocked

- **Computer use on Windows and Linux:** Ramu's own screen capture, input and lock checks are for macOS only, so each system needs its own, checked on a real desktop. On Linux, Open Computer Use 1.1.2 and 1.1.6 cannot stand in for app control: tested on X11 (Ubuntu 24.04, a virtual screen, with `gir1.2-gtk-3.0`, which its pictures and named keys need), its picture of an app is a crop of the whole screen that also shows any window over it, its keys go to whichever app has the focus, and clicks at a point move the real pointer, all reported as successful. Access to one app would reach others. Linux therefore waits for a release that keeps pictures and input to the chosen app, or for whole-screen control with its own approval, which also needs Wayland. Windows has not been tested.

## Later

- **Games and 3D:** Rapier beside three.js if games keep shipping their own physics; an App docked as a panel across a project's threads if asked for; Unity checks through computer use; a Blender connector for retopology and levels of detail.
- **Tools across hosts:** sending a key to another host, sealed and confirmed with a matching number, if re-entering keys proves the main friction (needs a [host pairing](security-model.md#host-pairing)-level review); installing from the phone; adopting provider-folder skills and servers so they travel; one server following several projects ([On your other hosts](guide/connectors.md#on-your-other-hosts)).
- **Cloud hosts:** Ramu hosts attached to the account and listed in the host switcher, with a web app to reach them.
- **Ramu Link, sealed:** a channel sealed to the host identity key inside the [Ramu Link](guide/remote-hosts.md#ramu-link) tunnel, so Cloudflare's edge sees only ciphertext; it needs every call over one connection first.
- **Codex call costs:** price Codex calls in cost-aware Auto once Codex reports cost; Ramu keeps no price table of its own, since published prices change and disagree.
- **Browser recording:** change videos on pull requests, if people ask for them; it needs a video encoder Ramu does not ship.
- **Certificate pinning:** only with a threat that HTTPS pairing and host-identity checks do not cover; it needs a native transport replacement.
- **Import from OpenClaw or Hermes:** a personal agent's memory, skills and routines, skipping keys and sign-ins and arriving with routines paused, if people ask.
- **The WhatsApp Business Cloud API** for a verified business number; it needs a Meta business account and message templates, so it waits until someone asks.
- **More channels** (Microsoft Teams, Signal, iMessage, email, Matrix) by demand, each a connector with **Chat** and the same allowlist.
- **Groups of routines** sharing a scope and a limit, if people ask.
- **Not planned unless people ask:** a full mobile editor, mobile provider sign-in, chunked large-file upload, a theme marketplace, connector code inside Ramu and connector hooks, automatic provider-file or credential sync, local grounding models and VMs for computer use, and vector retrieval for learning.
