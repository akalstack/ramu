# Memory and learning

Ramu carries what your agents learn from one thread to the next, across every provider.

## Shared memory

Agents read and save notes that apply to one repository or to all repositories. **Settings → Memory and learning → Shared memory** (on by default) turns this on or off. **Customize → Memory** lists the notes: search and filter them, open one to read it in full, and add, edit, archive, restore, delete or import them, each with its full history. `/memory` in the message box opens it, and so does **Saved memories** in Settings. An agent never rewrites or archives a note you wrote or confirmed. Don't store credentials there: memory can reach any provider you use.

Agents keep one fact per note, short enough to read at a glance (under about 600 characters), and save only what a later thread needs and can't read from the code, git history or `AGENTS.md`: not how a bug was fixed, one-off task details or state that changes, such as the current branch or a version. How you want agents to work (how to reply, when to commit, push or release) is saved for all repositories, unless it is about one repository. A note on a topic that already has one updates it instead of adding another.

A note rests on what you said or what a tool showed, never on a guess about you. A request for one time stays one: "skip the tests this time" doesn't become "never run tests". A preference is saved when you mark it as general ("always", "from now on", "remember"), state a standing like or dislike, or correct how agents should work. Before finishing a task, agents save what is still missing by the same rules.

Every new thread starts with your own preferences and corrections, and any note marked essential, quoted in full, so they apply whatever the task is. If there are too many to quote, the rest are listed first by title. Other notes appear as titles the agent opens when needed: all of them while they fit (roughly 150), otherwise the most important and recently used. Each message you send also lists up to five notes whose titles or tags match it, so the agent finds them without searching. When a message reads like a standing preference or correction ("from now on…", "never…", "next time…"), the agent is also reminded to save it then instead of leaving it for the end of the task.

### What a turn used and saved

When a turn's work is done, one row at its end says what it did with your memory, on the desktop and the phone: **Saved 2 notes · Learned 1 new skill**, with **Used 1 note** beside it. A single note or skill is named instead of counted, and a turn that only used notes says so: **Used your note: …**. A note counts as used only when the agent read it and then went on working, or cited it in its reply when following a note it was given; Ramu removes the citation from the reply.

Open the row to see each item on a line of its own:

