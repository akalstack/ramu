<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg" />
    <img src="assets/logo-light.svg" alt="Ramu" width="300" />
  </picture>
</p>

<h3 align="center">Tell Ramu. Your agents ship it.</h3>

<p align="center">One chat runs Claude Code, Codex and your other coding agents on your own computers. It picks the project, hands out the work, shows what really changed and tells you when something needs you, even from Telegram or WhatsApp. Free and open source, on accounts you own.</p>

<p align="center">
  <a href="https://github.com/akalstack/ramu/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-8b5cf6" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-alpha-b7a6f3" alt="Status: alpha" />
  <a href="https://github.com/sponsors/akalstack"><img src="https://img.shields.io/badge/sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor on GitHub" /></a>
  <a href="https://trakteer.id/akalstack"><img src="https://img.shields.io/badge/traktir-Trakteer-be1e2d" alt="Traktir di Trakteer" /></a>
</p>

<p align="center">
  <a href="https://github.com/akalstack/ramu/releases"><b>Download</b></a> ·
  <a href="https://getramu.dev"><b>Website</b></a> ·
  <a href="docs/README.md#guide"><b>Guide</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

---

Ramu opens on one chat. Say what you want there, and Ramu starts a thread in the right project with **Claude Code, Codex, OpenCode, Cursor or Antigravity**, on the plans you already pay for. One sidebar lists **Ramu**, **Work**, **Needs you**, **Pull requests**, **Issues**, **Routines** and **Docs**, then your topics; **Needs you** holds what waits on you. Each thread keeps its worktree, diff, terminal, undo and review, and when one plan runs out, the thread moves to the next with its context.

- **No Ramu account.** Signing in is optional: it adds encrypted settings backups and lets your devices find your hosts.
- **Nothing to host.** Agents run on your own computer.

Tell Ramu what you want, and review what changed. The defaults work as they are, and **Settings** has the rest.

## Install

