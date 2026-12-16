---
layout: ../../layouts/docs.astro
title: Chats and threads
description: How Ramu chats and threads work - one task, one agent, its own branch - and how to follow, steer and review them.
---

# Chats and threads

A thread is one piece of work: your message, the agent working on it, and everything it changed. Run as many as you like, each on any provider you've signed in to.

A **chat** is where you tell Ramu what you want without picking a project first. It answers small questions itself and starts a thread for each job, in the right project, then reports back. The sidebar lists **Chats** and **Threads** separately; drag to reorder, and pin the ones you return to. A chat's **Explorer** shows **Projects in this chat**, and every thread and chat has a **Scratchpad** folder outside the project for notes and drafts.

## Starting one

**New thread** (⌘N) opens a message box with the project's defaults and pickers for the model, effort, access and checkout. A thread can work in the **Current checkout** or in a **new isolated worktree** on its own branch, so threads don't step on each other.

Longer work gets a **goal**: the agent keeps going across turns, and the goal counts as done only when the agent reports the checks it ran and none failed.

## While it works

- **Messages while it works:** send more to steer it, or queue them for the next turn.
- **Questions and approvals** come as cards in the thread and in **Needs you**, and on your phone.
- **Usage limits:** rank fallbacks in **Settings → Models**. When one plan runs out, the thread moves to the next with its context and comes back later.
- **Several logins:** with more than one login for a provider, each thread shows which one it uses, and you can change the model, effort and login for a chat and its threads together.
- **Helpers:** an agent can start other threads, on other providers or hosts, and hands their work back to you.

## Reviewing

Every turn's changes are recorded. Open **Changes** to read the diff file by file and tick **Viewed**, comment inline to steer the agent, or undo the files you don't want. When the work is ready, the thread opens a pull request where its project's **Finished work** setting says so (the default with a signed-in remote), or you ask for one; it merges only when you say, in chat or with **Merge** on its report card. The thread then watches the pull request: **Fix checks until green** and **Address review comments** each have their own switch. A thread with several pull requests shows a **+N** count.

Full guides: [Agents](https://github.com/akalstack/ramu/blob/main/docs/guide/working-with-agents.md), [Needs you](https://github.com/akalstack/ramu/blob/main/docs/guide/needs-you.md), [Goals](https://github.com/akalstack/ramu/blob/main/docs/guide/goals.md), [Pull requests](https://github.com/akalstack/ramu/blob/main/docs/guide/git-hosting.md).
