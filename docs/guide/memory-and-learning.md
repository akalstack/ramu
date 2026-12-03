# Memory and learning

Ramu carries what your agents learn from one thread to the next, across every provider.

## Shared memory

Agents read and save notes that apply to one project or to all projects. **Settings → Memory & learning → Shared memory** (on by default) lets you browse, search, edit, archive and restore them, with full history. An agent never rewrites or archives a note you wrote or confirmed. Don't store credentials there: memory can reach any provider you use.

Every new thread starts with your own preferences and corrections, and any note marked essential, quoted in full, so they apply whatever the task is. If there are too many to quote, the rest are listed first by title. Other notes appear as titles the agent opens when needed: all of them while they fit (roughly 150), otherwise the most important and recently used. Each message you send also lists up to five notes whose titles or tags match it, so the agent finds them without searching.

**Memory cleanup** runs daily when enough has changed. It merges duplicates, archives outdated notes and renames agent-written notes whose titles don't say when they apply. **Tidy up now** (**Settings → Memory & learning**) runs it and any waiting learning reviews at once.

### On your other hosts

Each host keeps its own notes, since most are about that machine and its projects. With **All hosts** chosen at the top of Settings, the list shows every connected host's notes, each marked with its host (**This host** for this computer), and a **Host** filter narrows it to one. Edits, archiving and restoring apply on the note's host. **Add** saves on the host the list is filtered to, or on this host. **Import…** needs one host chosen.

- **About you** notes (your role, language, style and preferences, for all projects) follow you: while the desktop or phone is connected to several hosts, a note you add, edit, archive or restore on one is changed the same way on the others. When two hosts changed the same note, the latest change wins. Under **All hosts** such a note shows once, marked **Every host**.
- **Copy to host…** on any other note sends it to one connected host you choose, where it says **Copied from** the host it came from. A project's note goes to the project with the same name on that host. Copying it again later updates that copy. Notes for an identity stay on their host.

### Import from another tool

**Import…** (**Settings → Memory & learning**, on the desktop) brings in notes you already have elsewhere. No model reads them, and the other tool's files aren't changed.

- **Found on this host** lists the agents and memory tools whose notes are there, so you can move to Ramu without starting over:
  - **Claude Code:** your `~/.claude/CLAUDE.md` (one note per heading) and the notes Claude Code saved for each project, each going to the project whose folder it was saved in, or with the same name.
  - **Codex:** `~/.codex/AGENTS.md` (or `AGENTS.override.md`, which Codex reads instead) and its `memories` folder.
  - **Gemini CLI:** `~/.gemini/GEMINI.md`, with each fact it saved under **Gemini Added Memories** as a note of its own.
  - **OpenCode:** `~/.config/opencode/AGENTS.md`. **Windsurf:** its global rules. **Cursor:** the Cursor app's User Rules (Cursor keeps its memories in its own account, so they aren't on the host).
  - **Hermes Agent** (with its profiles), **OpenClaw** (`USER.md` and `MEMORY.md`, not the daily logs), **claude-mem** (observations, not session summaries), **Engram** and **basic-memory**.

  Each agent's instructions come in as guidance on how to work, and notes about you as notes about you. Ramu honors `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `XDG_CONFIG_HOME` when they are set.
- **A file or folder** takes a path on the host: a Markdown file (one note per heading), a folder of Markdown notes such as a vault, the MCP memory server's `memory.jsonl`, or a claude-mem or Engram database.
- **Another tool**, such as mem0, Letta or agentmemory: **Add the skill** gives your agents the `import-memories` skill. It turns that tool's memories into a file, which you then open under **A file or folder**. This step uses your model.

You review the notes before anything is saved, grouped by the project they are about. Notes go to the project with the same name here. When none matches, or more than one does, choose **All projects** or a project, or they aren't imported. Notes with the same text as one you already have, even archived, aren't listed again. Notes that look like they hold a credential are left out. One import lists up to 500 notes, and a note longer than 4,000 characters is split.

Imported notes say where they came from. Because you didn't write them in Ramu, they work like notes agents save: cleanup can merge them, and unused ones are archived. Edit one to keep it as yours.

