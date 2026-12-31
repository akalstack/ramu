# Goals

A goal keeps a thread working toward an objective across turns, even when the provider changes. Goals belong to threads: a [project](channels.md) takes none. Ask a project for a goal, or send it `/goal`, and it starts a thread with that goal, and the thread's report wakes the project. A project that already had a goal keeps it until it is completed or cleared.

```text
/goal Implement login and test authentication
/goal pause
/goal resume
/goal clear
```

A goal runs on the provider's own goal mode, which keeps the agent working until it says the goal is met. Ramu sets the goal, shows it, pauses or clears it, and reports what the provider says; it starts no follow-up turns of its own and sets no turn limit.

Codex, Claude Code (2.1.139 or later), OpenCode (2.2.5 or later), Antigravity and Grok Build each have one. Grok Build's SDK reports no goal state, so its goal counts as met when its run ends without failing or being stopped; a login that uses the `grok` command reports it. An older provider version that refuses the goal shows it as **Blocked** with the reason.

A thread's goal is a row in its summary, with its state, in the same words as the thread's header, lists and the phone: **Running**, what it [waits for](#waiting), **Blocked**, **Paused**, **Limit reached** or **Done**. It opens the state, the whole objective, the newest reason (the small arrow under it shows an older one from the provider), **Pause goal** (or **Resume goal**) and **Clear goal**, like the goal's sheet on the phone. **Clear goal** asks first: a turn already running finishes, then the thread stops working toward the goal. **Stop** interrupts the turn and pauses the goal. Threads it started keep working; see [waiting for started threads](working-with-agents.md#waiting-for-started-threads). A met goal shows in the transcript as **Goal completed**.

## Settings

In **Settings → Goals and advisor**:

- **Automatic goals** (on): agents create goals for work that needs more turns. Turn it off to set goals yourself with `/goal`.

## While the goal runs

- A goal that waits takes no turns: while the thread waits for the [reports](working-with-agents.md#waiting-for-started-threads) of threads it started or for a reply to its message, for background commands it said it waits on, or for a merge Ramu holds until the checks pass, Ramu takes the goal back from the provider and hands it over again when the wait ends. If you stop a started thread or take it over, the goal carries on by itself.
- **Pause goal**, **Stop**, **Clear goal**, deleting the thread or an agent crash clears the provider's copy, so it never works on its own. **Resume** hands it over again.
- Switching provider moves the goal to the new provider's goal mode.
- The agent can record what it did (the checks it ran and the files it changed), say it [waits](#waiting), or say it is blocked. The provider decides when the goal is met.

## Waiting

When all that is left ends by itself, the agent leaves the goal waiting. The goal takes no turns, needs nothing from you and offers no **Resume goal**; Ramu wakes the agent when the wait ends. It reads:

- **Waiting for checks:** the checks of the thread's pull request, or a merge Ramu holds until they pass.
- **Waiting for a command:** a background command the agent said it waits on.
- **Waiting for** a thread, by its title: a report from a thread it started or asked.
- **Waiting until** a time: the agent looks again then, for something Ramu cannot follow, such as a run elsewhere. Any message ends this wait early.

Ramu refuses a wait when nothing it follows would end it, so a goal never waits forever. An agent that calls its goal blocked while its checks or commands still run is left waiting for them instead. The thread that started this one is not told that it needs you. An older app shows a waiting goal as active.

## Goals on started threads

When you ask for work with a checkable end, such as "the billing tests pass", the started thread gets it as its goal and reports back once. With **Automatic goals** off, the thread starts without a goal.

## Resuming a started thread's goal

The thread or project that started a thread can resume that thread's paused goal. Ask it, such as "start them again"; it can resume several at once. The goal's history and details then say **Goal resumed by** that thread.

- Only the direct starter resumes it (the thread it shows under), not a thread of the same repository or one that only follows it after messaging it, and not across [linked hosts](working-with-agents.md#on-another-host): resume those where they run.
- A goal you paused or stopped is resumed only when you ask for it in that conversation, after you paused it. The agent never does it on its own or because another agent asked.
- It never goes past a provider's usage limit, and a thread marked done is reopened first.

A message alone does not resume a paused goal.

## Paused or blocked

- **Paused:** you paused it. It never resumes by itself and stays out of **Needs you**.
- **Limit reached**, with when it resumes: a provider limit. The goal continues at the reset unless auto-resume is off.
- **Connection lost:** the connection to the provider dropped (the network went, the Mac woke up, the service was briefly down). The goal waits and tries again by itself, every few minutes at most, whatever auto-resume says, even after a restart.
- **Blocked:** the agent needs something you must give or do. The thread shows **Blocked** with the reason, and stays out of **Needs you** and your notifications. Your next message in the thread, or **Resume goal**, resumes the goal.
