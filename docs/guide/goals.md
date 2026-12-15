# Goals

A goal keeps a thread working toward an objective across turns, even when the provider changes. Goals belong to threads: a [chat](channels.md) takes none. Ask a chat for a goal, or send it `/goal`, and it starts a thread with that goal, and the thread's report wakes the chat. A chat that already had a goal keeps it until it is completed or cleared.

```text
/goal Implement login and test authentication
/goal pause
/goal resume
/goal clear
```

The goal bar shows the turn it is on against its limit, such as **turn 3 of 10**. Its details, like the goal's sheet on the phone, say **3 of 10 turns used · 7 left** and have **Pause goal** (or **Resume goal**), **Clear goal** and **Turn limit for this goal**. **Stop** interrupts the turn and pauses the goal. Threads it started keep working; see [waiting for started threads](working-with-agents.md#waiting-for-started-threads). A met goal shows in the transcript as **Goal completed**.

## Settings

In **Settings → What Ramu can do**:

- **Automatic goals** (on): agents create goals for work that needs more turns. Turn it off to set goals yourself with `/goal`.
- **Maximum continuation turns** (10): 1 to 1000, or unlimited. Your own messages don't count. At the limit the goal stops, with **Continue for N more turns** and **Raise limit** for that goal.
- **Goals use each provider’s own /goal when it has one** (on): see [Provider goal loops](#provider-goal-loops). Each provider can be set to **Same as above**, **On** or **Off**.

## Provider goal loops

Codex, Claude Code (2.1.139 or later) and OpenCode (2.2.5 or later) have their own `/goal` loop. With the setting on, Ramu hands an active goal to that loop after its first turn. Cursor's loop is off unless you turn on **Cursor’s own /goal**. Antigravity has none, so Ramu's loop drives it. An older provider version, a refused goal or the setting turned off keeps the goal on Ramu's loop. The goal bar says which loop drives it, such as **Driven by Codex’s own /goal** or **Driven by Ramu**.

Ramu stays in charge either way:

- Each provider round counts against the turn limit.
- When the provider says the goal is met, the agent still has to report it completed with evidence. If it has not, the goal goes back to the agent once with the reason; a second time stops the goal and waits for you.
- **Pause goal**, **Stop**, **Clear goal**, deleting the thread or an agent crash clears the provider's copy, so it never works on its own. **Resume** hands it over again.
- Switching provider moves the goal to the new provider's loop, or to Ramu's.

## Goals on started threads

When you ask for work with a checkable finish line, such as "the billing tests pass", the started thread gets it as its goal and reports back once. With **Automatic goals** off, the thread starts without a goal.

A thread with a goal that waits on threads it started, or on a reply to its message, takes no turns until their [reports](working-with-agents.md#waiting-for-started-threads) arrive. If you stop one of them or take it over, the goal carries on by itself.

## How completion is checked

The agent must report the checks it ran and the files it changed. Missing checks or a failed check reject the claim; a change the report names nowhere is shown with the completion. Ramu runs no command of its own: the agent's reported evidence decides.

Two continuations in a row that change nothing stop the goal as **No progress**. A continuation that ends without a tool call shows the goal as **Waiting**: it starts no paid turn until your message, a report from a started thread, a finished background command or an answer wakes it.

## Resuming a started thread's goal

The thread or chat that started a thread can resume that thread's paused goal. Ask it, such as "start them again"; it can resume several at once. The goal's history and details then say **Goal resumed by** that thread.

- Only the direct starter resumes it (the thread it shows under), not a thread of the same project or one that only follows it after messaging it, and not across [linked hosts](working-with-agents.md#on-another-host): resume those where they run.
- A goal you paused or stopped is resumed only when you ask for it in that conversation, after you paused it. The agent never does it on its own or because another agent asked.
- It never goes past a turn limit or a provider's usage limit, and a thread marked done is reopened first.

A message alone does not resume a paused goal.

## Paused or blocked

- **Goal paused:** you paused it. It never resumes by itself and stays out of **Needs you**.
- **Limit reached · resumes …:** a provider limit. The goal continues at the reset unless auto-resume is off.
- **Connection lost:** the connection to the provider dropped (the network went, the Mac woke up, the service was briefly down). The goal waits and tries again by itself, every few minutes at most, whatever auto-resume says, even after a restart.
- **Goal blocked:** the agent needs an answer or an outside change. It waits in **Needs you** with the reason and a reply box; your reply resumes the goal. A goal at its turn limit waits there too, with **Continue** and **Mark done**.
