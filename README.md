<p align="center">
  <img src="assets/icon.svg" alt="" width="96" />
</p>

<h1 align="center">Ramu</h1>

<h3 align="center">Tell Ramu. Your agents ship it.</h3>

<p align="center">Run Claude Code, Codex and your other coding agents on your own computers, in threads that pick the project, show what really changed and tell you when something needs you, even from your phone, Telegram or WhatsApp. Free and open source, on accounts you own.</p>

<p align="center">
  <a href="https://github.com/akalstack/ramu/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-8b5cf6" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-beta-b7a6f3" alt="Status: beta" />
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

Start a thread and say what you want. Ramu runs it in the right project with **Claude Code, Codex, OpenCode, Cursor or Antigravity**, on the plans you already pay for. Each thread keeps its own worktree, diff, terminal, undo and review, and any thread can start and manage other threads for you. When one plan runs out, the thread moves to the next with its context.

- **No Ramu account needed.** Signing in is optional and adds encrypted settings backups.
- **Nothing to host.** Agents run on your own computer.

## Install

| Platform | Command or download |
| --- | --- |
| macOS (Homebrew) | `brew install --cask akalstack/tap/ramu` |
| macOS, Linux | `curl -fsSL https://getramu.dev/install.sh \| sh` ([read it first](scripts/install.sh)) |
| Windows (x64) | [`win32-x64-Ramu-Setup.exe`](https://github.com/akalstack/ramu/releases/latest/download/win32-x64-Ramu-Setup.exe) (not yet code-signed, so Windows asks before running it: **More info**, then **Run anyway**; [check the SHA-256](docs/guide/install.md#windows)) |
| Server | `npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve` ([headless server](docs/guide/remote-hosts.md#headless-server)) |
| iPhone, iPad | [App Store](https://apps.apple.com/app/id6836786013) |
| Android | [Closed testing on Google Play](#android-closed-testing) |

The install script picks what suits your system (Homebrew, APT, DNF, the AUR or the AppImage) and checks every download before installing it. [Install and update](docs/guide/install.md) covers every channel, the Flatpak, updates and [verifying a download](docs/guide/install.md#verify-a-download).

<a id="android-closed-testing"></a>**Android** is in closed testing, so its store page opens only for testers:

1. Join the [akalstack-ramu Google Group](https://groups.google.com/g/akalstack-ramu) with the Google account on your phone.
2. Open [the testing page](https://play.google.com/apps/testing/com.akalstack.ramu) with that account and choose **Become a tester**.
3. Install [Ramu from Google Play](https://play.google.com/store/apps/details?id=com.akalstack.ramu). It can take a few minutes to appear.

## Get started

You need one coding agent installed: Claude Code, Codex, OpenCode, Cursor or Antigravity.

1. Open Ramu. Setup finds your agents and signs you in ([providers](docs/guide/providers.md)).
2. Start a thread and say what you want, in a project or with **Auto** picking one.
3. To add your phone, open the hosts list at the foot of the sidebar, choose **Connect a phone** and scan the code ([mobile app](apps/mobile/README.md)).

## What you get

- **Threads and Needs you:** one sidebar for **Threads**, **Needs you**, **Pull requests**, **Issues**, **Routines** and **Docs**, with ⌘K search across every host. **Needs you** is one queue for approvals, questions and failures. [Threads →](docs/guide/needs-you.md)
- **Usage limits don't stop you:** rank your providers; when one runs out, the thread moves to the next and comes back later. [Fallback →](docs/guide/working-with-agents.md#usage-limits-and-fallback)
- **See what really changed:** recorded diffs, inline review, selective undo, and an optional second-model review before a pull request opens. [Review →](docs/guide/working-with-agents.md#review-before-pull-requests)
- **Work that finishes itself:** goals keep a thread going across turns until the checks pass. [Goals →](docs/guide/goals.md)
- **Background work:** threads, terminals and scheduled routines keep running with the window closed. [Background work →](docs/guide/background-work.md)
- **A full workspace:** editor, split terminals, Git, and GitHub, GitLab, Bitbucket or Azure DevOps pull requests. [Git hosting →](docs/guide/git-hosting.md)
- **Agents that can see:** built-in browser, computer use, and iOS Simulator and Android emulator testing, all watchable and stoppable. [Browser and computer →](docs/guide/browser-and-computer.md)
- **Safe by default:** access modes from asking first to full access, which still asks before a force-push or deleting outside the project. Secrets go through a masked card, never the chat. [Security model →](docs/security-model.md)
- **Connectors and channels:** Jira, Linear, Google, Microsoft and MCP servers; reach Ramu from Telegram, Discord, Slack or WhatsApp. [Connectors →](docs/guide/connectors.md) · [Channels →](docs/guide/channels.md)
- **Artifacts and deploys:** agents make pages and docs you keep, and deploy to your own hosting account, asking before production. [Artifacts →](docs/guide/artifacts.md) · [Deploying →](docs/guide/deploy.md)
- **Anywhere:** phone app, several hosts from one desktop over LAN, Tailscale, SSH or your own tunnel, and a `ramu` CLI. [Remote hosts →](docs/guide/remote-hosts.md)

Some features depend on the provider. Crash reports are off by default and never leave your computer ([diagnostics](docs/guide/diagnostics.md)). Every feature has a page in the [guide](docs/README.md#guide).

## Contributing

Ramu is in a stability push: fixes are reviewed first (bugs, crashes, slowness, tests, docs and translations). Read [CONTRIBUTING.md](CONTRIBUTING.md) to build from source and send a change, [report a bug](https://github.com/akalstack/ramu/issues/new/choose), or report a vulnerability through [SECURITY.md](SECURITY.md). Planned work is in [the roadmap](docs/roadmap.md).

## Support Ramu

If Ramu saves you time, chip in through [GitHub Sponsors](https://github.com/sponsors/akalstack) or [Trakteer](https://trakteer.id/akalstack).

## Acknowledgments

- [T3 Code](https://github.com/pingdotgg/t3code) by Ping Labs and Theo, for client-host agent UX, the companion socket transport and workflow shortcuts.
- [VS Code](https://github.com/microsoft/vscode), for UI patterns and editor architecture.
- [Codex](https://github.com/openai/codex), for agent session and provider interaction patterns.

## License

[MIT](LICENSE). The license doesn't cover the Ramu name and logo; see [trademarks](TRADEMARKS.md). Third-party assets and provider trademarks keep their own licenses; see [provider assets](apps/web/src/assets/providers/README.md) and [branding](assets/branding/README.md).
