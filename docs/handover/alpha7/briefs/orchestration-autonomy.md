# Brief: Orchestration and autonomy (pending: blocked by the 8 starts/hour cap)
Title: Orchestration and autonomy: automatic thread start, no hourly cap, smarter line, auto-run tools
Project: ramu · goal: pushed to origin/main with pnpm checks + desktop smoke test passing · requestId orchestrator-2026-12-07b

The person's words:
- "auto resource management also need to be enhance … since now we have orchestrate the thread"
- "just make all about thread tool orchestator better"
- on the hourly cap error: "it should work since we already has waiting for room feature"
- "i want it also to have automatic thread start"
- "and other tools that can be auto start too without human intervention? add this too"

A. Automatic thread start: start first, offer Undo.
   - Overlap is judged by declared scope. On a real overlap, route the work to the running thread or start after it, with no card.
   - Afterwards, one card: "Started N · Stop · Undo".
   - Ask only for outward actions, loops, paid fallbacks, or real product decisions.
   - Work Ramu notices itself gets a one-tap Start, and corrections teach it what to start automatically.
   - A per-project setting: "Start threads: Automatically / Ask me".
B. No hard hourly cap. Extra starts join the waiting line, and a loop guard holds only runaways. Review the message cap the same way.
C. Smarter line and room:
   - priority with reasons
   - offload to a paired host
   - weighted room, with the automatic agent limit tuned from what the host has observed
   - provider usage
   - reclaim what idle threads hold
   - a Capacity view
   - place in line, reason and host in thread_start, thread_list and thread_status; a multi-part start never partially fails
D. Autonomy policy: one risk-based table in shared code, replacing toolApprovals.ts's ad-hoc sets. Documented in security-model.md, shown in Settings, with per-project overrides and an activity list with Undo.
   - Automatic, no card: thread_start, thread_message, thread_done, thread_continue_in_worktree; dev servers, tests and builds in the thread's own checkout; the thread's own test device; localhost and public browsing; artifacts; project memory; files_backup and files_trash; rerun checks; routine_run_now; skill_find and tool_suggest; Ship to main when the project's finish line says so.
   - Automatic with an Undo card: routine create and update (paused unless asked); non-security settings; catalog skill and plugin installs; project_create; ci_setup; pull_request_open only when Ship's finish line is a PR (the person's rule: no PRs unless asked); thread_archive by the chat only when the person asks to tidy up.
   - Always ask: messages to people, comments on others' PRs, merges outside Ship, public publishing, payments, deleting remote data, personal-app computer use, sign-ins, sudo, secrets, force.
Boundaries: step 9 owns the command queue. The Waiting-for-room thread owns the waiting UI. Lifecycle 3/5/6 owns declared scope. Approvals owns cards and checks.
Report the before and after measurements, the final policy table, and light and dark screenshots.

E. Additions after the person asked "make it more autonomous to enhance DX but still human in the loop when needed":
1. thread_update: one tool to change a thread's brief, title, priority, host, model or state (waiting, running, done, cancel). It replaces thread_done/thread_reopen/thread_unarchive as separate tools; keep the old names working as aliases until a later release. thread_archive stays for the person (and for the chat only when the person asks).
2. Automatic coordination: when a thread starts, Ramu tells running threads whose declared scope overlaps ("X also changes Y"), and the new thread gets theirs, so briefs don't need hand-written coordination notes.
3. A landed-on-main signal: reports and thread_status say "landed on main as <sha>" (or "pushed, not on main"), so the chat doesn't verify with git by hand. This ties into the Deliver step (step 4) if it's on main.
4. Decisions with a default: ask_user can carry a recommended option and "go ahead with it after <time> if unanswered". Allowed only for reversible choices; independent work continues meanwhile, and the outcome is shown with Undo.
5. A request budget: the after-the-fact start card shows the estimated usage for the request. Past a per-request limit (a setting), Ramu asks before starting more.
6. Remove MAX_MESSAGES_PER_HOUR as a hard refusal; the loop guard covers it.

F. Evidence measured 2026-12-07 13:54 on this Mac (16 GB, 8 cores, alpha.6, automatic agent limit):
- 9 ramu threads plus Ramu's chat ran at once, with load average 35.8 / 28.6 / 23.9 (about 4.5× the cores). Free memory was 45%, and agent processes held about 3 GB in total.
- The top CPU user was one thread's `expo start --web --clear` at about 340–460%. Agents themselves used 10–20% each.
- So memory isn't the limit; the processor is. The rule "a start held only by a busy processor goes ahead after a while" let the whole line in at once once that time passed.
Fix:
- No flood: release waiting starts one at a time, at least N seconds apart, while the load is above the core count.
- Count heavy commands (dev servers, bundlers, builds, test suites) as room alongside step 9's queue.
- A long-running dev server or bundler a thread left running counts until it's stopped, and reclaim stops idle ones first.
- The automatic agent limit uses both cores and memory, and adapts to the observed load.