**macOS** (Apple silicon and Intel), with [Homebrew](https://brew.sh):

```sh
brew install --cask akalstack/tap/ramu
```

**Linux** (x64 and arm64) and **macOS** without Homebrew:

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

**Windows** (x64): download [`win32-x64-Ramu-Setup.exe`](https://github.com/akalstack/ramu/releases/latest/download/win32-x64-Ramu-Setup.exe). It is early and not yet code-signed, so Windows asks before running it.

**Phone**: [App Store](https://apps.apple.com/app/id6836786013) for iPhone and iPad; Android is in [closed testing on Google Play](#android-closed-testing).

The install script picks what suits your system: Homebrew on a Mac that has it, Ramu's signed APT repository on Debian and Ubuntu, its DNF repository on Fedora and RHEL, the AUR on Arch, Flathub once it lists Ramu, and otherwise the AppImage. Anything it downloads itself is checked against the release's checksums, and on a Mac against Apple's signature and notarization, before it replaces your installed copy. Read it first at [scripts/install.sh](scripts/install.sh).

| Platform | Channel | Command | Updates |
| --- | --- | --- | --- |
| macOS | Homebrew | `brew install --cask akalstack/tap/ramu` | The app updates itself |
| macOS | DMG | [Apple silicon](https://getramu.dev/download/mac-arm64) · [Intel](https://getramu.dev/download/mac-x64) | The app updates itself |
| Debian, Ubuntu | APT repository | [Add the repository](docs/guide/install.md#linux), then `sudo apt install ramu` | `apt upgrade` |
| Fedora, RHEL | DNF repository | [Add the repository](docs/guide/install.md#linux), then `sudo dnf install ramu` | `dnf upgrade` |
| Arch | AUR (pending first upload) | `yay -S ramu-bin` | Your AUR helper |
| Any Linux | Flathub (pending review) | `flatpak install flathub dev.getramu.Ramu` | `flatpak update` |
| Any Linux | AppImage | [GitHub Releases](https://github.com/akalstack/ramu/releases/latest) | The app updates itself |
| Windows | winget (pending first approval) | `winget install Akalstack.Ramu` | `winget upgrade` |
| Windows | Setup program | [GitHub Releases](https://github.com/akalstack/ramu/releases/latest) | The app updates itself |
| Server | npm, Node.js 26 | `npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve` | [Headless server](docs/guide/remote-hosts.md#headless-server) |

The Flatpak runs in a sandbox that changes how agents reach your system's tools; [install and update](docs/guide/install.md) explains that, the repository signing key and every option.

### Get started

You need one coding agent on the computer: Claude Code, Codex, OpenCode, Cursor or Antigravity.

1. Open Ramu. Setup finds your agents and signs you in ([providers](docs/guide/providers.md)).
2. Say what you want in Ramu's chat, or open a project and start a thread yourself.
3. For the phone, open the hosts list at the foot of the sidebar on your computer, choose **Connect a phone** and scan the code with the phone's camera ([mobile guide](apps/mobile/README.md)).

<a id="android-closed-testing"></a>**Android** is in closed testing on Google Play, so its store page opens only for testers:

1. Join the [akalstack-ramu Google Group](https://groups.google.com/g/akalstack-ramu) with the Google account on your phone.
2. Open [the testing page](https://play.google.com/apps/testing/com.akalstack.ramu) with that account and choose **Become a tester**.
3. Install [Ramu from Google Play](https://play.google.com/store/apps/details?id=com.akalstack.ramu). It can take a few minutes to appear; updates then arrive as usual.

Ramu is in **beta**: a beta install follows beta and stable releases.

## Why Ramu

|  |  |
| --- | --- |
| 💬 **One chat, nothing to set up** | Say what you want in Ramu's chat, from the desktop, the phone, Telegram, Discord, Slack or WhatsApp. Ramu picks the project, starts the thread and tells you when it needs you. There are no agents to make, name or pick. [Chat, Threads and Needs you →](docs/guide/needs-you.md) |
| 🔁 **Usage limits don't stop you** | Rank your providers. When one runs out, the thread moves to the next with its context, and comes back when your first choice has room. If all are limited, Ramu waits and resumes, even after a restart. [Fallback →](docs/guide/working-with-agents.md#usage-limits-and-fallback) |
| 🔍 **See what really changed** | Every thread works in its own worktree with a recorded diff, undo and review. With **Review before pull requests** on, a read-only review on a second model checks the branch before the pull request opens. [Review →](docs/guide/working-with-agents.md#review-before-pull-requests) |
| 🎯 **Work that finishes itself** | For longer tasks the agent sets a goal and keeps going across turns and providers. Ramu calls it done only when the checks pass and the changes are really in the repo. [Goals →](docs/guide/goals.md) |

## What's inside

**💬 Chat, Threads and Needs you**

- **Ramu's chat** answers questions about your hosts, projects and threads, does quick chores in a `~/Ramu` folder with **Undo**, and starts threads for project changes.
- One sidebar holds **Search** (⌘K) across every host, then the places on ⌘1…⌘7: **Ramu** (the main chat), **Work** (every thread, grouped by what they need), **Needs you**, **Pull requests** (grouped by what they wait on), **Issues** from your connected trackers, **Routines** and **Docs**; then your topics and the threads Ramu looks after. Each place's list opens at the start of its page. The hosts footer at its foot has each host's status and plan usage, **Usage and limits** and **Connect a phone**.
- **Needs you** is one queue for approvals, questions, failures and what Ramu learned. A **morning brief** says what finished, what waits and what runs today, with no model call.
- Finished threads are cleaned up without asking: done, archived and deleted on a schedule, never while they hold unpushed changes.

**🤖 Agents that keep going**

- **Routines** run on a schedule, on events or both, with a monthly limit, and pause themselves when nobody reads their results. A routine can also be a plain reminder, sent with no model call.
- Threads, queued messages and long commands keep running after you close the window, and a routine moves to a standby host when its own goes offline.
- Threads start threads on any provider's model with `thread_start`, including read-only reviews, and ask running threads questions with `thread_message`. Each provider's own sub-agents show in the thread.
- Memory, preferences, skills and lessons are shared across providers. Agents can search old threads for past fixes.
- **Usage and limits** shows every login's limits and reset times, across providers and hosts, closest to a limit first.

**📄 Artifacts you keep**

- Agents make **Pages** (apps, charts, decks, dashboards, mockups) and **Docs** (reports and notes with diagrams), in Ramu's chat or any thread.
- Find them in **Docs**, edit them in place, open them on your phone, and export to Word, PDF or HTML. [Artifacts →](docs/guide/artifacts.md)

**🛠️ A full workspace**

- Monaco editor, split terminals, recorded diffs, inline review comments and selective undo.
- Git branches, staging, stashes, sync and worktrees, across several repos in one folder.
- GitHub, GitLab, Bitbucket and Azure DevOps: start from an issue, open a pull request, hand failing checks back to an agent.
- Built-in browser, computer use, and iOS Simulator and Android emulator testing, all watchable and stoppable. **Float** keeps a small live view on screen while you work elsewhere.
- **Access modes** from asking first to Full access, which still asks before a force-push, `git reset --hard` or deleting outside the project. Agents ask for tokens and passwords in a masked card and get a file path, never the value.
- **Identities:** work and personal accounts (Git author, provider logins) picked per project, so nothing is switched by hand. [Identities →](docs/guide/identities.md)
- Ask an agent to change a setting: it shows the old and new value, and you apply or undo it.
- Themes, English and Bahasa Indonesia.

**🌐 Plugins, connectors, channels and shipping**

- [Plugins](docs/guide/plugins.md) add a service in one install from Ramu's plugin index or another: its skills, MCP servers, CLI and credential, for every provider. Browse them at [getramu.dev/plugins](https://getramu.dev/plugins).
- [Connectors](docs/guide/connectors.md) are what Ramu signs in to: Jira, Linear, Google and Microsoft built in, and MCP servers, with each tool set to **Ask**, **Allow** or **Off**.
- [Channels](docs/guide/channels.md) reach Ramu's chat from Telegram, Discord, Slack or WhatsApp, with an allowlist of who may ask.
- Agents deploy to your own Vercel, Netlify, Railway, Cloudflare or Fly.io account with the platform's CLI or plugin. Production always waits for your OK, and migrations run first. [Deploying →](docs/guide/deploy.md)
- **Set up CI** in one pull request. After a push, the thread hears how its checks went (GitHub and GitLab).

**📱 Anywhere**

- **Phone app** for iOS and Android with tabs for **Ramu**, **Work** (threads, routines, issues, pull requests and artifacts), **Needs you** and **Settings**, plus review, Git, terminals and push notifications. On the [App Store](https://apps.apple.com/app/id6836786013), in [closed testing on Google Play](#android-closed-testing), or [build it from source](apps/mobile/README.md).
- **Several hosts** from one desktop: every host runs its own chat, and a thread continues on another machine.
- **Your network:** LAN, Tailscale, NetBird, SSH or your own tunnel. [Remote hosts →](docs/guide/remote-hosts.md)
- **Headless server** and a `ramu` CLI for servers and terminals.

> Some features depend on the provider. Agents run on your computer, and Ramu can keep it awake while they work (macOS and Linux). Crash reports are off by default and never leave your computer ([diagnostics](docs/guide/diagnostics.md)).

Every feature has a page in the [guide](docs/README.md#guide).

## Verify a download

Each release has a `SHA256SUMS-<platform>-<arch>.txt` file. Put it next to the download and run `shasum -a 256 --check --ignore-missing SHA256SUMS-darwin-arm64.txt` (macOS) or `sha256sum --check --ignore-missing SHA256SUMS-linux-x64.txt` (Linux). On a Mac, `spctl --assess --type execute --verbose /Applications/Ramu.app` should say `source=Notarized Developer ID` ([more](docs/guide/install.md#verify-a-download)).

## Run from source

You need Git, Node.js 26 LTS and pnpm 12.21.0. Native modules may also need Python 3 and a C/C++ toolchain (Xcode Command Line Tools on macOS, `build-essential` on Debian/Ubuntu).

```sh
git clone https://github.com/akalstack/ramu.git
cd ramu
npm install --global pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

## Development

Built with Electron, React, React Native and TypeScript. Start with the [architecture](docs/contributing/architecture.md).

| Command                   | What it does                                                          |
| ------------------------- | --------------------------------------------------------------------- |
| `pnpm dev`                | Start with hot reload                                                 |
| `pnpm check`              | Format, lint, type-check, test and build                              |
| `pnpm test:desktop-smoke` | Desktop startup check with simulated providers                        |
| `pnpm make`               | Build installers for this platform                                    |
| `pnpm server serve`       | Run the workspace server without the desktop app (after `pnpm build`) |

> [!NOTE]
> **Ramu is in a stability push.** Fixes are reviewed first: bugs, crashes, slowness, tests, docs and translations. See [CONTRIBUTING.md](CONTRIBUTING.md).

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- [Report a bug](https://github.com/akalstack/ramu/issues/new/choose).
- Report vulnerabilities through [SECURITY.md](SECURITY.md).
- Planned work lives in [the roadmap](docs/roadmap.md).

## Support Ramu

If Ramu saves you time, chip in through [GitHub Sponsors](https://github.com/sponsors/akalstack) or [Trakteer](https://trakteer.id/akalstack).

## Acknowledgments

- [T3 Code](https://github.com/pingdotgg/t3code) by Ping Labs and Theo, for client-host agent UX, the companion socket transport and workflow shortcuts.
- [VS Code](https://github.com/microsoft/vscode), for UI patterns and editor architecture.
- [Codex](https://github.com/openai/codex), for agent session and provider interaction patterns.

## License

[MIT](LICENSE). The license doesn't cover the Ramu name and logo; see [trademarks](TRADEMARKS.md). Third-party assets and provider trademarks keep their own licenses; see [provider assets](apps/web/src/assets/providers/README.md) and [branding](assets/branding/README.md).
