# Agents

How a thread's agent works, how to bring in other models, and how work spreads across threads and hosts.

## Changing the model

Pick another model while a turn runs and Ramu waits five seconds (**Apply now** or **Cancel**). Idle threads switch at once. When the new model can't resume the old session, Ramu hands it the conversation so far (a **Context handoff**). A change the provider can't take leaves the current model running.

Codex models and the Claude models that have fast mode (Opus and Fable) offer **Standard** and **Fast** in the model picker. Fast answers sooner at a higher usage cost. On Claude it's Claude Code's fast mode, set per thread: a thread on Standard never picks up a fast mode saved in Claude Code's own settings.

## Suggested next message

After a turn ends, the empty message box shows one likely next message in grey, such as "Run the tests" or "Commit this and open a pull request". **Enter** sends it as it is, and **Tab** puts it in the box to edit first. A long one ends in “…”; rest the pointer on it to read it in full. Typing anything hides it, and **Escape** hides it until the next turn. On the phone it is the message box's placeholder: **Send** sends it as it is, the pencil beside Send puts it in the box to edit, and typing writes your own instead.

- It is a small request of its own: the **Background model** (**Settings → Models**), at its lightest effort, reads only the end of the conversation, about the last exchange, so a long thread costs no more than a short one. The request also says what Ramu knows: the thread's goal, whether there are uncommitted changes, and the background commands and helpers still running. While those run, or a goal is active, the agent carries on by itself, so the suggestion leaves out the steps it will take anyway and offer only what you might add, such as a change of plan or another task.
- It is made only for a thread you have open, once per turn, and the desktop and the phone show the same suggestion. Coming back to the thread shows it again at once.
- Nothing is suggested while the agent works or waits on you, after a turn that failed, was stopped or hit a usage limit, while messages are queued, or when no next step is clear.
- **Settings → Threads → Suggest next message** turns it off.

## Compacting a long Claude thread

Claude keeps a thread's conversation in its prompt cache for an hour on a subscription and five minutes on an API key. Once a Claude thread over 200K tokens has sat idle longer than that, its next message re-reads the whole conversation at full cost. The composer then shows **Compact · 240K** beside Send, and Send becomes **Compact and send**: Ramu sends `/compact` and your message runs right after it, against the summary. Select the chip to switch to **Keep · 240K** and send with the full history. The choice applies to that one message.

Ramu uses the cache lifetime Claude reported for the thread's last reply, or an hour when it has none. The chip doesn't show while a turn runs or waits for your answer, for a command, an edited message or a model change still to apply, or for other providers. The host keeps each thread's last reading, so the chip still shows after Ramu restarts. It works the same on the desktop and the phone.

## Usage limits and fallback

**Settings → Models → Provider fallback** is an ordered list of provider and model pairs, best first. When a model hits its limit, the thread moves to the next one with room, carrying the visible conversation (never private reasoning). Switch at the limit (default) or earlier at 80, 90 or 95%. Once a usage reading shows the model it left has room again, the thread switches back before your next message (never mid-turn) and gets what happened in between. A model or login you picked yourself, or a provider held in the composer, is never switched back.

**When a usage limit is reached** offers **Switch to another model**, **Wait on this model** or **Stop and let me decide**. When every option is limited, the thread waits with **Limit reached · resumes around …**, says that new messages are queued, keeps them and continues at the reset, even after a restart. **Try again** checks right away. A limit is never a failure.

Every enabled account of a provider is tried before another model.

## Sub-agents

A provider's own sub-agents (Claude's Agent tool, Codex's sub-agents and the like) split work inside the thread. Ramu leaves them to the provider and shows them. Each sub-agent is one line in the thread: a status dot on its model's icon, its name, what it is doing (or the first line of its report once it has finished) and how long it has run. Several started together are one line, **N agents** with how they stand (such as **2 running · 1 done**), closed until you open it; the thread remembers that choice while the app runs. Open a sub-agent to read it, and to message or stop it where its provider allows: on the desktop it opens beside the thread, as an aside does, and on the phone on its own screen. A message to a sub-agent shows as soon as you send it. If it cannot be sent, it goes back into that sub-agent’s message box, above anything you have typed since; each sub-agent keeps its own unsent text. Stopping the thread stops its sub-agents.

A sub-agent's conversation reads like the thread's: what it was asked opens it as your message would, its work folds into **Worked for** once it finishes, and its report is its answer. While sub-agents work, the **N running** chip above the message box lists them first with **Stop**, then the five most recent finished ones, and keeps older ones under **Earlier agents**, on the desktop and the phone alike.

