# Ramu v2.0.0-alpha.7

The seventh alpha of Ramu 2, and the first with the new design. Install it over v2.0.0-alpha.6; read the [v2.0.0-alpha.1 notes](https://github.com/akalstack/ramu/releases/tag/v2.0.0-alpha.1) first if you are moving from Ramu 1.x.

## A new design

- **One look on the desktop and the phone:** shared type, spacing, row heights, motion and colours for light and dark, which custom themes map onto. A five-state status glyph (running, needs you, failed, done, idle) replaces the assorted dots; provider icons stay.
- **One sidebar on the desktop:** Search (⌘K, across every host) and New thread on top, then Ramu, Work, Needs you, Pull requests, Issues, Routines and Docs (⌘1–7), your topics, and the threads Ramu looks after. It folds to a narrow rail, and a hosts footer replaces the Usage and Connect a phone items. Connectors, MCP servers, Plugins and Skills are one Settings section with a tab each.
- **One approval card:** the command, where it runs and why, with Allow once, Always in this thread and Deny (Enter, A, Esc). Typing a reply declines the approval and redirects the agent. Always in this thread is offered only where the host allows it and never for sensitive data.
- **A live strip in Ramu's chat** for each thread it started: status, title, host, progress and the current step and checks, with Reply, Stop and Open. Questions and approvals are answered right in the strip.
- **Threads** have a pinned goal row and an inspector (⌘\) with Goal, Checks and Changes; Review changes is ⌘D.
- **An open thread takes the whole pane:** Work's list steps aside while you read a thread, and Esc, ⌘[ or Work in the sidebar brings it back with its filters and scroll where you left them.
- **The phone** has bottom tabs (Chat, Work, Needs you, More), a chat list grouped by host, a compact thread header with model and access chips, and an approval sheet with the exact command.
- **Polish:** menus and dialogs opened from the keyboard appear at once, buttons and rows respond to a press, swipe rows on the phone follow your finger, and lists no longer jump while things load.
- **True to the design:** buttons, chips, filters, segmented controls, menus, dialogs, the composer and the main pane share one set of sizes, radii and soft shadows on the desktop and the phone, so every screen looks the same.
- **Every page redesigned:** Work with a hosts rail, Pull requests and Issues (grouped by who it waits on, merge from a split button), Routines, Docs, Settings (one header, grouped sections, unsaved-changes footer), Connectors and skills (tabs with counts, details beside the list), the topic page (fact chips and a details inspector on ⌘\), Review changes (file tree, viewed marks and a commit dock), Files (Git letters, new file in the tree), onboarding, Resources (a page of Work with Free up space grouped by what it undoes), the hosts popover, the ⌘K palette and Usage. On the phone, More, Settings and Pull requests are inset grouped lists.
- **A calmer status bar:** resources and notifications stay pinned on the right, with running work to their left, and an app update shows once.
- **Long goals** stay on one line in rows and open in full with Show more.

## Needs you

- **A triage inbox:** Decide, Failed, Ready for review and Gone quiet, with the morning brief as one row on top. On the desktop the chosen row's details and actions sit beside the list (J/K, A, D, L, Enter); on the phone a sheet opens.
- **Later** until tomorrow, until it changes or until a date. Putting the same kind of thing in Later twice learns a rule, listed under Learned with Undo.
- It lists only what waits on you, most urgent first, with one count, and notices what has gone quiet.
- Approvals show the full command, the host and folder it runs in, and why.

## Resources and storage

- **Storage** in Resources shows what Ramu holds on disk on each host (worktrees, build caches, recordings, attachments, logs, old updates) with a **Free up space** preview. Safe items are pre-checked; worktrees with unpushed or uncommitted work never are and keep their work in Git first. A nearly full disk raises a Needs you row and holds unattended starts.
- Agents can check and free room themselves with `resources_status`, `resources_free`, `storage_status` and `storage_free`, within the same rules, asking first for anything outside their own work.
- A busy host lets waiting work in one at a time, counts builds and dev servers as load, and adapts how many agents it runs. Heavy commands take turns and say **Waiting for room · N ahead**; a waiting thread says why and offers Start now and Cancel start.

## Guardrails

- **Secrets stay out of reach of prompt injection:** agents and everything they start run without credential-looking variables, reading secret files such as `.env` or `~/.aws` asks first, and known secret values are kept out of outgoing content.
- **Outward actions show exactly what goes out:** sending, commenting, pushing, publishing and deleting show every recipient and the exact content, with Ramu's own check flagging anything you never asked for, such as a push to main. Card numbers, ID numbers, passwords and keys are masked and always ask.
- **One autonomy policy** decides what agents do by themselves, with Undo, or after asking. A project can ask for more in Settings → Threads; what always asks can never be loosened. A loop guard replaces the hourly caps.
- Threads never move onto a paid login, and a project's threads stay on one provider.

## People

- **People and group profiles** for chat channels: one entry per person across chat apps, with what Ramu calls them, a private note, how to talk to them and their linked accounts, learned from introductions and listed under Learned with Undo.

## Orchestration and autonomy

- Threads agents start begin at once, with Stop and Undo on their card, on a model sized to the task and a provider with room. Past a per-request limit Ramu asks first.
- **Race a task** on several models in their own worktrees and land the best.
- Threads wait on the threads they started with follow-ups instead of polling, agents answer their own threads' questions unless you turn it off, and stopping a thread stops the threads it started.
- Threads have one lifecycle state, a declared scope, and one short final report with branch, commit, push state, checks and changed files. Delivered work moves to Done; threads whose scopes overlap are told about each other.
- Ramu's chat and topics no longer run goals; they wake when their threads report. Ramu's chat has Files, Search, Changes and a terminal of its own.
- New worktrees start from the remote's default branch, fetched fresh.

## Landing

- **One lander per repository** merges waiting threads onto main as a batch, runs the full suite once and bisects a failure so only the branch at fault goes back. The suite runs here or on the repository's CI, chosen per project.
- `branches_combine` merges finished threads' branches in one thread.

## Pull requests

- Reviews work from both sides: Ramu knows whose pull request it is and who wrote each comment. Author replies come back to the thread that reviewed; anything on someone else's pull request waits for you, and approving your own is refused.
- Tidier tools: one way to name a pull request or thread, paged reads, suggestions in replies, several replies sent as one review, and no duplicate posts on retry.
- **Re-reviews act like a person:** comments that are settled are resolved, mostly without a reply; a fix that missed gets one follow-up; points already posted are never repeated; the review is approved once everything is settled. Pull requests that keep getting pushes are reviewed after 15 quiet minutes, and drafts wait.
- Reviewer and assignee pickers on GitHub, Bitbucket and Azure DevOps search everyone who can be asked.

## Quick checks

- A goal runs the project's quick check (`stack.quickCheck` in ramu.json, such as a type check) after each turn that changed files, so breakage shows early. A failure is passed to the next turn; it never stops the goal.

## Also new

- **Pages** read mail and calendar data from granted accounts, refresh live while visible, and can be pinned as live cards at the top of Work.
- The morning brief lists mail waiting on your reply and today's meetings to check.
- Topics get emoji and details that save as you type.
- Work has an overview and one filtered thread list; a thread opens where it was opened from, with Back to return.
- Settings → Projects lists every host's projects. Phone accounts can be signed in again, renamed, reordered, turned off and removed.

## Fixed

- Image files in Changes show the picture before and after instead of an empty diff.
- Opening a chat or thread no longer jumps to the top of the transcript.
- Tabs in a thread's Changes pane keep long names short.
- Agent list tools (`project_list`, `thread_list`, `pull_request_list`, `routine_list`, `skill_find` and others) take filters and limits, so agents read less.
- The image viewer fits the whole picture inside what the zoom bar and arrows leave uncovered, and a picture swiped to on the phone is sharp and centred.
- After a restart, only turns the restart really cut off are reported, and an empty run is never called finished.
- A conversation or thread never opens on a blank pane.
- Notifications open their conversation once, clear it, and stay quiet while it is on screen.
- Tool rows open on every click and stay open while the transcript redraws.
- One background service per profile, with no leftover dev or test services.
- The usage-sharing switch shows again in Settings.
- The light or dark choice on the desktop is saved for next time, and the app's menus and dialogs follow it.
- A thread with no project gives back its folder in `~/Ramu` when it is marked done or archived without having put anything there, and its folder name is kept short. Test and development copies of Ramu keep their own Ramu folder instead of adding folders to yours.

## Downloads

Choose the installer matching your OS and CPU: macOS arm64 (Apple Silicon), macOS x64 (Intel), Linux x64 or arm64 (.deb, .rpm, AppImage or ZIP), or Windows x64 (Ramu-Setup.exe). SHA256SUMS files accompany the downloads.

## Known limitations

macOS, Windows and AppImage installs update themselves; .deb and .rpm installs update through apt, dnf or the AUR; a Linux ZIP updates by hand. Agent providers require their own installation and authentication.
