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

## Ramu's chat and topics

Ramu's chat and its topics don't use goals: they wait on threads that report back on their own, so a goal there would only start turns that change nothing. `/goal`, the goal bar and goal controls aren't offered there, and a goal one of them set before is ignored. The finish line goes into each thread Ramu starts instead (below), and the chat acts on the threads' reports with [follow-ups](working-with-agents.md#follow-ups).

## Goals on threads Ramu starts

When you ask Ramu's chat for work with a finish line that can be checked, such as "the billing tests pass", the thread it starts gets that finish line as its goal. It keeps working toward it on its own and reports back once. Ramu checks it with the project's own `test` or `build` command from the `ramu.json` committed on the default branch, never the copy in the thread's checkout. If the project names no such command, the goal has no check. The thread's card in Ramu's chat shows the goal, its state and whether the check passed. If **Automatic goals** is off, the thread starts without a goal.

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
- The goal bar and the thread's card in Ramu's chat show the latest result in one quiet line, such as **Quick check: Passed · 2m**. **Turn off** in the goal's details stops it for that goal; **Turn on** brings it back. Ramu's chat can also start a thread with it off.

Ramu reads the command from the `ramu.json` committed on the default branch before every run, never the copy in the thread's checkout, so an agent can't swap it for something else. A project without one has no quick check. The full [verification command](#verification-command) or `test`/`build` check still runs only when the agent says the goal is done.

## How completion is checked

The agent must report the checks it ran and the files it changed, and Ramu compares those files with the repository. Missing checks, a failed check or an unreported change rejects the claim, and the agent keeps working.

When two continuations in a row change nothing, the goal stops as **No progress** instead of spending the remaining turns. A message from you or **Resume** starts it again.

## Paused or waiting

**Goal paused** means you paused it. It never resumes by itself. A pause you undo within two minutes, before the agent does anything, leaves no line in the thread, and a goal you reword before work starts shows once as **Goal set** with its final wording. **Limit reached · resumes …** means a provider limit. The goal continues at the reset, unless auto-resume is off.