G. Balance tokens and usage across providers (the person: "make it better like it all should balance about the tokens, etc").
Evidence, 2026-12-07: every thread Ramu's chat started inherited its model (Claude Opus 5.5, high effort). So 9 threads burned one Claude plan while Codex (GPT-6-Luna) sat at about 3% and Antigravity (Gemini 4) was unused. When to switch was unset (only at the limit). planLimits.ts watches usage, and the roadmap mentions cost-aware Auto.
Build:
1. A model per part by the size of the task. thread_start picks a model and effort per part when the caller doesn't:
   - the strongest model for design, architecture, security and hard debugging
   - a mid-tier model (e.g. Sonnet 5.5, GPT-6-Luna medium) for routine implementation from a clear brief
   - a small model (Haiku 5.5) for lookups, renames, docs and small fixes
   Every choice is shown on the start card, with a one-line reason, and can be overridden.
2. Spread across providers by headroom: route new unattended threads to the signed-in provider with the most remaining window relative to time until its reset. Keep thread affinity: a thread stays on its provider unless it hits the limit.
3. Pacing: from each plan's burn rate, project whether it runs out before reset. If so, slow unattended starts on it, shift work to others, or ask when the only option is paid.
4. Cross-provider review: a part's diff can be reviewed by a different provider (readOnly). Use spare headroom for it.
5. Token hygiene: short reports (step 5) to Ramu's chat; long threads compact before handing off; the chat uses read-only subagents for heavy reading; no duplicate exploration across parts (shared findings pass along via automatic coordination, E2).
6. Visibility: usage per thread and per request (estimated and actual) in the Capacity view and on the start card. A per-request budget, per E5.
7. Settings: "Balance across providers" (on by default when more than one provider is signed in), a per-project preferred and allowed provider list, and "never use paid overage without asking".

H. Learned from T3 Code and Orca (researched 2026-12-07). Adopt:
1. Questions go to the orchestrator first (T3 fork, tannerpolley/t3code#12): a thread's ask_user or permission request goes to the thread or chat that started it. That orchestrator answers it when it's within the person's authorization and the autonomy policy (recorded as answered by the orchestrator, with the reason), or passes it up to the person. Setting: "Let Ramu's chat answer threads' questions and approvals it's allowed to" (Orca has the same idea: "Let coordinators approve worker permission prompts"). The always-ask tier (D) is never answered by an orchestrator.
2. Usage-weighted model choice (T3 fork): rank providers within each model role by weekly headroom relative to time left in the window. This matches G2; the orchestrator can override.
3. @model in the composer and in briefs (T3): "@opus", "@codex" or "@haiku" picks the model for a thread or part without changing the current thread's model.
4. A depth limit instead of an hourly cap (Orca's "Nested worker depth", default 4): limit how deep threads can start threads, not how many start per hour. This feeds B's loop guard.
5. Race: one task on N models in parallel worktrees, compare the diffs and checks side by side, then land the winner and discard the rest (Orca "Race three agents"). It's opt-in per request and counts against the budget (E5).
6. Structured completion (Orca worker_done): every thread's final report carries its outcome, files modified, commits, and whether they landed on main. The scope check (step 6) compares the files modified with the declared scope.
7. Subagents can never have more access than their parent (T3), and stopping a parent stops its children.
Ramu already has, or goes further on: worktrees per thread; other hosts; parts with dependencies (split cards; step 7 adds a board); room and admission by memory and CPU (neither T3 nor Orca documents concurrency limits); a ship queue to main; fallback at usage limits.

I. Already covered by other threads (don't redo):
- Ramu's chat Files, Search, Changes, terminal and read-only subagents: on main, 4d3ffe3d3.
- follow_up and follow_up_cancel for every thread (wait for several threads to report without polling): being done by thread d4caeb76.
- One lifecycle state, short reports, declared scope: fa336bc45. Heavy-command queue: 57b905e88. Waiting-for-room UI: e8743270c, 900f774cd. Approvals with action and data checks: 1fdea2980.

J. The person, 2026-12-07: "about orchestrator you ask for me make a recommendation and work on it".
- Ramu's chat and any orchestrating thread decide product and design choices with their own recommendation and proceed. They state the choice in one line, with Undo where possible, instead of asking.
- E4 ("decisions with a default") becomes the default behavior for orchestrators: no waiting, unless the choice is in the always-ask tier (D) or the person reserved it.
- Update the agent guidance for Ramu's chat and threads that start threads to match. Questions that reach the orchestrator from child threads (H1) are answered the same way.
