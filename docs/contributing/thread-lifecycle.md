# Thread lifecycle

How a thread runs from start to end: what the code does today, and the plan to make the whole run (start, work, report, delivery, cleanup) need less of the person. Items still to build are also listed in [the roadmap](../roadmap.md); remove an item here once it ships and move its lasting behavior into the guides.

## Why

On a busy day (2026-12-06) with many parallel threads:

- **Start:** "A running thread already does this" paired unrelated threads 6+ times on word overlap, and some started threads had no agent until opened.
- **Running:** 5+ threads shared the main checkout, so their uncommitted changes mixed; merging needed temporary worktrees and hunk-by-hunk splitting. The Mac ran at load ~11 on 10 cores.
- **Reporting:** about 6 threads were reported "finished" while their checks or installs still ran ("I'll pick up when they finish"). Reports carried up to 15 warning rows ("Exit status hidden" for piped commands, "Reported X changed; Ramu did not see it change" for files a script edited).
- **Delivery:** every thread was merged or pushed by hand, with repeated conflicts in `packages/shared/src/rpcResults.generated.ts` and `packages/shared/src/locales/id.ts`.
- **End:** finished and throwaway check threads piled up.

The person should be able to start several threads, leave, and come back to a short list of delivered results and the few things that need them.

## Today

### Start

