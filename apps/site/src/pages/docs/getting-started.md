---
layout: ../../layouts/docs.astro
title: Getting started
description: Install Ramu on macOS, Windows or Linux, connect a coding agent and start your first thread.
---

# Getting started

Install Ramu on the computer where your agents should run. You also need one coding agent there, signed in with your own account: Claude Code, Codex, OpenCode, Cursor or Antigravity.

## 1. Install

- **macOS:** the DMG for [Apple silicon](/download/mac-arm64) or [Intel](/download/mac-x64), or `brew install --cask akalstack/tap/ramu`.
- **Windows:** the [setup program for x64](/download/windows-x64). It installs for your account without administrator rights.
- **Linux:** `curl -fsSL https://getramu.dev/install.sh | sh` picks Ramu's APT or DNF repository, the AUR or the AppImage. Single files are under [All downloads](/#download).

The desktop app updates itself. **Settings → About** shows the version and any update waiting. Package managers bring new releases with your other updates.

## 2. Connect an agent

A new profile opens a short setup:

1. **Sign in** finds the agent tools you have installed and picks the default agent for new threads.
2. **A second look** turns on a read-only review by another provider's model before a pull request opens.
3. **Access** picks how much agents may do without asking.
4. **While you're away** keeps work running when the window is closed, turns on notifications and pairs your phone.

## 3. Start a thread

Open a project folder, or clone one, then **New thread** (⌘N) and say what you want. **Choose for me** picks the project from your message, and **New project** asks what to build, sets it up and keeps going until the build and tests pass. Continue with [Threads](/docs/threads).

Full guides: [Install and update](https://github.com/akalstack/ramu/blob/main/docs/guide/install.md), [Providers](https://github.com/akalstack/ramu/blob/main/docs/guide/providers.md).
