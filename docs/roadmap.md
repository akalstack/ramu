# Roadmap

Work that is not finished yet. What already works is in the [guide](README.md#guide). Ramu is in a stability push: fixes are welcome any time, but open a [discussion](https://github.com/akalstack/ramu/discussions/categories/ideas) or an issue before starting anything here.

| Section | What it holds |
| --- | --- |
| [To build](#to-build) | Code to write; nothing blocks it |
| [Blocked](#blocked) | Waiting on another repository's release or on hardware |
| [Later](#later) | Options, not planned |

Every change needs focused tests and typechecks for the packages it touches; desktop-facing changes also run `pnpm build` then `pnpm test:desktop-smoke` ([Contributing](../CONTRIBUTING.md#checks)).

## To build

- **A new backup key:** the key behind [settings backups](guide/account.md) can't be changed; **New recovery code** only seals the same key again. A person whose key may be known, or who handed it to a device before the [hybrid exchange](security-model.md#quantum-computers), should be able to press one button. Still to do: make the new key and recovery code, replace the sealed copies in the account and on GitHub, delete versions sealed with the old key, and have other devices notice that theirs no longer opens anything, stop uploading with it and ask for the new one. Accept when, after changing it on one device, the old key opens nothing kept anywhere and every other device gets back to work with one approval.
- **Windows:** CI already builds, installs, starts and uninstalls the installer. Still to do: try the installer, `ramu://` links, starting at sign-in and a WSL host on a real machine; make the Windows test job required once it passes; and update through the app on a real machine. Signing releases needs a paid certificate ([why](contributing/packaging.md#sign-a-windows-build)).
- **Media services as connectors:** sign in to ElevenLabs once, instead of copying an API key, and every agent can make speech, sound effects and music through ElevenLabs' hosted MCP server (`api.elevenlabs.io/v1/mcp`). Test sign-in with `RAMU_MCP_CLIENT_METADATA_URL` set to Ramu's client metadata document (`https://getramu.dev/oauth/client.json`) before making it the default. Accept when a signed-in account makes each kind from a thread and the result plays there.
- **Cost and tokens for every provider:** people with a subscription see how much of each plan window is left, and people with an API key see what they spent, in one layout for every provider. Plan limits, prices and each thread's cost already show. Still to do: reasoning tokens and Codex cache writes kept on their own (`turn_costs`, with a migration); a repository filter and calendar weeks and months on the Cost page; Codex credits; OpenCode Go limits, once it has an endpoint for them; and Enterprise seats counted as billed. Accept when an API-key login never shows a plan percentage, a subscription login always shows its windows first, and an unknown price never reads as $0.
- **Fewer notices twice:** a person at their desk hears a notice once, not on the computer and the phone together. Still to do: the desktop tells the host that it really showed a banner and that the computer is in use, and the phone's push then waits about five minutes and is dropped if the thread was dealt with; on any doubt (no confirmation, the desktop disconnected, the screen locked) it goes at once, and so does a reminder set for a time. Desktop banners also merge into one when three or more arrive within a few seconds. Accept when, on a real computer and phone, a notice answered at the desk never reaches the phone, and one left alone, or shown by a desktop that then quits, always does.
- **Routines when their thread goes away** (after 1.2.2, desktop and phone): a person who closes a thread or project should know what becomes of the routines and waits that send into it. Today nothing says so. Done keeps them, and the next run opens the thread again. Archive and Delete leave them on until their next run, which pauses them and says so in **Needs you**; a one-time wait ends there, and unarchiving resumes nothing. The delete confirmation names no routine. Still to do:
  - Done asks nothing. When active routines send into the thread, the Undo notice adds one line, such as "Reopens Monday 09:00 for ‹name›".
  - Archive asks only when active routines or waits depend on the thread. It names a few, then "and N more", says that routines pause and waits end, and offers **Archive and pause** and **Cancel**. They pause at once with archiving as the reason and no second notice. Undo, and an archive that failed, restore exactly what was paused.
  - Unarchive offers to resume only what archiving paused, never a routine paused before or since, and missed times never all run at once.
  - Delete lists the affected routines in its confirmation. They pause at once and ask for another place; waits end.
  - Several threads at once ask one question. The row button, menu, shortcut, swipe, bulk actions and **Archive threads** in a repository's settings all behave the same.
  - Plain reminders never cause the question; it may add "N reminders will still arrive". Paused and completed routines don't count, and neither do ones that start a new thread each run. Routines that only take their answer from the thread (`answerTaskId`), or a message with a prompt into it, are told honestly in the same question.
  - An agent that archives a thread gets the names of its routines back and never pauses a person's routine without their word; the same goes for a thread that archives itself after its turn. Cleanup already leaves such threads alone.
  - A host too old to say what depends on a thread shows no question.

  Extends `threads.routinesInto` and `routines.namesInto`, the archive and delete paths and the confirmations both apps have, in short words, English and Indonesian, and updates [background work](guide/background-work.md). Accept when nobody is surprised by a routine that stopped or came back: each case above has a test, including Undo and a routine edited in between.

## Blocked

- **Computer use on Windows and Linux:** Ramu's screen capture, input and lock checks are macOS only. On Linux, Open Computer Use (tested up to 1.1.6 on X11) captures and types into whatever is on screen rather than the chosen app, so access to one app would reach others; Linux waits for a release that keeps pictures and input to that app, or for whole-screen control with its own approval (which also needs Wayland). Windows is untested.

## Later

- **Games and 3D:** Rapier beside three.js if games keep shipping their own physics; an App docked as a panel across a repository's threads if asked for; Unity checks through computer use; a Blender plugin for retopology and levels of detail.
- **Tools across hosts:** sending a key to another host, sealed and confirmed with a matching number, if re-entering keys proves the main friction (needs a [host pairing](security-model.md#host-pairing)-level review); installing from the phone; adopting provider-folder skills and servers so they travel; one server following several repositories ([On your other hosts](guide/connectors.md#on-your-other-hosts)).
- **Identities kept in step across hosts:** an opt-in switch in **Settings → Identities**, per identity or for all, that keeps the definitions (name, color, Git author, rules; never accounts, logins or tokens) the same on linked hosts. It needs a change time and the last-synced version on each identity, so a difference changed on both hosts shows as a conflict to choose from instead of overwriting; the desktop app, which already reaches every linked host, would carry the changes. Today **Copy settings from…** does it once, after a review.
- **Cloud hosts:** Ramu hosts attached to the account and listed in the host switcher, with a web app to reach them.
- **Cloud VMs on demand:** create, start and stop a VM at a cloud provider from **Run on**, so a thread gets a machine without setting one up first. Today any VM reachable over SSH runs threads ([Run a thread on an SSH host or a VM](guide/remote-hosts.md#run-a-thread-on-an-ssh-host-or-a-vm)).
- **Codex call costs:** price Codex calls in cost-aware Auto once Codex reports cost; Ramu keeps no price table of its own, since published prices change and disagree.
- **Browser recording:** change videos on pull requests, if people ask for them; it needs a video encoder Ramu does not ship.
- **Unpacking messages in native code on the phone:** the phone decrypts and inflates what a host sends in JavaScript, on the thread that also answers taps. A thread of 6,000 events takes about 370 ms of it in the phone's engine on a Mac, and longer on a phone. It is split into pieces of 11 to 15 ms, so taps are answered in between, but the work still delays the thread itself. The phone systems' own ChaCha20-Poly1305 and inflate on a background thread would take nearly all of it away. It is medium to large work: native modules for iOS and Android with the JavaScript as fallback, the same test vectors, a security review, a new phone build and tests on real phones.
- **Certificate pinning:** only with a threat that HTTPS pairing and host-identity checks do not cover; it needs a native transport replacement.
- **Import from OpenClaw or Hermes:** a personal agent's memory, skills and routines, skipping keys and sign-ins and arriving with routines paused, if people ask.
- **The WhatsApp Business Cloud API** for a verified business number; it needs a Meta business account and message templates, so it waits until someone asks.
- **More channels** (Microsoft Teams, Signal, iMessage, email, Matrix) by demand, each a connector with **Chat** and the same allowlist.
- **Groups of routines** sharing a scope and a limit, if people ask.
- **Not planned unless people ask:** a full mobile editor, mobile provider sign-in, chunked large-file upload, a theme marketplace, plugin code inside Ramu and plugin hooks, automatic provider-file or credential sync, local grounding models and VMs for computer use, and vector retrieval for learning.
