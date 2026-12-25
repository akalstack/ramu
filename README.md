<p align="center">
  <img src="assets/icon.svg" alt="" width="96" />
</p>

<h1 align="center">Ramu</h1>

<h3 align="center">Tell Ramu. Your agents take it from there.</h3>

<p align="center">Say what you want and threads run in parallel across your repositories, on Claude Code, Codex and your other coding agents, on your own computers. Free and open source, on accounts you own.</p>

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

<p align="center">
  <img src="assets/readme.png" alt="Ramu's desktop app. One message about a small shop started three threads: two are finished with passing checks, one is working." width="900" />
</p>

Ramu runs **Claude Code, Codex, OpenCode, Grok Build and Antigravity** on the plans you already pay for.

- **One conversation, many agents.** Say what you want in a project. Ramu starts a thread for each job, in the right repository and on its own branch; they run side by side and report back. [Projects →](docs/guide/channels.md)
- **Limits don't stop you.** Rank your fallbacks. When one plan runs out, another picks up with the context, and hands the thread back when your first choice has room. [Fallback →](docs/guide/working-with-agents.md#usage-limits-and-fallback)
- **Pull requests looked after.** A thread opens the pull request when you ask, fixes failing checks until they are green and drafts replies to review comments for you to send, each with its own switch. You decide when to merge. [Pull request watch →](docs/guide/git-hosting.md#the-pull-request-watch)
- **From your phone or chat apps.** Answer, review and approve in the iPhone or Android app. From Telegram, Discord, Slack or WhatsApp, ask for work, answer questions and hear what needs you. [Mobile →](apps/mobile/README.md) · [Channels →](docs/guide/channels.md)

**No Ramu account needed** (signing in is optional and adds encrypted settings backups), and agents run on your own computer.

## Install

| Platform | Command or download |
| --- | --- |
| macOS (Homebrew) | `brew install --cask akalstack/tap/ramu` |
| macOS, Linux | `curl -fsSL https://getramu.dev/install.sh \| sh` ([read it first](scripts/install.sh)) |
| Windows (x64) | [`win32-x64-Ramu-Setup.exe`](https://github.com/akalstack/ramu/releases/latest/download/win32-x64-Ramu-Setup.exe) (not yet code-signed, so Windows asks before running it: **More info**, then **Run anyway**; [check the SHA-256](docs/guide/install.md#windows); winget once approved) |
| Server | `npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve` ([headless server](docs/guide/remote-hosts.md#headless-server)) |
| iPhone, iPad | [App Store](https://apps.apple.com/app/id6836786013) |
| Android | [Closed testing on Google Play](#android-closed-testing) |

The install script picks what suits your system (Homebrew, APT, DNF, the AUR or the AppImage) and checks every download before installing it. [Install and update](docs/guide/install.md) covers every channel, the Flatpak, updates and [verifying a download](docs/guide/install.md#verify-a-download).

<a id="android-closed-testing"></a>**Android** is in closed testing, so its store page opens only for testers:

1. Join the [akalstack-ramu Google Group](https://groups.google.com/g/akalstack-ramu) with the Google account on your phone.
2. Open [the testing page](https://play.google.com/apps/testing/com.akalstack.ramu) with that account and choose **Become a tester**.
3. Install [Ramu from Google Play](https://play.google.com/store/apps/details?id=com.akalstack.ramu). It can take a few minutes to appear.

## Get started

1. Open Ramu. **Getting started** finds the coding agents on your computer and signs you in to one: Claude Code, Codex, OpenCode, Grok Build or Antigravity.
2. Add a repository, or skip it and let an agent create one.
3. Start a project and say what you want.

New threads start in **Full access**, which runs commands without asking. Change it in **Settings → Permissions**, and read [what Ramu can reach](docs/security-model.md).

To add your phone, open the hosts list at the foot of the sidebar, choose **Connect a phone** and scan the code.

## Read more

- [Getting started](docs/guide/getting-started.md), step by step
- [Projects, threads and Needs you](docs/guide/needs-you.md)
- [The phone app](apps/mobile/README.md)
- [Models, fallback and access](docs/guide/working-with-agents.md)
- [Run agents on another computer or a server](docs/guide/remote-hosts.md)
- [Plugins and connectors](docs/guide/plugins.md)
- [Every guide](docs/README.md)

## Contributing

Fixes are welcome and reviewed first. Read [CONTRIBUTING.md](CONTRIBUTING.md) to build from source and send a change, [report a bug](https://github.com/akalstack/ramu/issues/new/choose), or report a vulnerability through [SECURITY.md](SECURITY.md). Planned work is in [the roadmap](docs/roadmap.md).

## Support Ramu

If Ramu saves you time, chip in through [GitHub Sponsors](https://github.com/sponsors/akalstack) or [Trakteer](https://trakteer.id/akalstack).

## Acknowledgments

- [T3 Code](https://github.com/pingdotgg/t3code) by Ping Labs and Theo, for client-host agent UX, the companion socket transport and workflow shortcuts.
- [VS Code](https://github.com/microsoft/vscode), for UI patterns and editor architecture.
- [Codex](https://github.com/openai/codex), for agent session and provider interaction patterns.

## License

[MIT](LICENSE). The license doesn't cover the Ramu name and logo; see [trademarks](TRADEMARKS.md). Third-party assets and provider trademarks keep their own licenses; see [provider assets](apps/web/src/assets/providers/README.md) and [branding](assets/branding/README.md).