- `thread_start` (`apps/server/src/background/threads.ts`, `ThreadService`) takes 1–8 threads per call (`prompt`, `title`, `project`, `checkout`, `branch`, `bringChanges`, `readOnly`, `subject`, `goal`, `checkWith`, `needs`/`shares` for split parts), capped at 8 threads an hour and depth 2. A started thread never gets more access than its caller.
- `plan()` picks the project (exact name, then name routing, then a model), and the checkout: `checkout`, `branch` or `bringChanges` force a worktree, otherwise the project's `ramu.json` `workspace.defaultCheckoutMode`, else the app preference `defaultCheckoutMode`. A read-only thread in the same project reads its caller's checkout.
- **Subject reuse:** with a `subject`, `continueSubject()` asks the shared `chooseThread` rule (`packages/shared/src/threadReuse.ts`) whether an earlier thread on the same subject should take the work instead.
- **Overlap check:** in Ramu's chat only, a thread started with `scope` is compared with the declared scope and changed files of each busy thread in its project (`WorkSplits.runningMatches()`, see item 6); titles and briefs are never compared. An overlap holds nothing: the thread starts, and `thread_start` names the running thread as `overlap` (id, title, brief, branch, files) so the agent can mark the new one done and message the running one, or build on it with `after`. `notDuplicateOf` leaves out a running thread the agent found to be different work. Only with `askPerson` does `WorkSplits.hold()` keep it on a split card with Open / Start anyway / Wait for it, and the tool returns `matched` with its `cardId`. Starts from the app's own UI never run this check.
- **Changing a pending card:** `card_update` and `card_cancel` (`background/threads.ts`, backed by `WorkSplits.revise()` / `cancel()`) let the chat that put a card of threads to start up change it in place: the request line, a part's title, brief, goal, project or needs, parts added or removed. Or it withdraws the card with a reason, which the card shows, and nothing on it starts. Only the card's own chat may change it, and only while nothing on it has started and nothing was replied.
- **Building on another thread:** `thread_start` with `after: <threadId>` (same project only) plans a worktree whose base is that thread's local branch (`refs/heads/…`, which `Workspace.planWorktrees()` reads without fetching). While that thread's agent still works, the new thread is created but parked in app_state `room-start:<taskId>` with `after`, and `tick()` launches it once that agent has stopped. Before launching, its worktree fast-forwards to that branch's latest commit. A parked thread has no agent; `threads.parked` returns its brief, settings, queued messages and what it waits for, and the start result's note says why it waits.
- **Combining finished threads:** `branches_combine` (`background/threads.ts`, `combineBrief()`) takes thread ids in order, each with its own worktree branch in one project and with its agent stopped, and starts one worktree thread through the same path as `thread_start` (approval, admission). Its worktree starts from the freshly fetched default branch; its brief lists the branches to merge in order, says to resolve only mechanical conflicts and abort the rest, to run the project's committed `stack.test` and `stack.build`, and not to push or open a pull request unless the call says the person asked (`push`, `pullRequest`). A thread with uncommitted changes is named in the brief as left out. The result lists each thread's branch and head commit.
- **Messages before a thread starts:** `thread_message` to a thread whose agent has not started (parked in `room-start:<taskId>`, waiting for room or for the thread it starts after) adds the message to the parked start's `messages` (the reply says "Added to its brief"), and Ramu's chat follows the thread once its agent starts. The person's messages go there too (`threads.queueParked`, `threads.unqueueParked`), and `threads.editParked` changes the brief or the settings; the agent's first message is the brief followed by each message in order. `agent.start` on a parked thread (an older app) starts it at once with all of that and the person's text after it. In Ramu's chat, `card:<cardId>:<partId>` names a part of a card nobody acted on yet; the message is appended to that part's brief (`WorkSplits.addToBrief()`).
- **What `thread_list` shows:** Ramu's chat's own card parts nobody started come first, as `card:<cardId>:<partId>` (`WorkSplits.pendingParts()`), plus parts started for another host that is not reachable yet. A thread or part that has not started has `waiting`: `reason` (`held-card`, `admission`, `after-thread`, `host-offline`), `detail` and, in the admission line, `position`. Each thread with a checkout of its own also has `head`, `pushed` (no unpushed commits on a branch the remote has) and `files` changed against its base, committed or not, capped at 30 with `moreFiles`, so overlapping work shows before another thread starts.
- **Room:** `AdmissionQueue` (`background/admission.ts`) admits work nobody just started (routines, goal continuations, watcher starts, split parts, and `thread_start` from a turn that does not answer the person) while the host has no memory or CPU pressure and fewer agents run than **Agents running at once** (automatic: one per 4 GB, 2–12, reported as `automaticAgents` by `resources.host`). `thread_start` enters as `requested` (ahead of `unattended` entries, held only by memory pressure) when `SessionStore.personMessageThisTurn` finds a message the person wrote (no `from`, not joined) after the session's last `result` and within 30 minutes, unless it is the opening brief of a thread another thread or a routine started. `agentsAtWork` counts main agents that start or work, never Ramu's chat or its topics. An `unattended` start held only by CPU pressure goes after `PROCESSOR_WAIT_MS` (20 minutes). A start the line woke (`'room'`, not `'start-now'`) writes a `thread-room-started` line in the session that launched it. A parked start lives in app_state `room-start:<taskId>`; its hold carries `why`, `position`, `running` and `limit`, shown as **Waiting for room · 2nd in line · 4 of 4 agents running** with **Start now**. Places in line are written with `ordinal()` from `@ramu/shared/i18n` ("2nd", "urutan ke-2"). Each entry has an `order` (when it joined, unique); `AdmissionQueue.move` (**Move up**, **Move to front**) changes it within its class and the parked start keeps it, so a restart or the **Undo** after **Cancel start** (marked done, which leaves the line) puts the thread back in its place.
- `start()` creates the task (idempotent on `requestId`), the `thread_links` row, the worktree (`tasks.setup`), then launches the agent and applies the goal.

### Running

- Session state (`agent_sessions.state`): `starting | running | needs-input | idle | failed | stopped | restored`. Task status (`tasks.status`): `idle | running | needs-input | ready-for-review | failed | archived`, derived by `SessionRecorder.syncTaskStatus`; **done** is a separate `tasks.done_at`.
- A turn ends in `SessionRecorder.setState('idle')`: change capture, queued messages, and the goal's next continuation (`GoalManager`, up to `maxTurns`, with stall detection and an optional `verify` command).
- Goals belong to main threads only. `takesGoals()` (`agent/goalManager.ts`) leaves out helpers and Ramu's chat and its topics (`choreThread() === 'chat'`): they get no `set_goal`/`get_goal`/`update_goal` tools and no goal instructions, `/goal` is refused there, and `getGoal()` returns null for them, so a goal saved before neither continues nor shows. Their instructions put the finish line in each thread's brief (`goal` and `checkWith` on `thread_start`) and point at follow-ups and `thread_list`.
- Background commands: Ramu's own `background_terminal_*` tools (dev servers, watchers; waited on inside a turn) and the provider's own background shell commands (`local_bash` tasks). `background_wait` marks provider commands as **awaited**; awaited commands and sub-agents count as active helpers (`agent/helperSummaries.ts`), which keeps the thread running. **Since this change**, a turn whose last reply says it will carry on when they finish marks the commands it started in that turn as awaited (`AgentTasks.holdAnnouncedWaits`, `announcesWait` in `packages/shared/src/chat/helperPresentation.ts`).
- Checkouts: **since this change**, new threads get their own worktree by default (see item 2 below).

