---
layout: ../../layouts/docs.astro
title: Getting started
description: Install Ramu on macOS, Windows or Linux, connect a coding agent and start your first project.
---

# Getting started

Install Ramu on the computer where your agents should run. You also need one coding agent there, signed in with your own account: Claude Code, Codex, OpenCode, Grok Build or Antigravity.

## 1. Install

- **macOS:** the DMG for [Apple silicon](/download/mac-arm64) or [Intel](/download/mac-x64), or `brew install --cask akalstack/tap/ramu`.
- **Windows:** the [setup program for x64](/download/windows-x64). It installs for your account without administrator rights. It isn't code-signed yet, so Windows asks before running it; each release lists SHA-256 checksums to compare.
- **Linux:** `curl -fsSL https://getramu.dev/install.sh | sh` adds Ramu's APT or DNF repository, or installs the AppImage where neither fits. On Arch with `yay` or `paru`, [choose the AppImage](https://github.com/akalstack/ramu/blob/main/docs/guide/install.md#linux) for now. Single files are under [All downloads](/#download).

The desktop app updates itself, and **Settings → About** shows the version and any update waiting. On Linux, APT and DNF bring new releases with your other updates.

## 2. Connect an agent

A new install opens **Getting started**, three steps that each can be skipped:

1. **Connect a provider** finds the agent tools you have installed and picks the default agent for new threads.
2. **Add repositories** lists the Git repositories you worked in lately; you can also open a folder or clone one.
3. **Start your first project**, where you talk and plan. It needs no repository. A thread does work in one repository and reports back to the project; with a repository added, you can start a thread here instead.

New threads start in **Full access**, which runs commands without asking. Change that in **Settings → Permissions**. To use Ramu from your phone, see [Phone](/docs/phone).

## 3. Start a thread

**New thread** (⌘N), then say what you want. **Choose for me** picks the repository from your message. Or say it in a **project** and Ramu starts the threads for you. To build something new, just ask: the agent makes the repository when it needs one. Continue with [Threads](/docs/threads).

Full guides: [Install and update](https://github.com/akalstack/ramu/blob/main/docs/guide/install.md), [Providers](https://github.com/akalstack/ramu/blob/main/docs/guide/providers.md).
