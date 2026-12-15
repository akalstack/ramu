---
layout: ../../layouts/docs.astro
title: Threads
description: How Ramu threads work - one task, one agent, its own branch - and how to follow, steer and review them.
---

# Threads

A thread is one piece of work: your message, the agent working on it, and everything it changed. Run as many as you like, each on any provider you've signed in to.

## Starting one

**New thread** (⌘N) opens a message box with the project's defaults and pickers for the model, effort, access and checkout. A thread can work in the project's folder or in a **new isolated worktree** on its own branch, so threads don't step on each other.

Longer work gets a **goal**: the agent keeps going across turns, and the goal counts as done only when the agent reports the checks it ran and none failed.

## While it works

- **Messages while it works:** send more to steer it, or queue them for the next turn.
- **Questions and approvals** come as cards in the thread and in **Needs you**, and on your phone.
- **Usage limits:** rank fallbacks in **Settings → Models**. When one plan runs out, the thread moves to the next with its context and comes back later.
- **Helpers:** an agent can start other threads, on other providers or hosts, and hands their work back to you.

## Reviewing

Every turn's changes are recorded. Open **Changes** to read the diff file by file and tick **Viewed**, comment inline to steer the agent, or undo the files you don't want. When the work is ready, ask the agent to push it or open a pull request. The thread then watches the pull request: **Fix checks until green** and **Address review comments** each have their own switch.

Full guides: [Agents](https://github.com/akalstack/ramu/blob/main/docs/guide/working-with-agents.md), [Needs you](https://github.com/akalstack/ramu/blob/main/docs/guide/needs-you.md), [Goals](https://github.com/akalstack/ramu/blob/main/docs/guide/goals.md), [Pull requests](https://github.com/akalstack/ramu/blob/main/docs/guide/git-hosting.md).