- A sub-agent that stops at a usage limit, in a thread with fallback on, continues as a [thread of its own](#threads-started-by-agents) on the next account or model in the thread's fallback order, with what it had done so far. Its line says where it went.
- For a second look by another model or provider, the agent starts a read-only thread on that model (`thread_start` with `readOnly` and `model`; `agent_models` lists each provider's current models). It reads the thread's checkout in place, can't change it, and reports back here.

## Abilities

Some providers can do things others can't. Codex can search the web and, on logins that offer it, make images. Claude can search the web. When a thread's provider lacks an ability, its agent asks Ramu, which runs just that step on one of your signed-in providers that has it and hands the result back. The thread keeps its own model.

- **Tools:**
  - `generate_image` and `edit_image`: one to four images, saved as attachments of the thread.
  - `web_search`: an answer with cited sources.
  - `read_long`: one question about files in the thread's folder or pasted text, up to about 1.2 million characters, on the model with the largest context window.
  - `make_music`, `make_sound`, `speak` and `make_video`: background music, a sound effect, a scene's narration in a voice for a motion, or a 3 to 15 second video clip with sound. No signed-in provider here makes these, so they run on a media account (below), a plugin's service (the Higgsfield plugin makes video on your Higgsfield account), or an MCP connector tool you map to music, sound effects, speech or video. A plugin's service spends its credits, so the first call to it in a thread asks on a card naming it. An MCP connector tool's license words stay on the row.
  - `read_image`: one question about one to four images from the thread's folder or attachments, on Codex or Claude, for a thread whose own model can't see images. Its live check sends a small picture of one color and asks which color it is.

  Each call is one bounded run with no files, shell, Git or MCP, and only the caller's prompt and the inputs it names are sent. A thread whose own provider has the ability natively doesn't get the tool and uses its own. `agent_models` lists which provider offers each ability on this host.

- **In artifacts:** a page or doc can use an image made or edited this way. The agent names the image's attachment for one of the artifact's files and the host embeds its bytes. Only an image attachment that thread holds (one you sent or one an ability made there) can be named.
- **The row:** each call shows as one row on the desktop and the phone, such as **Image made with Codex**. It has the model, time, tokens, the reported cost, **chosen as the cheapest good enough** when Auto picked it over a pricier provider, what was sent, and the result: the image (open it full size), or the answer and its sources. **Make another** runs the same request again, and **Use another provider** runs it on a different provider. When no provider has the ability, the agent is told to carry on without it and say so. The row then offers **Set up a provider**, or **Add a media key** (opening **Media** under **Settings → Accounts and providers**) for video, speech, music and sound effects.
- **Settings → Models → Abilities:** each ability is **Auto**, one provider and model, or **Off**.
  - **Auto** tries every provider whose check passed, cheapest good-enough one first. Each check scores the provider on fixed sample tasks with known answers: five sites to find, five notes to recall from a document of about 50,000 tokens, and three pictures to make (such as three blue circles), which the same login then reads back with no tool and answers two questions about. A provider within 20 points of the best score counts as good enough.
  - A subscription with room comes before an API key, and an API key before one whose cost was never reported. An API key's cost is the middle of what its recent calls reported. Image editing has no scored sample, so every provider that passed counts as good enough for it, and ties keep your fallback order. Each provider's row shows its score and **Subscription** or its typical cost per call.
  - The phone shows these choices read-only. **Ask before using another provider** (off by default, also on the phone under the **Change settings** permission) turns each call that would run on a provider other than the thread's into an approval card naming the provider and what is sent.
- **Media:** video, speech, music and sound effects run on a media service with your own API key, billed to that account: **Google Gemini** (video with Omni Flash, speech, music with Lyria) and **ElevenLabs** (speech, music, sound effects). Save a key under **Media** in **Settings → Accounts and providers** (**Add a key** under **Settings → Models → Abilities** opens it). The key is checked against the service before it's kept, stays in the host's OS credential store and goes only to that service. Each ability then offers the service by name. **Auto** uses the first connected one that makes it, after your signed-in providers and before an MCP connector tool offered to Auto. The row says **Video made with Google Gemini** and that it ran on your key. **Ask before using another provider** asks first, naming the service and that the call is billed to that account. Only the prompt or words are sent. The phone's **Providers** page shows which services are connected. Keys are pasted only on the host's own computer. When Antigravity signs in with a Gemini API key, or OpenCode has a Google key (from its own `/connect` or a key saved on an OpenCode login), Gemini shows as connected with **Uses your Antigravity key** or **Uses your OpenCode key**, so the key is entered once for both. Antigravity's key is used when both have one. A key saved under **Media** first signs Antigravity in under **Gemini API key** with nothing typed.
- **Limits:** at a usage limit, a call moves to the next provider with the ability, on that provider's chosen login. It never moves to another subscription login on its own, and when every provider is limited the call is refused with a clear message. `web_search` on **Auto** falls back to Ramu's own keyless search. Each call shows in **Activity** while it runs and counts in usage under the provider that ran it.
- **3D models:** `make_model` makes a GLB model from a description or an image (concept art from `generate_image`, a photo of a sketch), with `detail` (`low` about 5,000 triangles, `medium`, `high`), `textured` and `rigged`.
  - It runs on a 3D service a plugin maps to **3D models**, such as the Meshy or Tripo plugin. No signed-in provider makes models, so with none added the agent offers to find one with `plugin_search` and add it with `plugin_install`.
  - Each call spends the service's credits, so Auto uses the plugin's tool only after you approve the first model in a thread, on a card naming the service. Later models in that thread don't ask again.
  - The service works on a task for one to five minutes. Ramu asks its status tool every few seconds (Stop ends the wait, which gives up after ten minutes), downloads the file only from an origin the plugin declares, up to 100 MB, and keeps it only when it's glTF.
  - The model is an attachment of the thread with the service's preview image. In a project it's also written to `assets/models/<name>.glb`.
  - Its check reads the account's balance instead of making anything. A call stops with the service's own words (and **Open plugins**) when the account has no credits, and the row shows the credits left. Rigging, animation and retexturing are the service's own tools, approved like any MCP connector call.
- **On an MCP connector tool:** image generation, image editing, web search and long reads can run on a tool of an MCP connector you connected (an image, search or document service) instead of a provider. Choose it in **Settings → Models → Abilities**, where approved tools are listed.
  - Ramu sends the tool only the prompt or query. For a long read that's the question with the files' text. For an edit it also sends the images as data URLs in the tool's `image`, `images`, `image_url`, `input_image` or `file` field, and a tool without one is refused. The call goes through the thread's own MCP connector access with its usual approvals, and the row names the server.
  - With the ability on **Auto**, **also try in Auto** offers one such tool after your signed-in providers. Auto reaches it only when no provider could run the call.
  - Before its first use, the first thread that needs it runs the ability's sample through the tool, with the same access and approvals (a sample image, or the five sample sites to find, which gives search tools a score). A tool whose check failed isn't used and is checked again a day later. Settings shows the result.
- **Per project:** a project's `ramu.json` can override these choices, for example to keep a client's project to one provider or turn image generation off there ([Repository settings](configuration.md#repository-settings)).

Which abilities each provider offers on your host is in [Providers](providers.md#abilities).

On the desktop, live work above the message box is one row of chips: **Agents**, **Browser**, **Computer**, **Servers**, **Commands**, **Goal** and **Queued**. A chip opens its card above the row, one at a time, and chips that don't fit move into **⋯ +N**. Things that need you, such as a question or a usage-limit wait, stay full rows above the chips. Near or at a usage limit, a chip above the message box says so and sets **Auto-resume** for the thread; its default is in **Settings → Models**.

**Agents** above the composer lists the sub-agents still running beside the main agent, each with its status and **Stop**. Commands an agent moves to the background are in [Background commands](background-work.md#background-commands). The agents button in the thread's toolbar (a robot, with how many are running beside it) opens every agent the thread has had, running ones first and then finished ones with the first line of each report; ⌘⌥A (Ctrl+Alt+A) opens and closes it, as does the list button in the composer's **Agents**. On the phone the same agents are in the active-agents pill above the composer.

## Review before pull requests

Turn on **Settings → Review before pull requests** to have another model check every branch before its pull request opens. The agent commits its change and asks for the review; a read-only thread reads the same checkout in place, cannot change it, and reports back into the thread as one short message of `path:line` findings, problems first. The agent fixes what it agrees with and then opens the pull request; Ship's steps include the review while the setting is on.

**Review model** picks the model. Left empty, the review runs on a second signed-in provider's default model, so the look comes from a different model; with only one provider it uses the thread's own. A branch that has not changed since its last review is not reviewed again, and later reviews of the same thread continue its review thread while it fits. Changes that touch sign-in, secrets or permissions get the security review skill when one is installed. The review runs even when **Let threads start threads** is off.

## Threads started by agents

An agent can start separate threads you own: a follow-up, the matching change in another project, or several parts in parallel. They appear in **Threads** under the thread that started them, report back when they finish or need you, and keep running if the starting thread stops. A report, or a message one thread's agent sends another, shows in the receiving thread as a card naming the sending thread, with what it said folded and **Open thread** beside it, never as a message from you. The receiving agent reads it in full.

- In Full access, one thread in the same project starts at once. Anything wider shows one approval card.
- Started threads can start one more level, and a thread can start 8 an hour.
- The agent can pick any signed-in provider's model for a thread (`agent_models` lists them); without one, the thread runs the starting thread's model. A **read-only** thread works in the starting thread's checkout in place and can't change files, for a review or a second opinion. A **subject**, such as `review:auth-refresh`, lets a later start on the same subject continue that thread while it still fits.
- If a provider sends a call again after a dropped connection, Ramu doesn't start a second thread or project. The repeated call gets the first result back.
- Asked to build something new, the agent can create the project (`project_create`): a folder beside your other repositories (or in the folder you name), the framework's own generator (Next.js, Vite, Astro, Expo, a Node or Python service, Rails, Go, Rust, Swift, Tauri, Electron or Flutter, or any other framework whose official create command the agent looks up on the web; you always approve those commands, shown with their sources), a `.gitignore`, the stack in `ramu.json` and a first commit.
  - Asked from a thread with no project, that same thread moves into the new project when the turn ends and continues there with a goal checked by the project's build and tests. The next turn starts a fresh provider session that is handed the conversation. Files written before the move stay in the old folder.
  - Asked from a thread in another project, a linked thread starts in the new project with the brief and that goal.
  - Outside Full access it asks first, naming the folder and the generator.
- Asked to work on a repository that isn't a project yet, the agent can add it. A Git URL is cloned beside your other repositories (or in the folder you name) with the host's own Git credentials, and a folder on the host is registered. A project that already has that remote is reused. Outside Full access it asks first. A repository cloned straight into a project's folder, by that tool or by the agent's own `git clone`, joins that project when the turn ends. The Explorer shows it once, as its own checkout, not also as a folder inside the project folder.
- A thread can check on (`thread_status`) and message (`thread_message`) only the threads it started and the one that started it. Ramu's chat manages the host, so it can check on and message any thread here, however it was started. A thread it messages without having started it shows **Followed by Ramu's chat** in its header, and its reports go back to Ramu's chat until you stop that with the × beside it. The message card says **Message from Ramu's chat**. Ramu's chat can't message an archived or deleted thread, or a thread with more access than itself.
- A thread archives itself with `thread_archive` once its work is merged, pushed or otherwise delivered and nothing waits on you. It's archived when its turn ends, so its last message still reaches Ramu's chat or the thread that started it. Ramu's chat can archive any thread here, and a thread can archive the threads it started; anything else is refused. A thread that's running or waiting for you is never archived by another one. A pinned thread, one you chose to keep, and one whose checkout or worktree has uncommitted or unpushed changes are refused unless you asked the agent to archive it anyway. A card in the asking thread says **Archived** with **Undo**; for a thread archiving itself, **Undo** keeps it open. `thread_unarchive` brings an archived thread back.
- A thread whose work is finished but that you may still want at hand, for example to review, is marked done with `thread_done` instead: it moves to **Done** and stops what it still runs, as **Mark done** does. The same threads can use it as `thread_archive`, and a thread marking itself done is marked when its turn ends. Another thread that still runs background commands, servers, helpers, browser tabs or computer use is refused unless you asked the agent to mark it done anyway. A card in the asking thread says **Marked done** with **Undo**, and `thread_reopen` reopens the thread.
- **Let threads start threads** (Settings → Threads) turns this off.

### On another host

Agents start threads on another host once it is linked under **Linked hosts** in **Settings → Hosts and phones** ([Remote hosts](remote-hosts.md#from-the-desktop-app)). Hosts on the same [Ramu account](account.md#your-hosts) link on their own the first time the agent names one, unless that host turned off **Hosts on my Ramu account link without asking**. When the agent names a host that isn't linked yet, the thread shows a card with **Link ‹host›** instead of an error: it links the host the same way, waits while that host decides, and then the agent goes on. **Not now** tells the agent not to retry. On the phone, the card says to link it from the computer the thread runs on, then **Continue**. Every such start asks you first, needs an exact project name, and gets at most that host's **Most access for its threads** (default **Allow edits**), never more than the thread that asked. The agent sees each host's platform and architecture next to its projects, so it can pick a host that can build the task, such as a Mac for an iOS build. `agent_models` with that host lists its own models, and the agent can name one (and an effort) when it starts a thread there. Without one, that host keeps the agent's model when it has it, or uses its own default. A model it lacks runs its default instead, and the agent is told which. See [Security](../security-model.md#host-pairing).

## Ramu's chat and the Ramu folder

Each host has a **Ramu** folder in your home folder (`~/Ramu`), made the first time something needs it. It is an ordinary folder: drop files in it for an agent and find what agents make there.

- **Threads with no project** work in their own folder inside it, named after the thread's title when it first starts (`~/Ramu/Sort Bali photos/`, with " 2" added when the name is taken). Renaming the thread keeps the folder. A thread that already had a folder from an earlier version keeps that one. The thread still works anywhere else on the host its access allows.
- **Ramu's chat** is one long-lived thread per host, titled **Ramu**, that works in the Ramu folder itself and opens as the [**Ramu**](needs-you.md#ramu) place on the desktop and the phone. Its message box has the model and access pickers like any thread's; they set what Ramu's chat itself runs on, while the threads it starts use your defaults, shown on each thread's card with **Change**. Its title has **Find**, and `/new` in its message box starts a new session in the same chat; **Questions** shows under it while any wait. It answers questions about your hosts, projects and threads, does quick chores on the host's files itself, and starts a thread with no project for longer ones. It reads project folders but never changes them: a project change always goes through a thread in that project, and on Claude its file tools refuse to write inside a project or repository folder. Deleted, it is made again the next time it is opened. Its provider session starts over each day, or when its context is 60% full, carrying the last few exchanges; older messages stay in the thread and in session search.
- **Undo for chores.** In the chat and in threads with no project, the agent moves files to Ramu's trash (`files_trash`) instead of deleting them, and copies files it is about to change, system files included (`files_backup`). Ask the agent to undo a step and it puts the files back (`files_undo`). Moving more than 20 files at once asks you first in every access mode. Trash is kept in `~/Ramu/.trash/‹date›/` for 30 days, each step with a `manifest.json` naming where its files came from. Deleting a thread with no project moves its folder to the trash.
- **Administrator rights always ask.** On Claude, a command with `sudo` or `doas` in the chat or a thread with no project asks you with the exact command every time, even in Full access. Other providers are told the same rule in their instructions.

### Work cards

A thread Ramu's chat starts shows in the chat as a card, on the desktop and the phone. The thread's host fills it in from what it saw, with no model call, and keeps it current while the thread works:

- **Where it runs, first:** the job, who it works for (you, Ramu or a routine), the project, the identity, the host, the model and the access, and whether it is working, needs you or is ready.
- **What changed:** the files in the thread's **Changes**, and its pull request and production deploy.
- **Checks from exit codes:** each test, typecheck, lint or build the thread ran, newest run of each command. A check shows **Passed** only when it exited 0 after the thread's last file edit. One that ran before a later edit shows **Ran before the last edit**, one whose status was hidden (`|| true`, a pipe such as `| tail`, or a later command after `;`) shows **Exit status hidden**, and one that collected no tests shows **No tests ran**.
- **Claims Ramu did not see:** when the thread's report (its goal's evidence) names a file the host did not see change, or a check passing that has no passing run on the card, the card marks it beside the rest.
- **Approvals and questions** the thread waits on are answered on the card.

Its buttons:

- **Change** moves the work to another project, or changes its model and access, until the thread changes files. Moving starts the same request in the other project from the same chat, stops the first thread and archives it, and the card follows the move.
- **Reply** sends a message straight into the thread's session on its host, as typing in the thread does, with no turn of Ramu's chat. **Stop** stops its turn and **Open** opens it.

`@` in Ramu's message box lists running threads on every reachable host by job, project and host. A message naming one goes straight into that thread's session on its own host, linked hosts included, with no turn of Ramu's chat. When that host is offline, the message box says so and keeps the message instead of queueing it. Files can't go with a message sent this way, since they stay on the device's host: the message box says so and keeps the message and its files, so you can remove them or open the thread. To start work in a project, tell Ramu in the chat; it starts the thread there. This works the same in Ramu's chat on the phone, a topic's tab included, where `@` lists threads before files.

### Requests across projects

A request that needs changes in several projects, such as "show the delivery ETA on the order page, web and app, open PRs", shows as one card listing the parts: each part's job, its project and the parts it needs (`web` and `mobile` after `api`). Nothing runs until you press **Start all**. Before that, **Edit** on a part changes its project, job or brief, or removes it. Each part works on its own branch.

A part whose project is on another linked host runs on that host; its row names the host. The chat picks the host the way `thread_start` does (see [On another host](#on-another-host)), and **Start all** is your approval to start it there. That host starts the part under its own limits and the access it allows the pairing. It reports the part's branch, checks and diff of the shared files back to the chat's host, which starts the dependent parts as it does for its own. Open such a part from the host it runs on.

- **Dependent parts start themselves.** A part that needs another starts once that part's branch is pushed, with nothing left unpushed and its checks passing, with no turn of Ramu's chat. Checks come from the pull request on the forge when it has one, otherwise from the thread's own exit codes: at least one check passed after its last edit and none failed. A check whose exit status was hidden, or one that ran no tests, does not count. The new part's brief includes the other part's diff of the shared files: the files that part named as shared, otherwise its API descriptions, schemas and types.
- **Conflicts between parallel parts.** When parts in the same project that don't need each other both have commits, the host that runs them compares their branches with `git merge-tree` without touching either checkout. The card names the files Git couldn't merge, or says the parallel parts merge without conflicts. Ramu's chat spends one turn on each new conflict, saying what each part changes there, and the card offers **Rebase on the other**, which asks the later part's thread to rebase on the other branch, resolve the files, run its checks again and push, or **Keep both as separate pull requests**.
- **The result.** Each row shows its state, branch and pull request, with **Stop** and **Open**. **Stop all** stops every part, and parts still waiting never start. Once every part has a pull request, the card lists them in merge order, each part after the parts it needs, and each pull request gets a comment linking the others in that order. The comment is posted as the part's own pull-request writes are: at once in Full access, otherwise it waits in that thread for **Post** ([Agents and pull requests](git-hosting.md#agents-and-pull-requests)).

When Ramu's chat is asked for work that a running thread in the same project already does, it starts nothing. The card names that thread and offers **Reply**, which sends the request into it, or **Start anyway**.

### Topics

A topic is a second chat beside Ramu's for one piece of work, such as "Billing revamp", so its threads and talk stay apart from everything else. It is made like Ramu's chat, with the same tools and abilities, and it knows its title and its projects. It lists and reports only its own threads: the ones it started and the ones moved into it.

- **Starting one.** Say "topic on billing" or "focus on billing" in Ramu's chat: it starts the topic and moves the related thread cards into it, leaving a line in the main chat for each card it moved. On the desktop, **Start a topic on this** in a message's action row starts one named after the message, and **Start a topic for this project** in a project's menu starts one with that project.
- **In the list.** On the desktop, the **Ramu** section lists **Main chat** pinned on top, then each topic, then **+ New topic** (⌘N in **Ramu**), your folders, then **Channels**: the topics chat-app groups talk to, each with its app's mark (see [Topics in channels](channels.md#topics-in-channels)). A topic with threads that need you has a red dot; one with news you haven't seen has a grey dot and a bolder title.
- **Folders and order.** Drag a topic to reorder it, onto a folder to put it there, or out of a folder to take it back. **Move to folder** in a topic's **⋯** menu does the same, and **New folder…** there makes a folder holding that topic. Drag a folder by its row to reorder folders, or use **Move up** and **Move down** in its **⋯** menu, which also has **Rename…** and **Delete folder** (its topics stay open and return to the top level). **Main chat** stays on top. A chat-app group's topic taken out of a folder goes back under **Channels**. Folders and order are kept on the host, so every device shows the same order, and new topics go after the ones you arranged. The phone shows **Ramu** and the topics as tabs above the chat.
- **Projects are context, not limits.** A topic has any number of projects, on any host, or none. They tell it what it is about and where its threads start, and it can still work anywhere. A thread it starts in a project it doesn't list adds that project, including one named with `@` in the topic's message box. **Projects…** in the topic's menu adds and removes them.
- **Closing.** **Close topic**, in the topic's **⋯** menu on its row (and on the phone), archives the topic and puts one line in the main chat naming it and its threads, with no turn of Ramu's chat. Its threads keep running. A topic nothing happened in for 7 days, other than a chat-app group's, shows a quiet "Close this topic?" note with **Close topic** and **Keep**. **Rename…** renames it.
- **What needs you stays in one place.** **Needs you**, approvals, the rail badge and **Run it** still collect everything from every topic; each **Needs you** row names its topic.

When **Let threads start threads** is off, Ramu's chat cannot start work itself, so under its answer to a request for project work or a longer chore it offers **Start this as a thread** (or **Start this as a thread in ‹project›**), which starts the request as a thread in one click; it shows as a work card. With the setting on, the chat starts such threads itself. Channel messages can go to topics too; see [Topics in channels](channels.md#topics-in-channels).

## Acting on several threads

In the **Threads** list and the threads overview, Cmd/Ctrl-click adds a thread to the selection and Shift-click selects a range, starting from the open thread when nothing is selected yet. The bar above the list pins, finishes, archives or deletes them together. **Delete** or **Backspace** deletes them, and **Esc** clears the selection. Archive and done can be undone. Delete still reviews each thread so a running command is never lost. **Show archived threads** in the command menu (or "archived" in Settings search) opens the threads overview filtered to **Archived**, with each row's own actions. On the phone, the Threads list's **Archived** filter does the same.

A thread's status is the mark beside its time, in the same color, in every thread list on the desktop and the phone. A dot is ordinary work and a target is a goal. Violet is working (the mark pulses) or, as a still dot, finished and not opened yet; amber needs you; red failed; grey is paused or stopped. A clock means it retries after a usage limit. Below the title, a thread says where it runs: its host (with more than one host), its project outside that project's own list, and its branch. On the phone, a line between them says what is happening, or how the latest reply began.

A thread marked done leaves the open threads and moves to **Done**, newest first: below the open threads in the desktop's **Threads** list, under the **Done** filter in the threads overview, and at the bottom of the phone's list. **Done** shows the newest few, and **Show more** pages through them 25 at a time with **Newer** and **Older**. The threads overview and the phone read older ones from the host only when you get there; the **Threads** list pages through the finished threads the host has already sent. A finished thread open in a tab stays loaded. Marking it done stops what it still runs and gives back what it holds: running helpers, background commands and the servers they run, computer use, its browser tabs, a test device and file watching. When something is still running, including the agent's own turn, Ramu asks first and lists what will stop; the turn stops only once you agree. A done thread takes no turn you didn't start. Its goal and queue pause, and messages from other threads, helpers, pull request watches and deploy checks wait in its paused queue. Its transcript says it's done and how many messages are held, with **Reopen** beside it. Sending it a message, resuming its goal or queue, or **Reopen** brings it back.

On the phone, long-press a thread and choose **Select**, then tap more threads. The header marks them done, archives or deletes them, and **×** cancels. Deleting several at once keeps any thread with a background command for its own review.

In a thread on the phone, long-press a word to select it and drag the handles to select more, as on the desktop. The menu over the selection copies it, quotes it, starts a thread with it or asks aside about it, and **More** has the whole message's actions.

A quote, a tagged file or another reference in the message box opens when you press it. A quote shows in full with **Show in conversation** (which scrolls to the message it came from and marks it) and **Remove**. A file offers **Open** and **Copy path**. On the phone a quote opens from its chip above the message box, and a tagged file offers **Open** while the cursor is in it. A quote in a message you sent opens the same way on both, without **Remove**; **Show in conversation** looks before that message.

## Cleanup without asking

Each host tidies finished threads by itself, with no model call:

- **Done by itself.** A thread is marked done when every pull request linked to it is merged or closed; when it is a thread with no project or a routine's run, its result came, and nobody wrote in it for a day; or when the thread that started it (a review's or a handoff's source) is done. Reopening a thread cleanup marked done keeps it open.
- **Archived after 7 days in Done** without being opened on any device. A routine keeps its newest 20 runs and every failed run nobody opened; older runs are archived.
- **Deleted after 30 days archived**, set in **Settings → Threads → Advanced → Delete archived threads after** (**Never** keeps them). Its worktree goes with it, and its branch stays. A thread with no project moves its folder to the trash, where its files stay for 30 more days.
- **Sooner when the disk is low.** Below 10% free space on the host's data disk, finished threads go oldest first (archived ones, then done ones) until there is room again, and the weekly line says the disk was low.
- **Searchable after deletion.** A deleted thread keeps its title, project, last result and pull request links, so session search still finds it (without its conversation).

Cleanup never touches a thread that is running, pinned, waiting on you or has commands running, nor Ramu's chat. A thread past its time whose worktree has uncommitted changes or unpushed commits is listed in **Needs you** under **Held from cleanup** ([Needs you](needs-you.md#needs-you)). Once a week the [morning brief](needs-you.md#morning-brief) says what cleanup did, with **Undo** to bring back the threads it archived; cleanup leaves those alone from then on.

## Projects on other hosts

With **Auto** as the destination, New thread also weighs the projects on your other connected hosts. A request that belongs to one of them starts there, in that project's default checkout, and the thread opens. When more than one project could fit, it asks. For work that spans several repositories, add them to one project: a folder that holds them all gives one thread every repository.

## Threads sharing a checkout

Threads on the same checkout work at the same time, and each thread's **Changes** shows only what it wrote:

- Ramu reads which files each agent edits from its edit tools. A command's writes (a formatter, a code generator, an install) belong to the thread that ran it: while two threads' turns overlap, Ramu watches the checkout, or, where the system can't watch a folder that large, reads its changed files before and after each command.
- Commands never wait for another thread's. When commands that can change files overlap in one checkout and Ramu can't tell which one wrote a file, the file shows as **Changed outside this thread**, and **Add to this thread's changes** moves it.
- What another thread wrote shows below this thread's diff, folded, as **Changed by "…"** with **Open thread**. What you saved in Ramu's editor shows as **Changed by you**. A change nobody can be credited with, such as an edit in another app or a background command, shows as **Changed outside this thread**. None of them is undone, restored or committed with this thread's changes. **Add to this thread's changes** moves a **Changed by you** or **Changed outside this thread** group into the thread's own.
- A file both threads edited stays in each thread's changes, marked **Also changed by "…"**, and one you also saved during the turn is marked **Also edited by you**. Undo and restore leave such a file for you to settle, so nobody's edits are thrown away.
- When two threads edit the same file at once, both threads say so with **Open thread** and **Move to a new worktree**, which continues this thread in its own worktree.
- **Commit** with nothing staged leaves out the files another thread in the checkout changed last. The commit window lists them unticked, marked **Another thread**, and ticking one adds it. An agent that commits stages what it chooses, which can include another thread's files; to keep a thread's commits apart, give it its own worktree.

Undoing a turn waits only for that thread to finish. Switching branches while threads work in the checkout asks first: **Switch when they finish** waits for them, and new messages there wait until it has switched. Creating a branch from another and merging still need every thread in the checkout to have stopped.

## Continue in a new worktree

**Continue in new thread** (thread menu) offers **In a new worktree, with the uncommitted changes** for a thread on the project's own checkout. On the phone, the thread's menu has **Continue in new thread** (same checkout, opening the new thread) and **Continue in a new worktree**. The new thread starts on a new branch in its own worktree with this conversation and a copy of every uncommitted change, new files included, so your checkout is free for other work. The original thread and its checkout stay as they are, and the two threads are linked. An agent can do the same when you ask it to move the work off your checkout. Outside Full access it asks first.

The status bar names the checkout a thread works in: **Current checkout** or **Isolated worktree**. Its menu switches between the project's own checkout and its worktrees, newest first, with a search for a project that has many. **Manage worktrees…** there lists every worktree of the project with the threads that use it: rename one, open it, or remove it. A worktree one thread uses is removed with that thread; one that several threads share goes when the last of them does; one no thread uses any more is removed on its own. Removing deletes the worktree's files only when nothing in it is uncommitted, and keeps its branch.

## Continue on another host

**Continue on ‹host›** (thread menu) copies a stopped thread to another connected host, or up to four with **Also on**. The sheet shows the branch it starts from, what stays behind (uncommitted files, unpushed commits), the project there, and the model and access it runs with, starting from that host's own default model and **Default access** (**Settings → Rules and environment** there); the access menu beside the model picks another for this thread. The model picker under each host (**Change model** on the phone) offers that host's own models, as the message box does, and the sheet takes a message with files or images attached for the thread's first message. It matches the project by Git remote, or clones it there. **Change…** picks the folder the clone goes in. The conversation travels with secrets removed, and the checkout's files never do; only files you attach go with it. Connectors, skills and MCP servers the thread used (servers it called, skills it opened, connector command lines it ran) that the other host lacks are listed as **Not on ‹host›**, and **Install there** sends them for review on that host ([On your other hosts](plugins.md#on-your-other-hosts)). Both threads stay linked, and **Bring back result** queues the other thread's latest reply in the original.

Hosts whose platform or description (**Settings → Threads → Describe this host**) the request mentions are listed first.

### When the thread's host is offline

A thread keeps checkpoints so it can continue even when its host is gone, say when you close the laptop mid-run. After a turn that changed files, and when it stops, the thread pushes its checkout (commits and uncommitted changes, new files included) to a private ref, `refs/ramu/‹thread›`, on the project's Git remote. That ref is not a branch, so it starts no CI and offers no pull request, and your own staging area is left as it was. Each [linked host](remote-hosts.md#from-the-desktop-app) that has the project by the same remote is told about the checkpoint, along with the conversation (secrets removed) and whether the thread is still working.

While the thread's host is offline, the thread shows **Continue on ‹host›** for each connected host that has the checkpoint, with the time of the checkpoint and the fact that work after it is lost, on the desktop and the phone. A thread that was still working when its host went away is also listed in **Needs you** under **Stuck on an offline host**. Continuing opens a worktree at the checkpoint with its uncommitted changes still uncommitted, on that host's default model and access, and the new thread's first message says where it starts and what came after the checkpoint and is lost.

When the old host comes back, its copy of the thread sees that the ref now points at the other host. It stops before pushing again, never overwrites the ref, and shows **Continued on ‹host›** with **Open**.

## Pictures and attachments

Click a picture or an attachment to open it. A picture you attach or paste shows at once, in the message box, in the message as it is sent and in the viewer, from this computer's own copy while it uploads. A viewer opened while a message is still on its way stays open when the host's copy of the message replaces it. On the desktop a picture moves as in Figma: scroll or drag to move it, pinch or hold ⌘ (Ctrl on Windows and Linux) and scroll to zoom where the pointer is, and double-click to switch between fitted and actual size. The bar below holds the zoom and rotation; **0** fits it and **1** shows its actual size. **Copy image** puts the picture itself on the clipboard, and **Save as…** saves any attachment, also from another host. **Show in folder** is there for files on this computer. Right-click an attachment for the same actions.

On the phone a picture opens between two bars: its name and place among the thread's pictures above, and **Share**, **Copy** and **Save** below. Swipe sideways for the next one. Pinch or double-tap to zoom, which clears the bars away; tap to bring them back. A double-tap on a long page zooms to the width of the screen. Swipe down to close.

## Copy and paste in a terminal

Select text with the mouse and press ⌘C on a Mac. On Windows and Linux, Ctrl+C copies while text is selected and interrupts the running command when nothing is, and Ctrl+Shift+C always copies. ⌘V, Ctrl+Shift+V, or Ctrl+V on Windows, pastes. A program that asks for bracketed paste, such as your shell, gets the pasted text as one paste rather than as typed commands. Right-click for **Copy**, **Paste** and **Select all**.

Right-click a command's output and choose **Copy command and output** to copy that command with everything it printed, without selecting it. Ramu finds where each command starts from the prompt marks your shell prints with shell integration (OSC 133, as set up for iTerm2, VS Code, WezTerm or Ghostty). Without them, each command you press Enter on in that window starts a new block, and the prompt waiting for your next command is left out. Output from before the terminal was shown again, such as after Ramu restarts, has no blocks unless the shell marked its prompts.

On the phone, select text in the terminal as you do in a chat: hold a word and lift your finger. Drag the handles at either end to select more, then tap **Copy** in the bar above it. **Select all** takes the whole terminal, and **Select command** takes the command the selection is in, with its output. Tap anywhere else to let the selection go. Holding and dragging without lifting still moves the cursor. The **Copy** button in the terminal's bar copies one of the last five commands with its output, the rows on screen, or the text you select from recent output with the phone's own selection handles. **Paste into terminal** on the key rail pastes the clipboard, and asks first when the text has more than one line.

## Terminal output in a message

To show an agent what a terminal printed, select the lines and click **Add to chat** in the terminal's corner, or right-click and choose **Add selection to chat**. With nothing selected, **Add screen to chat** takes the rows on screen. The output waits above the message box as a chip naming the terminal and its lines: click it to check the text, or × to take it off. It goes to the agent with your next message, and you can send it without typing anything. The thread's chat takes it; a project's own terminal starts **New chat** with the output in the box.

Agents can also read your terminals in the thread themselves. When you write "fix the error in my terminal", the agent lists your terminals and reads the recent output of the one that printed last, or the one it needs. It only reads, never types into them, and values that look like secrets are redacted. Commands the agent started in the background are in [Background commands](background-work.md#background-commands) instead.

## Threads from a terminal

`ramu thread start|status|message|list` lets a terminal agent or script place work on this host. See [Remote hosts](remote-hosts.md#threads-from-a-terminal).

## Artifacts

Agents work with artifacts through tools:

- An artifact is a Page (HTML) or a Doc (Markdown, with Mermaid blocks for diagrams).
- The words you edited are kept in a version marked "Edited by you".
- `artifact_preview` checks it. `artifact_show` shows and keeps it from Ramu's chat or any thread, or adds a version to an existing artifact by its id.
- `artifact_get` lists and reads artifacts, `artifact_records` works with an artifact's records, and `artifact_run` starts its runs.
- `artifact_published` records where one is live after an agent deployed it from a project. An artifact publishes itself through **Publish to the web**.

Deleting an artifact stays your action. See [Artifacts](artifacts.md).

## Cards in a thread

For a quick choice, a short form, a confirmation or a status summary, the agent shows a **card** in the thread instead of building an artifact. Cards appear at once and use the app's own buttons, fields, checkboxes, choices, tabs and lists on the desktop and the phone, in your theme and language. They run no code.

Cards suit errands from Ramu's chat too. Before the agent sends, books, buys, pays, cancels or deletes something for you, it shows what will happen and waits for your press: a reply draft to correct and **Send**, the rooms or flights to choose from with prices and pictures, a list of emails with their state, then the confirmation with its reference number. These cards use the same rows, state pills, notices and label-and-value facts as the rest of Ramu.

- What you type or pick stays on your device as a draft until you press a button on the card. The button goes to the agent as your message, shown in the thread as what you did (**From a card**).
- A button stays off until the fields it needs are filled in correctly, and a field that isn't valid says why.
- When the agent changes a card, it moves to the newest point in the thread, and what you entered stays unless the agent changed that same value.
- A phone paired as a viewer sees cards but can't press their buttons.
- A card with a link opens it in your browser. Only web addresses open.
- Pictures load only from `https` addresses, without telling the site which page asked. The site still sees your network address, as with any picture on the web.
- When you talk to Ramu from a [chat app](channels.md), its cards reach you there too: the title and facts as text, and up to five buttons (numbered replies on WhatsApp). Only you can tap them. Fields can't be typed in a chat app, so reply in words to change something.

A card isn't an [artifact](artifacts.md): it belongs to its thread, isn't listed under **Artifacts** and doesn't save what you enter anywhere else. Ask for an artifact for anything to keep, share or open later.

Agents draw cards with `show_ui`, which takes [A2UI](https://a2ui.org) v1.0 messages (`createSurface`, `updateComponents`, `updateDataModel` and `deleteSurface`) against the `getramu.dev:inline/v1` catalog. The catalog is A2UI's basic catalog without video, audio, modals and `regex` checks, plus Ramu's own parts for errands: `Badge`, `Notice`, `Detail`, `Item`, title and subtitle text, a `danger` button and travel, mail and receipt icons. A card made against A2UI's basic catalog can't use Ramu's parts, so it stays portable. Ramu checks a call as a whole and changes nothing when part of it is invalid, telling the agent what to fix. A button's action reaches the agent as A2UI's action message, with its context resolved. A thread shows up to 20 cards with up to 200 parts each.

## Deploys

Threads deploy with the platform's own plugin: its MCP tools, the platform's CLI in their shell, or `platform_cli` for a plugin whose CLI Ramu signs in with a saved token. Ramu recognises a production deploy from the action itself on every path. It always asks you, with **Allow production deploys in this thread** as the widest choice, and runs the project's migrations first. A preview follows the thread's access mode. After a push, the thread is woken once when the commit's checks (the platform's deploy included) finish. See [Deploying an app](deploy.md#deploying).

`ci_setup` writes a CI workflow into the thread's checkout for the agent to review and commit through a pull request. See [Set up CI](git-hosting.md#set-up-ci).

## Rules and MCP

- **Settings → Rules and environment** holds your own instructions. **Always** rules reach every new thread (24,000 characters per scope). **Manual** rules stay stored. A rule for every project shows **On your other hosts** in its editor: each connected host with **Same text there**, **Different text there** or **Not there**, and **Copy there** or **Replace there** to save it on that host. Ramu also lists the instruction files providers read (`AGENTS.md`, `CLAUDE.md` and rules folders), read-only.
- **When files match** applies a rule only to work on files matching its patterns, one per line and relative to each repository (`src/api/**`, `**/*.test.ts`; up to 20, no absolute paths or `..`).
  - Claude Code applies it natively. Ramu writes it as `ramu-<name>.md` with `paths:` frontmatter. A project rule goes into `.claude/rules` in each of the project's repositories, where it can be committed and shared. A host-wide rule goes into the `rules` folder of your Claude config home (`~/.claude`, or `CLAUDE_CONFIG_DIR`), which Ramu's Claude accounts share. Ramu rewrites or removes only the files it wrote: when you edit, turn off, rescope or delete the rule, when a project's repositories change, and at startup. A folder it can't write shows on the rule. Threads in an isolated worktree see a project rule's file once it's committed on the branch the worktree starts from.
  - Other providers, and Claude when the rule is limited to other providers, receive it at the start of a thread with a line naming its patterns. It counts toward the same 24,000 characters as Always rules.
- **Customize → MCP servers** holds the servers you add for every agent.
  - **Turn on** checks a server once and gives it to every signed-in login of each agent it's offered to, in one step. There is no review per provider or account.
  - Each tool asks before every call unless you choose **Allow** for it (a tool the server marks read-only starts on **Allow**, and you see that before saving) or turn it **Off**. **Check connection** reads its tools again. A tool's approval card in the thread offers **Allow once** and **Always allow**, which switches that tool to **Allow** here, where it can be set back to **Ask**.
  - **Recommended** lists services' hosted servers (Context7, DeepWiki, Linear, Sentry, Notion, Atlassian, Figma, Stripe, Supabase, Vercel). Clicking one, or **Add**, opens a short review with **Agents** and **Projects** (every agent and all projects by default). A service that needs your account asks you to sign in in the browser after adding. A service with its own plugin in Claude's directory (Sentry, Notion, Atlassian, Figma, Stripe, Supabase, Vercel) is marked **Plugin**, and its review offers **Review plugin**, which brings the same server with the service's skills.
  - A server's details change its agents and projects the same way, and **Check with AI** reads its command or address and its tools' descriptions for anything risky. A server a plugin added shows the plugin's name and **Open plugin**. **Advanced** at the bottom keeps the full manager: accounts per identity, sign-in by pasting the address, disconnecting.
- **Customize → MCP servers** and **Customize → Skills** end with what your agents' own config and folders and your projects declare (**In your agents' config**, **In your agents' folders**), so one list holds every server and skill whoever declared it. They open on **All projects**: your own servers and skills, with one switch each that shares it with every provider and account in every project. Each says how many projects chose differently. Choose a project under **Applies to** to see its own servers and skills too. A switch there makes an exception for that project, and **Use the all-projects setting** drops it. **Connect through Ramu** is offered in a project. On the phone, **Customize → Connectors** shows the same lists read-only.
- **/mcp** in a thread shows each MCP server's status. Repository `.mcp.json` files and Claude's local entries are shared with every provider.
  - A server that needs a sign-in has **Sign in** while a Claude Code or Codex thread runs, on the desktop and the phone. It opens the server's sign-in page, and the server turns ready once you allow access. The page returns to the provider on the host itself, so from the phone or another computer you paste the address the browser ended on and press **Finish**.
- **Many MCP calls in one step:** when a task needs many calls to your MCP servers, such as paging through issues and opening each one, the agent writes a short script with `run_script` instead of spending a turn on every call. The script can only call the thread's MCP tools: it has no files, network or shell, and each call asks for approval exactly as a direct call does. Its row reads **Ran a script** with the tools it called, how many calls it made and why it failed if it did; Stop ends it. It stops after 5 minutes or 500 calls. OpenCode threads use OpenCode's own `execute` tool for this instead.

## Secrets agents ask for

When an agent needs a token, password, PIN or pairing code only you can give, it asks with a masked card in the thread instead of in chat, on the desktop and the phone. When a page gives the value, such as a token settings page, the card has a button that opens it. **Save** sends the value to the host, which writes it to a private file only your user can read and gives the agent that file's path, never the value. The agent reads it inside the command that needs it. The value isn't stored in the thread, and the file is deleted after a day. Values that go together, such as a client ID and its secret, come on one card with a field for each, and **Save all** sends them at once, each in its own file. **Decline** tells the agent to go on without it. A card left unanswered for ten minutes, or still open when the run stops, closes, and the agent asks again only if it still needs it.

When the agent names the variable a tool reads, such as `VERCEL_TOKEN`, the card on the host offers **Keep as VERCEL_TOKEN for later threads** under that field. That adds it to [**Settings → Rules and environment → Environment variables**](providers.md#environment-variables) for all providers, so new threads have it and don't ask again.

### Give a secret yourself

Type `/secret` in the message box to give a value before the agent asks, including in a new thread's message box. The desktop opens a masked card above the box and the phone a sheet, each with a **Name** (such as _Vercel token_) and a **Value** you can show while typing. On the host itself, the desktop card also takes an optional variable name to keep the value as for later threads, as above. **Add to message** saves the value in a private file, as a card's **Save** does, and puts a reference where you typed `/secret`. It shows as a key with the name; the agent receives the file's path and an instruction to read it inside the command that needs it and never print it. The value is never in the message. The file is deleted after a day, so send the message before then.

### Secrets caught before sending

If a message you are about to send looks like it holds a credential, Ramu holds it and shows above the box what it found, such as **GitHub token in your message**, on the desktop and the phone. This applies to steering and queued messages too.

- **Save securely** stores each value in its own private file and replaces it in the message with a reference named after what it is, or after the setting it was assigned to (`DATABASE_PASSWORD=…` is saved as _DATABASE_PASSWORD_). Read the message, then send it.
- **Send anyway** sends it unchanged.
- **Edit** goes back to the message with the first value selected.

Only confident matches stop a message: tokens with a known vendor prefix (GitHub, GitLab, OpenAI and Anthropic, Slack, AWS, Google, Stripe, npm, SendGrid), JSON web tokens, private keys, bearer tokens, passwords in URLs, and literal values given to a name such as `API_KEY`, `password` or `token`. Values that are code (`token = getToken()`, `process.env.API_KEY`), placeholders (`<your-token>`, `${TOKEN}`), paths, words and numbers are left alone, as are commit SHAs, hashes, UUIDs and other random-looking text with no vendor prefix. A real token inside a code block still counts.

## Thread titles

A thread is named from its first message, then once more after the first reply. **Rename** always wins, and **Rename with AI** regenerates. A thread's hover card (and the phone's rename sheet) says where its title came from (your first message, Ramu, the provider, or you) and whether Ramu may still change it.

## Asides and advice

Select text in a thread to quote it or ask a read-only Aside, or type `/aside` (or `/btw`) and a question in the message box to ask about the whole thread; the agent keeps working and never sees it. A thread has one aside: every question, with the passage it was about, continues the same side conversation until you delete it. It is answered by the model chosen in that thread, or by one model for every aside when you pick it under **Settings → Models → Models for Ramu’s own work**; the aside’s message box has the thread’s own model menu, login included, which changes it for that aside while it stays open. On the phone the aside opens on its own screen with the same message box. A thread with an aside marks the **Aside** button in its header on the desktop, and on the phone shows an **Aside** pill above the message box. The mark lights up, and the pill says **Aside · new**, while an answer you have not opened is waiting, so an answer that arrives after you close the aside is not missed. Attach files or images to a question as in the thread’s message box, and the answering model reads them with it. **Continue in a new thread** opens a new thread with the aside in its message box. The optional advisor asks a second model for an opinion ([Providers](providers.md#advisor)).