To bring over skills, use **Customize → Skills → Add → From another agent…**. It lists your own skills on that host from Hermes, OpenClaw, Claude Code, Codex, Gemini CLI, OpenCode, Cursor and the shared `~/.agents/skills` folder, each once even when several agents link to it. Skills already in Ramu and ones an agent came with aren't listed, and each opens the usual install review.

## Learning

**Automatic learning** offers **Off**, **Ask me first** and **Save automatically** (default). Once a thread's task is finished (it has been quiet for 15 minutes, or you mark it done), Ramu reviews the whole task and saves memories and reusable skills. A line under the turn it learned from says what it saved, such as "Learned 2 notes · 1 updated skill", with **Undo** and **Details**. Undo takes back exactly what that review saved and leaves alone anything changed since.

- **Save automatically** saves notes, new skills and changes to existing skills at once, and the line offers **Undo**. A review proposes at most one new skill.
- **Ask me first** saves nothing until you choose **Apply** or **Dismiss** on the line.

Reviews waiting for you are also listed at the top of **Inbox → Learned**, on the desktop and the phone, and count toward its tab. Reviews wait until no agent is working, share a daily limit (five by default) and skip tasks with nothing new. A review that fails is tried once more on its own.

## Session checkpoint

Each thread keeps a short checkpoint of its progress (objective, done, verified, open, next). When another model takes the thread over and the whole conversation doesn't fit, Ramu shortens the conversation and adds the checkpoint if there's room. It isn't sent when the whole conversation fits or the model resumes its own session. The **Checkpoint** chip in the thread header shows it, and **Edit** corrects it. It's saved in both learning modes, without waiting for approval. Learning reviews write it. When a provider is close to its limit and the thread can switch automatically, Ramu can also refresh it without a review, up to 20 times a day across all threads.

Every proposal is checked for credentials before it can be saved. Model-written learning can be wrong, so your own notes and current instructions always outrank it.

## Skills

- **Customize → Skills** lists the skills you wrote and the ones you installed. As you type it searches the open directory at [skills.sh](https://skills.sh), with its most installed skills under **Popular on skills.sh**. Clicking a skill opens its details, or its install review when you don't have it yet (same as **Install** on its row).
  - The install review shows SKILL.md (what every agent is told) formatted, with **Show source**, and a list of the skill's other files. Each file opens on a click, and scripts are marked. It also shows which **Agents** (every agent by default) and **Projects** (all projects by default) use the skill, and **Check with AI**, a safety read of its instructions and scripts by the host's maintenance model. An update marks the files it adds or changes.
  - A skill's details show the same files under **Show what it tells agents**, with the same **Agents**, **Projects** and safety check, and let you update, copy, turn off or remove it.
  - **Add** writes a skill or installs one from a repository, address or folder. **Advanced** keeps copies' source changes and supporting files.
- **Ramu's skills** are the ones Ramu learns or you write. **Customize → Skills** lists them under **Learned by Ramu**, with their history. Each shows the projects and providers it applies to. They load through each provider's own skill system for that thread, without touching your provider folders. Pin a skill to keep it from being archived.
- **Installed skills** come from skills.sh, a repository, URL or folder (**Customize → Skills**, or ask the agent). You approve the files first. Its scripts come with it, since its instructions call them, and Ramu never runs them itself. Each card names its source, and **Update** brings in changes from there.
- **Your skills** are ones you write by hand, or ask the agent to write ("save this as a skill"): it shows the text and adds the skill once you approve. Learning never changes them. **Edit a copy** makes an editable copy of an installed skill. The copy says what it came from, and changes to that source reach it only after you review them.
- **On your other hosts:** **Available on** in a skill's details sends an installed skill, or one you wrote, to your other hosts for review there ([On your other hosts](plugins.md#on-your-other-hosts)). Learned skills stay with the host that learned them.
- **Skills in your provider folders and projects** are listed under **Settings → Agent setup** (desktop and phone), with which providers load each one and the files it comes from. Two places holding different content under one name are flagged.

## What Ramu learned

A periodic summary (weekly by default) of what learning saved, merged and archived, listed in **Inbox → Learned**. **Looks good** dismisses it. Typing in its box starts a review thread that can fix memories and skills with your approval.

## Recalling past work

**Recall past conversations** (on by default) lets agents search earlier threads in the project and open the original messages. It searches locally, with no model call.
