<p align="center">
  <img src="assets/icon.svg" alt="" width="96" />
</p>

<h1 align="center">Ramu</h1>

<h3 align="center">Tell Ramu. Your agents take it from there.</h3>

<p align="center">Say what you want and threads run in parallel across your projects, on Claude Code, Codex and your other coding agents, on your own computers. Free and open source, on accounts you own.</p>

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

Ramu runs **Claude Code, Codex, OpenCode, Cursor and Antigravity** on the plans you already pay for.

- **One chat, many agents.** Say what you want in a chat. Ramu starts a thread for each job, in the right project and on its own branch; they run side by side and report back. [Chats →](docs/guide/channels.md)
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

You need one coding agent installed: Claude Code, Codex, OpenCode, Cursor or Antigravity.

1. Open Ramu. Setup finds your agents and signs you in ([providers](docs/guide/providers.md)).
2. Start a chat or a thread and say what you want, in a project or with **Choose for me** picking one.
3. To add your phone, open the hosts list at the foot of the sidebar, choose **Connect a phone** and scan the code ([mobile app](apps/mobile/README.md)).

## What you get

**Work and review**

- **Chats, threads and Needs you:** one sidebar holds your chats and threads (each thread with its own agent, worktree, diff and terminal) and the rows for **Needs you**, **Pull requests** and **Issues**, with **Routines** and **Artifacts** under More, with ⌘K search across every host. **Needs you** is one queue for the questions and approvals waiting on you. [Needs you →](docs/guide/needs-you.md)
- **Review file by file:** tick **Viewed** and move on, shared between desktop and phone; comment on lines; optionally have a second model check each branch before its pull request opens. [Review →](docs/guide/background-work.md#reviews-and-undo)
- **Undo:** reverse a turn's changes, or only the files you pick, after previewing them. [Undo →](docs/guide/background-work.md#reviews-and-undo)
- **Goals:** longer work keeps going on the provider’s own goal mode until it says the goal is met. [Goals →](docs/guide/goals.md)
- **Background work:** threads, terminals and scheduled routines keep running with the window closed. [Background work →](docs/guide/background-work.md)

**Your setup**

- **Identities and logins:** work and personal Git authors and accounts follow each project and are checked before Ramu pushes or merges. With several logins, each thread shows which one it uses, and a chat and its threads can switch model, effort and login together. [Identities →](docs/guide/identities.md)
- **Plan usage:** every login's limits and reset times across your computers, grouped by plan. [Usage →](docs/guide/providers.md#usage)
- **Customize:** connectors (Jira, Linear, Google and Microsoft built in), MCP servers, skills and signed plugins in one place. [Plugins →](docs/guide/plugins.md) · [Connectors →](docs/guide/connectors.md)
- **Approvals you set:** from asking before edits to Full access. New threads start in Full access, which runs commands without asking; pick Auto or Ask before edits for work you don't trust. Secrets agents ask for go through a masked card, not the chat. [Security model →](docs/security-model.md)

**Beyond the window**

- **A full workspace:** editor, split terminals, Git, and GitHub, GitLab, Bitbucket or Azure DevOps pull requests. [Git hosting →](docs/guide/git-hosting.md)
- **Agents that can see:** built-in browser, computer use, and iOS Simulator and Android emulator testing, all watchable and stoppable. [Browser and computer →](docs/guide/browser-and-computer.md)
- **Artifacts and deploys:** agents make apps and reports you keep, and deploy to your own hosting account. Outside Full access, production asks first. [Artifacts →](docs/guide/artifacts.md) · [Deploying →](docs/guide/deploy.md)
- **Scripts, agents and editors:** `ramu -p` for one prompt from a shell, `ramu mcp serve` for other agents, `ramu acp` for editors such as Zed. [Guide →](docs/guide/agents-and-editors.md)
- **Any computer:** several hosts from one desktop over LAN, Tailscale, SSH or your own tunnel, or headless on a server; desktop and phone connections are encrypted to the host's own key. [Remote hosts →](docs/guide/remote-hosts.md)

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
