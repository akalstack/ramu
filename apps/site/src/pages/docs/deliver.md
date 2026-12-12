---
layout: ../../layouts/docs.astro
title: Deliver
description: Deliver takes a thread's finished work to a pull request, or lands it on main after the checks pass.
---

# Deliver

**Deliver** in a thread's header takes finished work where the project wants it. Nothing is merged or pushed unless you choose Deliver, ask an agent to, or set the project to ship every finished thread.

## Where it goes

The project's `deliver.mode` in `ramu.json` decides:

- **`pr`** (default): the agent opens a pull request on GitHub, GitLab, Bitbucket or Azure DevOps.
- **`merge`**: lands the work on main on this computer.
- **`push`**: lands it and pushes.

## Landing on main

Each repository has one **lander**. A ready thread runs the project's quick check and its own tests, then joins the line. The lander merges every waiting branch onto main and runs the full checks once for the batch:

- **Passes:** main moves forward, and each thread says **Landed on main as** its commit.
- **Fails:** Ramu finds the branch at fault and sends it back to its thread with the end of the log. The others still land.
- **A real conflict** goes back to the thread that owns it, with the files.

A repository without any checks asks first: **Set up checks** reads its build files and CI and proposes the commands, or you can deliver without them.

Full guide: [Deliver](https://github.com/akalstack/ramu/blob/main/docs/guide/git-hosting.md#deliver).
