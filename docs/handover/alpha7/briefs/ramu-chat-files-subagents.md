# Brief (pending start): Ramu's chat: Files panel and subagents
Title: Ramu's chat: Files panel for the Ramu folder, and subagents for reading and research
Project: ramu · goal: pushed to origin/main with pnpm checks + desktop smoke test passing

The person: "should main chat also has explorer, etc? since it also has folder. and should it can run "subagent" or not its all up to you, do all based on your recommendation"

1. **Files for Ramu's chat** (desktop and phone):
   - The chat works in the person's Ramu folder, where they drop files and find what Ramu makes. Show the same Explorer and Search panels that threads have (apps/web/src/sidebar/ExplorerPanel.tsx, SearchPanel.tsx), rooted at the Ramu folder: open, reveal, drag files in, rename, and move to Ramu's trash.
   - No Source Control or Changes panel, since the folder isn't a repo. Instead, a "Changes" list of what the chat did there (files_backup and files_trash steps, files it made), each with Undo.
   - Topics share the folder. A file the chat makes is linked in its reply and highlighted in Files.
   - Project folders are not shown here. They stay read-only to the chat and are reached through their threads.
2. **A terminal for the chat:** it already runs host chores, so show its background commands and a terminal rooted at the Ramu folder, like threads have.
3. **Subagents for Ramu's chat:**
   - Allow them for reading and research only: web research, reading many files or logs, and comparing threads, with the conclusion returned and the context kept small. Show them as helpers in the chat, as threads show theirs.
   - Rule, in agent guidance and docs: a subagent never edits a project. Anything that changes a project, runs longer than a couple of minutes, or needs its own model or host is a thread.
   - Subagents count against room like helpers do. Use the orchestration thread's weighted room if it's on main.
4. Docs, Indonesian strings, tests, and light and dark screenshots.

Coordination: "Ramu's chat: no goal tools; follow-ups" (d4caeb76) is changing the chat's tools and guidance, so build on it once it's on main. The Navigation and Work sidebar threads may change panels.