- **Saved** and **Used** notes open in **Customize → Memory** when you choose their title.
- **Undo** on a saved note archives it, or puts back the text it had before the turn rewrote it. It leaves the note alone if it changed again since.
- **Not relevant** on a used note ranks it lower for requests like this one. The note stays as it is for other work.
- **Learned** items have **Details** and **Undo** (see [Learning](#learning)).

**Memory cleanup** runs daily when enough has changed. It merges duplicates, archives outdated notes, renames agent-written notes whose titles don't say when they apply, splits agent-written notes longer than about 800 characters or holding several unrelated facts into one note per fact, and moves a preference about how agents should work from one repository to all repositories. It never changes a note you wrote or marked essential; **What Ramu learned** names your long ones so you can split them yourself. **Tidy up now** (**Settings → Memory and learning**) runs it at once. When it last ran, or why it failed, is beside its switch.

### On your other hosts

Each host keeps its own notes, since most are about that machine and its repositories. With several hosts connected, the desktop's list shows the notes of the host picked beside **Customize**, where **Add** and **Import…** save too, and its **Host** filter shows, with **All hosts**, every connected host's, each marked with its host (**This host** for the one picked). A host that can't be reached is named, and the others stay usable. Edits, archiving and restoring apply on the note's host. While the picked host is away, the list shows the others' notes, and **Add** and **Import…** wait for it.

- **About you** notes (your role, language, style and preferences, for all repositories) follow you: while the desktop or phone is connected to several hosts, a note you add, edit, archive or restore on one is changed the same way on the others. When two hosts changed the same note, the latest change wins. Under **All hosts** such a note shows once, marked **Every host**.
- **Copy to host…** on any other note sends it to one connected host you choose, where it says **Copied from** the host it came from. A repository's note goes to the repository with the same name on that host. Copying it again later updates that copy. Notes for an identity stay on their host.

### Import from another tool

**Import…** (**Customize → Memory**, on the desktop) brings in notes you already have elsewhere. No model reads them, and the other tool's files aren't changed.

- **Found on this host** lists the agents and memory tools whose saved notes are there, so you can move to Ramu without starting over:
  - **Claude Code:** the notes it saved for each repository, each going to the repository whose folder it was saved in, or with the same name.
  - **Codex:** its `memories` folder. **Gemini CLI:** each fact it saved under **Gemini Added Memories** in `~/.gemini/GEMINI.md`, as a note of its own.
  - **Hermes Agent** (with its profiles), **OpenClaw** (`USER.md` and `MEMORY.md`, not the daily logs), **claude-mem** (observations, not session summaries), **Engram** and **basic-memory**.

  Instruction files such as `CLAUDE.md` and `AGENTS.md` aren't memories: each provider reads its own, and **Settings → Permissions** lists them. Ramu honors `CLAUDE_CONFIG_DIR` and `CODEX_HOME` when they are set.
- **A file or folder** takes a path on the host: a Markdown file (one note per heading), a folder of Markdown notes such as a vault, the MCP memory server's `memory.jsonl`, or a claude-mem or Engram database.
- **Another tool**, such as mem0, Letta or agentmemory: **Add the skill** gives your agents the `import-memories` skill. It turns that tool's memories into a file, which you then open under **A file or folder**. This step uses your model.

You review the notes before anything is saved, grouped by the repository they are about. Notes go to the repository with the same name here. When none matches, or more than one does, choose **All repositories** or a repository, or they aren't imported. Notes with the same text as one you already have, even archived, aren't listed again. Notes that look like they hold a credential are left out. One import lists up to 500 notes, and a note longer than 4,000 characters is split.

Imported notes say where they came from. Because you didn't write them in Ramu, they work like notes agents save: cleanup can merge them, and unused ones are archived. Edit one to keep it as yours.

To bring over skills, use **Customize → Skills → Add → From Hermes or OpenClaw…**. It lists your own skills on that host, not the ones that came with Hermes or its hub, and each opens the usual install review. Skills in your providers' own folders, such as `~/.claude/skills`, are listed under **Customize → Skills** already.

## Learning

**Skill learning** (**Settings → Memory and learning**) decides whether agents save skills on their own: **Off**, **Ask me first** or **Save automatically** (default). It covers skills only; notes follow **Shared memory**.

Before an agent finishes a task, it saves what it learned about doing that kind of task, in the same turn and without another model run. In a long thread it does so after each piece of work. It saves only when you corrected how this kind of task is done, when something failed or had to be looked up and it found what works, or when a skill it followed was wrong or incomplete. Often there is nothing to save. When there is, it works in this order:

1. It corrects a skill it followed, where a step was wrong, outdated or missing.
2. Otherwise it improves another learned skill that covers the same kind of task, after reading it.
3. Only when no skill covers it does it save a new one.

A skill is a procedure of several steps that worked in the thread and will recur, such as a release or a test setup. It is written for the kind of task, without pull request numbers, dates or ticket IDs. Your correction about how to do that kind of task goes into its skill, and a general preference goes into a note.

- **Save automatically** saves at once. The turn's [memory row](#what-a-turn-used-and-saved) says **Learned** with the skill's name, or **Fixed while in use** for a correction. Open the row for **Details** and **Undo**. Undo leaves alone a skill changed since.
- **Ask me first** saves nothing by itself. A card under the turn, such as **Ramu can save 1 new skill**, waits for **Apply** or **Dismiss**. It is also listed under **Decide** in [Needs you](needs-you.md#needs-you), on the desktop and the phone.
- **Off** saves nothing, and agents aren't told to.

Agents never change a skill you wrote, an installed skill or a pinned one. A thread saves at most one new skill and makes at most three corrections a day; all threads together save at most ten times a day. One change per skill waits for you at a time.

When something failed at least twice in a turn and then worked, or a step failed after the agent loaded a learned skill, Ramu reminds it once in that turn to consider saving what it found. The reminder takes no turn of its own and shows no message. Cursor agents, and agents that have to stop to take a message, get none.

Each turn that follows a skill counts as a use, so a skill you rely on isn't archived for being unchanged.

Every skill is checked for credentials before it can be saved. What agents learn can be wrong, so your own notes and current instructions always outrank it.

## Skills

- **Customize → Skills** lists the skills you wrote and the ones you installed. As you type it searches the open directory at [skills.sh](https://skills.sh), with its most installed skills under **Popular on skills.sh**. Clicking a skill opens its details; one you don't have yet opens a short card with where it comes from, and only **Install** fetches its files for review.
  - The install review shows SKILL.md (what every agent is told) formatted, with **Show source**, and a list of the skill's other files. Each file opens on a click, and scripts are marked. It also shows which **Agents** (every agent by default) and **Repositories** (all repositories by default) use the skill, and **Check with AI**, a safety read of its instructions and scripts by the **Upkeep model** (**Settings → Models**). An update marks the files it adds or changes.
  - A skill's details show the same files under **Show what it tells agents**, with the same **Agents**, **Repositories** and safety check, and let you update, copy, turn off or remove it.
  - **Add** writes a skill or installs one from a repository, address or folder. **Copies and supporting files** keeps copies' source changes and supporting files.
- **Ramu's skills** are the ones Ramu learns or you write. **Customize → Skills** lists them under **Learned by Ramu**, with their history. Each shows the repositories and providers it applies to. They load through each provider's own skill system for that thread, without touching your provider folders. Pin a skill to keep it from being archived.
- **Installed skills** come from skills.sh, a repository, URL or folder (**Customize → Skills**, or ask the agent). You approve the files first. Its scripts come with it, since its instructions call them, and Ramu never runs them itself. Each card names its source, and **Update** brings in changes from there.
- **Supporting files.** A skill is a folder in the [Agent Skills](https://agentskills.io/specification) layout: beside SKILL.md it can hold `scripts/`, `references/` and `assets/`, which its instructions name by relative path. Skills Ramu learns and skills an agent writes when you ask can carry up to 12 such files (16 KB each, 64 KB together). Ramu never runs them. You read every file of a written skill on its approval card. A learned skill that adds or changes a script waits for you even with **Save automatically**: **Read script, then apply** shows it first. Copies keep a script's executable bit, on every provider and host.
- **Your skills** are ones you write by hand, or ask the agent to write ("save this as a skill"): it shows the text and adds the skill once you approve. Agents never change them on their own. Ask the agent to change a skill and it shows the new text on a card and saves it once you approve; an installed or learned skill is saved as your own copy. **Edit a copy** makes an editable copy of an installed skill. The copy says what it came from, and changes to that source reach it only after you review them.
- **On your other hosts:** **Available on** in a skill's details sends an installed skill, or one you wrote, to your other hosts for review there ([On your other hosts](connectors.md#on-your-other-hosts)). Learned skills stay with the host that learned them.
- **Skills as helpers:** start a line of a message with `@` and a skill's name, such as `@reviewer check this`, and the agent runs that skill as a [helper](working-with-agents.md#helpers-on-a-named-model). **As a helper** in a skill's details picks its **Model** and **Effort** and turns on **Only reads**; **Inherit** follows the thread that asks. The skill's row names them, such as **Opus 5.5 · High**. Ask the agent to set them too ("make a reviewer skill that runs on Opus and only reads"). An installed or folder skill reads `model`, `effort` and `read-only` from its SKILL.md frontmatter (`inherit` is the same as leaving one out); an update keeps what you set. Ramu doesn't add these to the SKILL.md it gives providers.
- **Skills in your provider folders and repositories** are listed at the end of **Customize → Skills** (on the phone, **More → Customize → Skills**), with which providers load each one and the files it comes from, and a switch that shares it with all of them. Two places holding different content under one name are flagged.


## Recalling past work

**Recall past conversations** (on by default) lets agents search earlier threads in the repository and open the original messages. It searches locally, with no model call, and each thread it finds comes with the request that thread started with and its latest report, so the agent knows what the thread was about before opening it.

Give an agent a link to a thread on a [linked host](remote-hosts.md#from-the-desktop-app) and it reads the thread there, without changing it: its state and latest report, and its messages when **Recall past conversations** is on at both hosts. Your message tells the agent which host has it. Both hosts' [identities](identities.md) apply, and secrets are removed before anything is sent. Search stays on this host. The host that has the thread must allow it with **Can read threads here by link**. When the thread can't be read, the agent is told why: that switch is off, the host can't be reached or needs an update, the thread belongs to another identity, or no linked host has it.
