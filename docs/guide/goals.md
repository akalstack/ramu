# Goals

A goal keeps a thread working toward an objective across turns, even when the provider changes. Goals belong to threads: a [chat](channels.md) takes none. Ask a chat for a goal, or send it `/goal`, and it starts a thread with that goal, and the thread's report wakes the chat. A chat that already had a goal keeps it until it is completed or cleared.

```text
/goal Implement login and test authentication
/goal pause
/goal resume
/goal clear
```

A goal runs on the provider's own goal mode, which keeps the agent working until it says the goal is met. Ramu sets the goal, shows it, pauses or clears it, and reports what the provider says; it starts no follow-up turns of its own and sets no turn limit.

| Provider    | Goals                                                             |
| ----------- | ----------------------------------------------------------------- |
| Codex       | Yes                                                               |
| Claude Code | Yes, 2.1.139 or later                                             |
| OpenCode    | Yes, 2.2.5 or later                                               |
| Antigravity | Yes                                                               |
| Cursor      | Only with **Cursor’s own /goal** set to **On**; off unless you do |

Without one, a thread takes no goal: `/goal` is not offered and says why, and a started thread gets the finish line in its brief instead. An older provider version that refuses the goal shows it as **Goal blocked** with the reason.

A thread's goal is a chip in its header, beside **Changes**: **Active**, **Blocked**, **Paused** or **Completed**. Its details, like the goal's sheet on the phone, have the objective, the provider's last reason, **Pause goal** (or **Resume goal**) and **Clear goal**. **Stop** interrupts the turn and pauses the goal. Threads it started keep working; see [waiting for started threads](working-with-agents.md#waiting-for-started-threads). A met goal shows in the transcript as **Goal completed**.

## Settings

In **Settings → Goals and advisor**:

- **Automatic goals** (on): agents create goals for work that needs more turns. Turn it off to set goals yourself with `/goal`.
- **Cursor’s own /goal** (off): Cursor's goal mode is still unreliable.

## While the goal runs

- A goal that waits takes no turns: while the thread waits for the [reports](working-with-agents.md#waiting-for-started-threads) of threads it started or for a reply to its message, for background commands it said it waits on, or for a merge Ramu holds until the checks pass, Ramu takes the goal back from the provider and hands it over again when the wait ends. If you stop a started thread or take it over, the goal carries on by itself.
- **Pause goal**, **Stop**, **Clear goal**, deleting the thread or an agent crash clears the provider's copy, so it never works on its own. **Resume** hands it over again.
- Switching provider moves the goal to the new provider's goal mode. On a provider without one the goal is blocked.
- The agent can record what it did (the checks it ran and the files it changed) or say it is blocked. The provider decides when the goal is met.

## Goals on started threads

When you ask for work with a checkable end, such as "the billing tests pass", the started thread gets it as its goal and reports back once. With **Automatic goals** off, or on a provider without a goal mode, the thread starts without a goal.

## Resuming a started thread's goal

The thread or chat that started a thread can resume that thread's paused goal. Ask it, such as "start them again"; it can resume several at once. The goal's history and details then say **Goal resumed by** that thread.

- Only the direct starter resumes it (the thread it shows under), not a thread of the same project or one that only follows it after messaging it, and not across [linked hosts](working-with-agents.md#on-another-host): resume those where they run.
- A goal you paused or stopped is resumed only when you ask for it in that conversation, after you paused it. The agent never does it on its own or because another agent asked.
- It never goes past a provider's usage limit, and a thread marked done is reopened first.

A message alone does not resume a paused goal.

## Paused or blocked

- **Goal paused:** you paused it. It never resumes by itself and stays out of **Needs you**.
- **Limit reached**, with when it resumes: a provider limit. The goal continues at the reset unless auto-resume is off.
- **Connection lost:** the connection to the provider dropped (the network went, the Mac woke up, the service was briefly down). The goal waits and tries again by itself, every few minutes at most, whatever auto-resume says, even after a restart.
- **Goal blocked:** the agent needs an answer or an outside change. It waits in **Needs you** with the reason and a reply box; your reply resumes the goal. A goal an earlier release stopped at its turn limit waits there too, with **Continue** and **Mark done**.
