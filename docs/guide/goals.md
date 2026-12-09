# Goals

A goal keeps a thread working toward an objective across turns, even when the provider changes.

```text
/goal Implement login and test authentication
/goal pause
/goal resume
/goal clear
```

The goal bar has **Pause goal** (**Resume goal** once paused), **Clear goal**, **Turn limit for this goal**, the goal's [verification command](#verification-command) and its [quick check](#quick-check-after-each-turn). **Stop** interrupts the current turn and pauses the goal. A met goal stays in the transcript as **Goal completed**.

## Settings

**Settings → What Ramu can do**:

- **Automatic goals** (on): agents create goals for work that needs more turns. Turn it off to use `/goal` yourself.
- **Maximum continuation turns** (10): 1 to 1000, or unlimited. Your own messages don't count. A goal that reaches it stops, and a notice above the message box says so, with **Continue for N more turns** and **Raise limit** for that goal alone.
- **Goals use each provider’s own /goal when it has one** (on): see [Provider goal loops](#provider-goal-loops). Below it, **Codex’s own /goal**, **Claude Code’s own /goal**, **OpenCode’s own /goal** and **Cursor’s own /goal** each choose **Same as above**, **On** or **Off** for that provider alone.

## Provider goal loops

Codex, Claude Code (2.1.139 or later) and OpenCode (2.2.5 or later) have their own `/goal` loop. With the setting on, Ramu hands an active goal to that loop after its own first turn, and the provider keeps the thread working instead of Ramu's continuations:

- **Codex** gets the goal through its app server (`thread/goal/set`). It holds the goal paused while Ramu's first turn runs, then sets it active.
- **Claude Code** gets `/goal <condition>`. The condition includes the goal's verification command and how many rounds are left.
- **OpenCode** gets `/goal <objective>`, and Ramu reads the goal back from its goal plugin.
- **Cursor**'s loop is off unless you turn on **Cursor’s own /goal**. Antigravity has no loop of its own, so Ramu's loop always drives there.

An older release, a provider that refuses the goal, or the setting turned off leaves the goal on Ramu's own loop. The goal bar, on desktop and in the phone's goal sheet, says which loop drives the goal: **Driven by Codex’s own /goal** or **Driven by Ramu**. It also shows the tokens and time the provider counted, and the provider's last reason.

Ramu keeps the goal either way:

- Each round of the provider's loop counts against the turn limit. At the limit, Ramu takes the goal back and stops the round under way.
- Ramu still runs the quick check after each round. Two rounds in a row that change nothing stop the goal as **No progress**.
- When the provider says the goal is met, Ramu runs the [verification command](#verification-command) and checks the agent's evidence. A failure goes to the agent in one turn of Ramu's own, and then the goal goes back to the provider's loop once. If the checks fail a second time, the goal stops and waits for you.
- **Pause goal**, **Stop**, **Clear goal**, deleting the thread, and a crashed or restarted agent all clear the provider's copy, so it never works on its own. Ramu's goal keeps its state. **Resume** hands it over again.
- When the thread switches provider, the goal goes to the new provider's loop, or to Ramu's when that provider has none.
- If the provider pauses its own goal, Ramu stops the goal with the provider's reason. If the provider runs a goal Ramu did not give it, Ramu clears that goal and pauses this one.

## Goals on started threads

When you ask a thread for work with a finish line that can be checked, such as "the billing tests pass", the thread it starts gets that finish line as its goal. It keeps working toward it on its own and reports back once. Ramu checks it with the project's own `test` or `build` command from the `ramu.json` committed on the default branch, never the copy in the thread's checkout. If the project names no such command, the goal has no check. The thread's card in the starting thread shows the goal, its state and whether the check passed. If **Automatic goals** is off, the thread starts without a goal.

A thread that waits on the threads it started acts on their reports with [follow-ups](working-with-agents.md#follow-ups); while it waits, its own goal takes no turns.

## Verification command

Give a goal a command Ramu runs when the agent says it's done. Only you can set it: `/goal` in a message from another agent, a paired host or a terminal is sent as plain text.

```text
/goal Login works and tests pass
verify: pnpm --filter @ramu/server test
```

`/goal verify: <command>` changes it and `/goal verify: off` removes it. A pass completes the goal. A failure sends the output back to the agent once.

## Quick check after each turn

A project can name a cheap check, such as `pnpm typecheck` or a lint of changed files, as `stack.quickCheck` in its [`ramu.json`](configuration.md#repository-settings). While a goal is active, Ramu runs it after each turn that changed files (a new commit or a different uncommitted diff), so breakage shows up early instead of at the end:

- It runs in the thread's folder for up to three minutes, one at a time per thread. The next continuation waits for it; a message from you starts your turn at once and cancels the check, as does a newer turn, **Pause goal** or **Stop**.
- When the host is under heavy load (low memory, a saturated processor, or more work than cores), Ramu leaves it out rather than piling on, and runs it after the next turn.
- A failure never stops the goal. The end of its output, with credentials removed, goes to the agent with the next continuation as a note, marked as command output rather than instructions. A pass adds nothing to the thread.
- The goal bar and the thread's card in the thread that started it show the latest result in one quiet line, such as **Quick check: Passed · 2m**. **Turn off** in the goal's details stops it for that goal; **Turn on** brings it back. A thread can also start another thread with it off.

Ramu reads the command from the `ramu.json` committed on the default branch before every run, never the copy in the thread's checkout, so an agent can't swap it for something else. A project without one has no quick check. The full [verification command](#verification-command) or `test`/`build` check still runs only when the agent says the goal is done.

## How completion is checked

The agent must report the checks it ran and the files it changed, and Ramu compares those files with the repository. Missing checks, a failed check or an unreported change rejects the claim, and the agent keeps working.

When two continuations in a row change nothing, the goal stops as **No progress** instead of spending the remaining turns. A message from you or **Resume** starts it again.

## Paused or waiting

**Goal paused** means you paused it. It never resumes by itself, and since it waits on your own choice it stays out of **Needs you**: the thread's header offers **Resume goal**. A pause you undo within two minutes, before the agent does anything, leaves no line in the thread, and a goal you reword before work starts shows once as **Goal set** with its final wording. **Limit reached · resumes …** means a provider limit. The goal continues at the reset, unless auto-resume is off.

**Goal blocked** means the agent, or the provider's own `/goal` loop, stopped because it needs an answer or an outside change, or Ramu stopped a loop that misbehaved. It waits in **Needs you** with the reason and a reply box, and the header offers **Reply**: your message goes to the thread and resumes the goal. A goal **at its turn limit** waits there too, with **Continue**, which starts a fresh count, and **Mark done**.
