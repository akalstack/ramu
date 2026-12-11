# Goals

A goal keeps a thread working toward an objective across turns, even when the provider changes. Goals belong to threads: a [chat](channels.md) takes none. Ask a chat for a goal, or send it `/goal`, and it starts a thread with that goal and leaves itself a [follow-up](working-with-agents.md#follow-ups) for when the thread reports. A chat that already had a goal keeps it until it is completed or cleared.

```text
/goal Implement login and test authentication
/goal pause
/goal resume
/goal clear
```

The goal bar has **Pause goal** (or **Resume goal**), **Clear goal**, **Turn limit for this goal**, the [verification command](#verification-command) and the [quick check](#quick-check-after-each-turn). **Stop** interrupts the turn and pauses the goal. A met goal shows in the transcript as **Goal completed**.

## Settings

In **Settings → What Ramu can do**:

- **Automatic goals** (on): agents create goals for work that needs more turns. Turn it off to set goals yourself with `/goal`.
- **Maximum continuation turns** (10): 1 to 1000, or unlimited. Your own messages don't count. At the limit the goal stops, with **Continue for N more turns** and **Raise limit** for that goal.
- **Goals use each provider’s own /goal when it has one** (on): see [Provider goal loops](#provider-goal-loops). Each provider can be set to **Same as above**, **On** or **Off**.

## Provider goal loops

Codex, Claude Code (2.1.139 or later) and OpenCode (2.2.5 or later) have their own `/goal` loop. With the setting on, Ramu hands an active goal to that loop after its first turn. Cursor's loop is off unless you turn on **Cursor’s own /goal**. Antigravity has none, so Ramu's loop drives it. An older provider version, a refused goal or the setting turned off keeps the goal on Ramu's loop. The goal bar says which loop drives it, such as **Driven by Codex’s own /goal** or **Driven by Ramu**.

Ramu stays in charge either way:

- Each provider round counts against the turn limit, and the quick check still runs after each round.
- When the provider says the goal is met, Ramu runs the verification command and checks the evidence. A failure goes back to the agent once; a second failure stops the goal and waits for you.
- **Pause goal**, **Stop**, **Clear goal**, deleting the thread or an agent crash clears the provider's copy, so it never works on its own. **Resume** hands it over again.
- Switching provider moves the goal to the new provider's loop, or to Ramu's.

## Goals on started threads

When you ask for work with a checkable finish line, such as "the billing tests pass", the started thread gets it as its goal and reports back once. Ramu checks it with the project's `test` or `build` command from the `ramu.json` on the default branch, never the thread's own copy. With no such command, the goal has no check. With **Automatic goals** off, the thread starts without a goal.

A thread waiting on threads it started acts on their reports with [follow-ups](working-with-agents.md#follow-ups), and takes no turns while it waits.

## Verification command

A command Ramu runs when the agent says it's done. Only you can set it: `/goal` from another agent, a paired host or a terminal is sent as plain text.

```text
/goal Login works and tests pass
verify: pnpm --filter @ramu/server test
```

`/goal verify: <command>` changes it and `/goal verify: off` removes it. A pass completes the goal. A failure sends the output back to the agent once.

## Quick check after each turn

A project can name a cheap check, such as `pnpm typecheck`, as `stack.quickCheck` in its [`ramu.json`](configuration.md#repository-settings). While a goal is active, Ramu runs it after each turn that changed files, so breakage shows early:

- It runs in the thread's folder for up to three minutes. Your message, a newer turn, **Pause goal** or **Stop** cancels it.
- On a heavily loaded host it is skipped until the next turn.
- A failure never stops the goal: the end of its output goes to the agent as a note. A pass adds nothing.
- The goal bar shows the latest result, such as **Quick check: Passed · 2m**. **Turn off** in the goal's details stops it for that goal.

Ramu reads the command from the `ramu.json` on the default branch, so an agent can't swap it.

## How completion is checked

The agent must report the checks it ran and the files it changed, and Ramu compares those with the repository. Missing checks, a failed check or an unreported change rejects the claim.

Two continuations in a row that change nothing stop the goal as **No progress**. A continuation that ends without a tool call shows the goal as **Waiting**: it starts no paid turn until your message, a report from a started thread, a finished background command or an answer wakes it.

## Paused or blocked

- **Goal paused:** you paused it. It never resumes by itself and stays out of **Needs you**.
- **Limit reached · resumes …:** a provider limit. The goal continues at the reset unless auto-resume is off.
- **Connection lost:** the connection to the provider dropped (the network went, the Mac woke up, the service was briefly down). The goal waits and tries again by itself, every few minutes at most, whatever auto-resume says, even after a restart.
- **Goal blocked:** the agent needs an answer or an outside change. It waits in **Needs you** with the reason and a reply box; your reply resumes the goal. A goal at its turn limit waits there too, with **Continue** and **Mark done**.
