<p align="center">
  <img src="assets/icon.svg" alt="" width="96" />
</p>

<h1 align="center">Ramu</h1>

<h3 align="center">Tell Ramu. Your agents take it from there.</h3>

<p align="center">One message starts a thread for each job, on the coding agents you already use and your own computers. Free and open source.</p>

<p align="center">
  <a href="https://github.com/akalstack/ramu/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-8b5cf6" alt="License: MIT" /></a>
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
  <a href="https://getramu.dev">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="assets/readme-light.webp" />
      <img src="assets/readme-dark.webp" alt="Ramu on a computer and a phone, showing the same project. One message started three threads: one is working, one is finished with its pull request open, and one asks what people should get for paying yearly. The project's summary is open beside them." width="900" />
    </picture>
  </a>
</p>

Ramu runs **Claude Code, Codex, OpenCode, Grok Build and Antigravity** on the plans you already pay for.

- **One message, many threads.** Each job gets its own agent, repository and branch. They run side by side and report back. [Projects →](docs/guide/needs-you.md)
- **Limits don't stop you.** Rank your fallbacks. When one plan runs out, another picks up with the conversation, and hands the thread back when your first choice has room. [Fallback →](docs/guide/working-with-agents.md#usage-limits-and-fallback)
- **Pull requests looked after.** Its thread fixes failing checks and drafts replies to review comments, each with its own switch. You decide when to merge. [Pull request watch →](docs/guide/git-hosting.md#the-pull-request-watch)
- **Set up a tool once. Every agent has it.** MCP servers (tools your agents can use), skills and plugins are in one list, for all your computers. Keys and sign-ins stay on each computer. [All hosts →](docs/guide/connectors.md#all-hosts-at-once)
- **Tell one agent. The others know.** Agents share their notes across threads, and save what a job taught them as a skill. You can undo both. [Memory →](docs/guide/memory-and-learning.md)
- **From your phone or chat apps.** Answer, review and approve in the iPhone or Android app, or message Ramu on Telegram, Discord, Slack or WhatsApp. [Mobile →](apps/mobile/README.md) · [Channels →](docs/guide/channels.md)

**No Ramu account needed.** Signing in is optional: it backs up your settings, encrypted, and lets your devices reach your computers from anywhere.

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