### Reporting

- `threadOutcome()` (`background/threadOutcome.ts`) turns a session into `running | needs-input | completed | failed | interrupted | cancelled`. It stays `running` while recovery is pending, a usage-limit wait will resume, a goal continues, messages are queued, and **since this change** while sub-agents or awaited commands run.
- `ThreadService.report()` runs every 5 s over `thread_links` (the starting thread) and `thread_followers` (Ramu's chat following a thread it messaged), deduplicated by a signature of outcome and last reply, and queues a `thread-report` message into the follower. The final outcomes (finished, stopped, failed, cancelled) count as one, so a thread that finishes and is then marked done reports once. The report carries the thread's branch, head commit, whether that commit is pushed, the checks it ran with their observed result, its lifecycle state and the claims Ramu did not observe, both as lines in the text and as fields on the message's origin. Reports to Ramu's chat that come close together go out as one message (item 5).
- Follow-ups (`background/followUps.ts`, table `chat_follow_ups`): Ramu's chat, a topic or any thread that may start threads calls `follow_up` (or passes `followUp` to `thread_start`) with a note and threads that report to it: for a thread, the ones it started. Threads whose last saved report was final and that are not running again count as reported from the start. When `report()` sends a final report (completed, interrupted, failed, cancelled), the follow-ups of that chat waiting on the thread record it; the one whose threads have all reported, archived or deleted ones counted as done, is removed and its note is appended to that report's text and to its origin as `followUps`. No timer is involved. Pending follow-ups ride on the task's `Task.followUps`, `thread_list` returns them, and `threads.cancelFollowUp` or `follow_up_cancel` removes one. A thread with a pending follow-up reads as `waiting.on = thread` (the first thread it still waits for), its goal takes no continuation turns meanwhile (`goalManager.continueGoal`), and a report it waits for still reaches it after a host restart.
- Work cards (`background/workCards.ts`, `packages/shared/src/workCards.ts`) show observed checks and claims; **Exit status hidden** comes from `masksStatus`, **Reported X changed; Ramu did not see it change** from `unobservedClaims`. A run superseded by a later passing run of the same check, and a file the thread's worktree shows changed, no longer warn (item 5).

### Delivery

- `ship` (`background/ship.ts`) follows a finish line (`pull-request | review | merged | preview | live`), polls checks and reviews every 60 s, and may auto-merge only when allowed. `pull_request_open` pushes and links a PR; `pull_request_merge` waits for the person. There is no merge queue and no regeneration of generated files.

### End

- **Done** (`tasks.done_at`, `thread_done`, **Mark done**) moves a thread out of the open list and stops what it runs; it is how agents end delivered work (`THREAD_DONE_PREAMBLE` in `agent/guidance.ts`). **Archive** (`thread_archive`, `tasks.archive`) hides it and keeps its files. Only Ramu's chat gets `thread_archive`, to use when the person asks; otherwise archiving is the person's and `ThreadCleanup`'s, which archives done threads nobody opened for a week. A `thread-archive-after-turn:` wish without `done`, saved by a thread that archived itself before this rule, is still carried out by `archiveAfterTurns()`.
- When a thread's completed final report reaches the thread that started or follows it, `ThreadService.settleReported()` marks delivered work done (`DoneReason` `delivered`) and archives throwaway threads; see item 8.
- `ThreadCleanup` (hourly; rules in `packages/shared/src/threadCleanup.ts`) marks threads done by themselves (all PRs merged or closed, a project-less or routine run quiet for a day, a parent done), archives threads done for 7 days and not opened, deletes archived ones after **Delete archived threads after**, and holds unpushed work for Keep / Push / Discard. Cleanup has a weekly **Undo**.

### Capacity

- `ResourceService` (`background/resources.ts`) checks memory and CPU every 60 s; admission uses it.
- Heavy commands agents start wait in the host's `CommandQueue` (item 9).

## Target

Ordered by value: each item removes the most rework per day for the least change.

### 1. Turn end is not finished — built

A thread whose turn ended while the background commands it waits on still run stays running, is not reported as finished, and continues by itself when they end.

- **Data:** no schema change. The `awaited` flag on `local_bash` task events, already set by `background_wait`, is also set at turn end when the last reply announces a wait (`announcesWait`), only for commands started in that turn, so a dev server from an earlier turn never holds the thread.
- **Server:** `SessionRecorder.setState('idle')` → `AgentTasks.holdAnnouncedWaits`; `threadOutcome` returns `running` while `readSessionHelperSummary(...).active > 0`. Reports, archive-after-turn and channel bridges all read `threadOutcome`, so none of them call the thread finished early. Claude Code resumes the agent when its command ends (task notification), as it does for sub-agents.
- **UI:** `threadStatus` gives `checks` (**Checks running · N**, full text with the command names, next "It continues by itself when they finish") for a thread whose only active helpers are awaited commands. The helper summary carries up to 3 `commandNames`. Desktop rows show it in place of the age; the phone's row shows it on its detail line.
- **Tests:** `apps/server/test/backgroundWaitTools.test.ts` (announced wait holds only this turn's commands, outcome running then completed, phrase detection, Ramu's commands woken), `apps/server/test/commandWakes.test.ts`, `threadStatus` tests.
- **Ramu's own commands:** providers other than Claude Code run long commands through `background_terminal_launch`, and nothing would wake them when one ends. `CommandWakes` (`apps/server/src/agent/commandWakes.ts`) holds, in memory, the commands a turn launched when its last reply announces a wait; they count as the thread's checks (`AgentService.helperSummaries`, `sessionHelperSummary`, `threadOutcome`) and show **Agent is waiting**. When the last one ends, the thread gets one message from Ramu with each command's exit code, which starts its next turn. Stopping the turn or the session releases them. A host restart forgets the holds, as it loses the commands' processes.

### 2. Own worktree by default — built

New threads, including the ones agents and Ramu's chat start, get their own worktree and branch, so no two threads mix uncommitted changes.

- **Data:** `defaultCheckoutMode` defaults to `worktree` (app preference and `DEFAULT_WORKSPACE_PREFERENCES`); a project overrides it with `ramu.json` `workspace.defaultCheckoutMode`. Settings are saved whole, so a one-time migration (`adoptWorktreeDefault`, app_state `checkout-default:worktree`) moves hosts saved with `current` to `worktree` once; choosing **Current checkout** afterwards sticks.
- **Server:** `startForRamu` and `startOffered` no longer force the current checkout; they follow the project default. Projects that can't have a worktree (no Git, no commits) still fall back to the checkout, and read-only threads still read their caller's checkout.
- **UI:** **Settings → Git → Default workspace for new threads** explains why worktrees are the default; the thread header shows a branch chip (own worktree) or **Shared checkout**, on the desktop beside the title and on the phone in the header's subtitle.
- **Tests:** `apps/server/test/checkoutDefault.test.ts`, the `startForRamu` worktree case in `threads.test.ts`.
- **Cost to watch:** each worktree needs its own dependency install. Item 9 queues those installs, so they run a few at a time instead of all at once.

### 3. One lifecycle state — built

Every card, list, report and the phone read one state instead of deriving their own from session state, goal, helpers and done/archived flags.

- **States:** `queued → running → waiting(on) → verified → delivered → archived`. `queued`: nothing was sent yet, or its start waits for room (`waiting` holds the room hold). `running` carries `goal` (`active` or `verifying`) while it works toward a goal, and `outcome` (`finished`, `failed`, `stopped`) once the run stopped working. `waiting.on` is `person` (approval, input, a paused or blocked goal, its turn limit; with the request count), `thread` (id and title, for item 7), `checks` (count and command names), `room` (the `ThreadHold`: room to start or continue, the screen, an app, or heavy commands with their place in line) or `limit` (every provider at its limit, with when Ramu tries again). Item 4's delivery states, item 7's waits on threads and item 8's `delivered` done reason extend it by adding a member to `LifecycleState` or `LifecycleWait`, a branch in `threadLifecycle()` and a label in `lifecycleChip()`.
- **Data:** a pure `threadLifecycle(task, goal, facts)` in `packages/shared/src/chat/threadLifecycle.ts`, computed on the host by `threadSummaries()` (`ipc/threadOps.ts`) and sent on `Task` as `lifecycle`; no stored column, so nothing drifts. What only the host can see comes from `LifecycleFactsService` (`background/lifecycleFacts.ts`), in memory: `verified` when every check's newest run passed after the last edit (`observedChecks` over the main sessions' tool calls) or the goal's `verify` check passed, never the agent's claim; `delivered` for an open or merged pull request (`Task.pullRequest`), or new commits on its own branch (since the branch's first reflog entry) whose head a remote ref contains, with the link or commit. A list answers with the facts it has and refreshes them afterwards for threads whose sessions changed or that were last looked at 10 minutes ago, then sends `workspace:changed`. The facts stay on the lifecycle whatever the state, so a client recomputes the state from fresher live parts with `threadLifecycle(task, goal, task.lifecycle)`.
- **Tools:** `thread_status` and `thread_list` return `lifecycle`, read through `tasks.list`.
- **UI:** `threadStatus` is a view of `threadLifecycle` plus unread, so rows, popovers and Needs you keep their marks and agree with the chip. `lifecycleChip()` gives the chip's words, values and tone; `LifecycleChip` shows it on the desktop beside the title in the thread header, in the thread's hover card and on its card in Ramu's chat, and on the phone in the thread's info sheet and on its card. Still to come with item 4: the header's progress line and its one next-action button.
- **Migration:** none; older phones keep reading `status`.
- **Tests:** `packages/shared/test/threadLifecycle.test.ts` (the state table, one row per transition, with the chip label every surface shows, and `threadStatus` agreeing with it), `apps/server/test/lifecycleFacts.test.ts` (checks seen passing, a goal check, commits pushed to the remote).

### 4. Deliver step and queue

One action takes a verified thread to merged, pushed or a PR, one thread at a time per repository.

- **Setting:** `ramu.json` `deliver: { mode: 'pr' | 'merge' | 'push', checks: string[] }`, default `pr`; nothing is committed or pushed unless the person chose **Deliver** or the project setting says so for that thread.
- **Server:** a `DeliveryQueue` per repository (app_state `delivery-queue:<repoId>`): rebase the thread's branch on the base, regenerate generated files on conflict (a list in `ramu.json` `deliver.generated`, such as `pnpm --filter @ramu/shared gen:rpc` for `rpcResults.generated.ts`; `locales/id.ts` merges by key), rerun the checks, then merge, push or `pull_request_open`. Other conflicts go back to the owning thread as a message with the files.
- **Tools:** `thread_deliver` (enqueue), `thread_board` shows queue position.
- **UI:** **Deliver** in the header, with the header's progress line and next-action button read from item 3's lifecycle (see Thread header); a small queue popover when several deliver; a conflict notice naming files and the owning thread.
- **Tests:** a two-thread repository fixture where both change the generated file and one changes the same source line.

### 5. Short reports — built

- **Report:** the `thread-report` origin also carries `lifecycle` (read when the report goes out, with checks and pushes looked at then) and `unobserved` (the work card's claims Ramu did not observe). `shortReport()` (`packages/shared/src/chat/threadReport.ts`) turns it into one result line (**Delivered · PR #7**, **Delivered · pushed**, **Verified**, **Finished**, or how it ended), the link (pull request page or commit), at most 3 points (not pushed or pushed from its branch, failed checks, the checks that passed) and `notes`: checks whose result says nothing (hidden exit status, no tests, ran before the last edit, still running) and unobserved claims. Desktop (`StartedThreads.tsx`) and phone (`Transcript.tsx`) show the result line, the link and the points, fold the notes into **N notes**, and keep every fact and the thread's own last reply behind **Show more**. The agent still reads the full text, with a line on what Ramu saw delivered or verified.
- **Fewer warnings:** `observedChecks` drops a run with a hidden exit status, no tests or from before the last edit once the same check (its check commands without environment assignments, redirects or pipes) later passed. `unobservedClaims` also accepts the files the thread's worktree changed against its base (`ThreadService.checkoutFiles`), so a file a script or generator changed no longer warns; the work card (`threads.card`) reads them.
- **Combining:** a report to Ramu's chat or a topic that comes within 2 minutes (`REPORT_WINDOW_MS`) of the last one sent there is held, and every report held goes out as one message when the window ends: the texts joined for the agent, and the first report's origin carrying the others as `also`. A report is marked sent only when it goes out, so a restart sends it again rather than losing it. Both apps show **Updates from N threads** with a row per thread; an older client shows the first.
- **Tests:** `packages/shared/test/threadReport.test.ts` (result line, link, points and notes), `packages/shared/test/workCards.test.ts` (a superseded run, a file the checkout shows changed), `apps/server/test/threads.test.ts` (reports within the window arrive as one message with `also`, follow-ups after the window).

### 6. Declared scope instead of title matching — built

Threads about the same area of the app no longer warn of each other because their titles share words; only files both may change do.

- **Data:** `thread_start` takes `scope: string[]` (paths or globs relative to the project, up to 50), also on parts of a card. It is stored cleaned (`normalizeScope`) in app_state `thread-scope:<taskId>` (`background/threadScopes.ts`) and deleted with the thread.
- **Server:** `WorkSplits.runningMatches()` compares a new thread's scope with each busy thread in the same project: its declared scope and the files its worktree changed against its base (`ThreadService.checkoutFiles`). `scopeOverlap()` (`packages/shared/src/threadScope.ts`) matches globs (`**`, `*`, `?`, `{a,b}`), folders and files, and two globs meet when their fixed parts reach the same folder; it names up to 10 files and counts the rest. Without a scope nothing is compared. `briefsMatch` and its word lists are gone, which ends false duplicates such as every new thread being paired with "Navigation: sidebar keeps the origin context". `thread_start` names an overlap as `overlap` (id, title, brief, branch, files, `moreFiles`).
- **UI:** a held part of a card says "Changes the same files as "Other thread": `src/a.ts`, `src/b.ts`" with **Open**, **Start anyway** and **Wait for it**, on the desktop and the phone. **Wait for it** (`wait-for`) starts the part with `after` set to that thread. The older **Reply** action still works for clients that show it.
- **Tests:** `packages/shared/test/threadScope.test.ts` (overlap by glob, folder and file, no overlap, no scope), `apps/server/test/workSplits.test.ts` (overlap by glob with the files, no overlap across projects or with other files, no warning from similar titles alone, the card's choices), `apps/web/test/splitCard.test.ts`.

### 7. Board and dependencies

- `thread_board(project?)`: threads by lifecycle state with scope, branch, queue position and what each waits on.
- `thread_start` and `thread_message` take `after: threadId`: the thread waits (`waiting.on = thread`) until that one is delivered, then rebases on it and resumes.
- Threads of one project may message each other with `thread_message`; the message is labelled with the sender thread, as reports are.
- **UI:** an optional board grouping in the Threads section (see UI/UX).

### 8. Auto-done, then auto-archive — built

Delivered work leaves the open list as soon as its report arrives but stays findable; archive follows later, both reusing what exists.

- **Data:** no schema change. `DoneReason` (`packages/shared/src/threadCleanup.ts`) gains `delivered`, carried on the `thread-done` event as `reason`. Threads started with `checkWith` get an app_state `check-run-thread:` marker beside the read-only one (`agent/readOnlyThreads.ts`), removed with the thread.
- **Server:** after `ThreadService.report()` hands a thread's completed final report to the thread that started or follows it, `settleReported()` runs. A thread whose own branch has commits since its worktree was made (the branch's first reflog entry) with nothing uncommitted or unpushed, or whose pull request is open or merged, is marked done (`tasks.done`). A throwaway thread (`readOnly` reviews and advisor consultations, `checkWith` runs) is marked done and archived; a `checkWith` run with unsaved work is only marked done. Pinned or kept threads, and ones still running commands, servers, helpers, browser tabs or computer use, are left alone. Done threads are archived after `DONE_ARCHIVE_DAYS` (7) unopened by `ThreadCleanup` (`dueForArchive`), as before.
- **UI:** where the report arrived, a card "Delivered, so "…" moved to Done." with **Undo** (desktop `ThreadArchivedCard`; the phone shows the same line), or "Archived "…"." with **Undo** for a throwaway thread. Archived threads are found with the **Archived** filter.
- **Tests:** `apps/server/test/threads.test.ts` (pushed work moves to Done with the card, no new work stays open, a read-only review is archived, busy threads are left), `packages/shared/test/threadCleanup.test.ts` for the 7-day archive.

### 9. Capacity for heavy commands — built

Parallel threads no longer all run full installs, test suites and builds at once: the host runs a few and the rest wait their turn, each saying so on its row.

- **Recognising:** `heavyCommand(command, projectCommands)` (`packages/shared/src/heavyCommands.ts`) reads each `&&`/`||`/`;`/`|` part past env assignments and wrappers (`timeout`, `env`, `nice`…): installs (`pnpm|npm|yarn|bun install|i|ci|add`, bare `yarn`, `pip install`, `pod install`, `bundle install`, `uv sync`, `poetry install`), test suites (package scripts `test`, `test:*`, `check`, `ci`, `verify`, `e2e`; `vitest`, `jest`, `pytest`, `go test`, `cargo test`, `playwright test`, `gradle test`, `mvn test`, `turbo`/`nx` test targets) and builds (`build`/`dist`/`package`/`compile` scripts, `cargo build`, `go build`, `xcodebuild`, `next|vite|astro build`, `tsc -b`, `docker build`, `eas build`, `make`). A test run narrowed to files or names (`*.test.ts`, `::`, `-t`, `-k`, `-run`, `--grep`) and anything watching or serving (`--watch`, `watch`, `dev`, `serve`, `start`) is light. `projectHeavyCommands()` (`workspace/projectConfig.ts`) adds the checkout's `ramu.json` actions with `heavy: true` and its `stack.build`/`stack.test`.
- **Data:** no schema change; the line lives in memory, since a restart also ends the commands. App preference `heavyCommandsAtOnce` (null: `automaticHeavyLimit(cores)` = cores / 4, at least 1, reported as `automaticHeavyCommands` by `resources.host`). `ThreadHold` gains `{ kind: 'command', commands: { id, command, ahead, toolUseId? }[], running, limit }`; `ProjectAction` gains `heavy`.
- **Server:** `CommandQueue` (`background/commandQueue.ts`), first come, first served. Claude Code: `heavyCommandHooks` (`agent/heavyCommandHooks.ts`) holds a heavy `Bash` call in `PreToolUse` (6 h hook timeout) until it gets room, then passes a note on how long it waited as `additionalContext`; `PostToolUse`/`PostToolUseFailure` give the room back, or keep it for a call that runs in the background (`run_in_background`, or `backgroundTaskId` in the response) until that `local_bash` task ends (`AgentTasks.updateTask` → `taskEnded`). A turn that ends (`idle`) gives back rooms of calls that never reported their end; a stopped or failed session leaves the line (its waiting calls are refused) and gives back its rooms. `background_terminal_launch` and ACP `terminal/create` go through `launchWhenRoom()`, which holds the room until the terminal exits and launches anyway after 55 minutes, under providers' one-hour tool timeout; the launch result carries `waitedForRoom`. Codex's own shell commands are not held. `threads.startNow` also lets a thread's waiting heavy commands through.
- **UI:** `holdStatus` reads a command hold as **Waiting for room · 3rd**, in full **Waiting for room to run pnpm test · 3rd in line · 2 of 2 heavy commands running** (the same words and `ordinal()` place a thread waiting for room uses), with "It runs by itself when a heavy command ends, or choose Start now."; `roomAction` offers **Start now** while the agent works. So thread rows, cards and split chips on both apps show it. On the desktop the command's row shows the command with **Waiting for room · 3rd** in place of a running shimmer (`queuedCall`), the status line says it briefly, and the line above the message box names it with **Heavy commands at once…** and **Start now**. On the phone the tool group's headline says it in full, and the thread's actions offer **Start now**. **Settings → Keep working while away → Heavy commands at once** on both.
- **Installs across worktrees:** pnpm, npm, yarn and bun already share their package store or cache across checkouts; the line runs installs of new worktrees a few at a time, so later ones find the store warm.
- **Tests:** `packages/shared/test/heavyCommands.test.ts` (heavy and light commands, project commands, the automatic limit), `apps/server/test/commandQueue.test.ts` (order and limit, a stopped thread leaves the line, a stopped session gives back its room, Start now, background commands hold their room, a call's room freed at turn end, launches through Ramu's terminals, light commands never wait, a waiting call refused when stopped), `packages/shared/test/threadStatus.test.ts` (command hold status, Start now while running, the queued call).
- **With item 3:** a command hold reads as `waiting.on = 'room'` with the hold, and its queued commands, as its reference; the chip says **Waiting for room · 3rd**.

## UI/UX

The same words, marks and next action on the desktop and the phone, from one lifecycle state.

### State chip

One chip, shared by the thread header, its hover card, cards in Ramu's chat and the phone (built; list rows keep their mark, a view of the same state): **Queued**, **Running**, **Waiting on …**, **Verified**, **Delivered**, **Archived**. Colours follow today's marks: violet running, amber waiting on the person, grey queued or waiting on something else, green verified and delivered. **Waiting on** names what it waits for and links to it:

- **Waiting on you**: the question or approval, answered in place.
- **Waiting on "Other thread"**: opens that thread.
- **Checks running · 2**: the commands' names, live count; opens **Background commands**.
- **Waiting for room · 3rd**: with **Start now**; a thread start counts agents, a heavy command counts heavy commands (built for heavy commands as a hold, item 9).

### Thread header

Title, then a compact progress line (**Running → Verified → Delivered**, the current step bold) and one button for the next action: **Answer**, **Review changes**, **Deliver**, **Open PR** or **Archive**. Beside the title, the checkout chip: the branch for its own worktree, **Shared checkout** otherwise (built, desktop and phone). On the phone, the progress line sits under the title in the thread's info sheet and the next action is its first button.

### Background work

A turn that ended while its commands run reads **Checks running · N** with the commands' names, never **Finished** (built for rows on desktop and phone). In the thread, the end of the turn says "Waiting for: pnpm test, pnpm lint" until they end, and the agent's next turn follows.

### Deliver

**Deliver** in the header starts item 4. When several threads deliver, a small queue view (popover on desktop, sheet on the phone) lists them in order with each step (rebasing, checks, merging). A conflict shows the files and the thread that owns the other side, with **Open thread** and **Send back**.

### Overlap warning

At start: "Changes the same files as "Other thread": `src/a.ts`, `src/b.ts`" with **Open**, **Start anyway** and **Wait for it** (which sets `after`); built on the card of threads to start, desktop and phone.

### Board

In the Threads section, an optional **Board** grouping per project by lifecycle state (Queued, Running, Waiting, Verified, Delivered). It reuses the list rows and layout of the section's navigation (rail + list + center); it is a grouping of the same list, not a new layout.

### Reports

In Ramu's chat: one result line, the link, up to 3 points, **Show more** for the rest. Warnings fold into one line. Reports close together arrive as one combined update with a line per thread. Built on the desktop and the phone.

### Archive

A delivered thread moves to Done with an **Undo** card where its report arrived (built); archived threads are found with the **Archived** filter (desktop **Work → Threads**, phone Threads list), as today.

## Product decisions

- **Moving existing hosts to worktrees:** the migration also moves a host whose person once chose **Current checkout** on purpose, since saved settings can't tell that from the old default. They choose it again once and it sticks.
- **Delivery default:** `pr` (nothing merged or pushed without the person) until a project sets `merge` or `push`.
- **Heavy command limit:** cores / 4 trades speed for a responsive Mac. It is a host setting (**Heavy commands at once**), not a project one, since the room is the host's; a project only marks which of its commands are heavy.

## Checks

A representative day: start five threads across two projects from Ramu's chat, each changing generated files. Accept when none mixes another's changes, none is reported finished while its checks run, all five deliver through the queue without a manual merge, the Mac stays responsive, and the person reads five one-line results and archives nothing by hand.
