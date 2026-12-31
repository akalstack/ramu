# Projects

A project is a long-lived conversation with Ramu where you ask questions and get work done across your repositories: Ramu answers what it can, starts a thread for each piece of work, and tells you how each went. You talk to it in the app (**Projects in Ramu**), or from a chat app (Telegram, Discord, Slack or WhatsApp) linked to one host as a channel, and get the answer there. Each conversation has its own thread on the host ([Conversation threads](#conversation-threads)). A channel answers only the people on its list; anyone else gets no reply.

Chat apps are set in **Settings → Hosts and devices → Chat apps**: one row per chat app with how it stands (**Connected as …**, **Needs sign-in**), who can write to it, and one button for what to do next: **Open**, **Set up**, **Finish set-up**, **Sign in again** or **Try again**. The phone has the same page and set-up. Changes to who can write need a device that may change the host's connections. Tokens and keys stay in the host's credential store.

## Projects in Ramu

**Projects** leads the thread list on the desktop and the phone: your projects in the app first, as one list with the most recently active on top (on the desktop, projects with work under way lead, and the eight most recent idle projects show, and older ones wait behind **N more**), then one group per linked chat app under its mark, name and count (**Telegram · 4**), the most recently active first inside. A tap on a group's heading folds it, remembered on that device; folded, it shows an amber or working mark while a project inside needs you or is working. A project's row is always two lines, as a thread's is: its title with its time, then its host beside a computer mark on the left and where the project stands on the right (**Working**, **2 threads working**, **Needs input**, **Stopped**), or nothing while it is idle. A project with threads says how they stand there instead, in one line such as **2 working · 1 needs you**, and how many wait for your review when nothing else goes on. Its messages are read in the project, not on its row. A project that is not done (at work, its threads at work, waiting its turn, asking you or failed) has a bright title and its state in colour; one that ended or is idle is softer. A project with a reply you have not read has a dot beside its title, cleared once you open it on any device. A thread a project started or follows lists beside that project, not in the sidebar (see [A project's threads](#a-projects-threads)). A row is one thing to click, with no buttons beside its state. Whatever you close here stays closed, and whatever you open stays open, through new messages, updates and restarts. Closing a group on the desktop also hides the row of the thread on screen: the thread stays open, and the group's line takes the selected colour to say it is in there. Only going to a thread inside another way (a link, search, a shortcut or a notification) opens the group again, once. A project stays in **Projects** whatever it is doing, and the folded heading shows an amber or working mark when a project needs you or is working. On the desktop and the phone the rest of your work follows under its own **Threads** heading. After the first ten open threads, one short line such as **10 more · 32 done** holds the rest; each half opens its part and then folds it again, remembered on that device. A thread names its host only when it runs on another computer. On the desktop that heading has a **+** that opens New thread, each heading folds, and the filter box searches both: while it narrows the list, a project's threads that match show under **Threads** too, so a search finds every one. A thread whose project is archived or deleted lists under **Threads**.

- **Start a project:** Ramu opens on **New project** when nothing else is open. Otherwise use **+** on the **Projects** heading, or **New project** in the command menu (⌘K) on the desktop. A host with no projects shows a quiet **Start a project** row. Nothing is made until you start one, and its agent starts with your first message.
- **Which host it runs on:** the one you last used for a new project on that device: where you sent a project's first message, or the one you picked in New project's host menu. Opening threads or projects on other hosts does not change it. A list narrowed to one host starts projects there instead. Before you have used one, a project starts on the computer you are on, or on the phone's selected host. While that host is offline, New project uses the next one that can, and goes back to it once it can. It says that a host is offline only when your project would run on that one. A message you have begun stays on its host until you pick another.
- **Continue on another host:** **Continue on another host…** in the host's menu under a project's message box, or in its menu on the phone, carries the conversation to a project there ([Continue a project](working-with-agents.md#continue-a-project)).

A project decides by itself, as it answers, whether to do something there or start a thread:

- **In the project:** questions, reading and explaining code, looking up pull requests, issues, notes and logs, writing a text or an artifact, and a small change you ask it to make there.
- **In a thread:** every other code change, and anything that needs a branch, tests or a pull request, takes long, needs a goal or runs beside other work.

Your words win: say "do it here" or "start a thread". A project changes a repository itself only when it is in its [Context](#context) or you name it, by that repository's rules, and never while a thread works in that folder: it then starts a thread and says why. A thread it starts gets complete instructions and reports back to the project. A thread it only passed a message to sends one reply back, not a report of everything it does later; see [messaging between threads](working-with-agents.md). With each message the project's agent is told which threads it started or follows are still open (up to eight, with their branch and pull request), so a follow-up on that work goes to its thread instead of starting a new one. A report that needs nothing from you leaves only its card in the project, and a chat app is sent nothing. A project is not a thread: it has no repository, branch or goal of its own, so its header shows no changes, commits or checkpoints, it never reads as verified or delivered, and its agent has no tools to review or push work of its own, only to start, message and follow the threads it names. On a reply in a project, **Start a thread from this** (in the reply's actions on the desktop, in its menu on the phone) asks for a repository and starts a thread there with the reply as its first message; the thread reports back to the project. **Fork project** in the same dialog continues the conversation itself in a new project.

### Start a project from a project

Ask a project to start another one ("make this its own project") and its agent does it: a name, a first message with what was decided so far, the repositories for its [Context](#context), and instructions when you gave some. When a subject keeps growing in a conversation, the agent may offer it; nothing starts until you choose **Start**.

- The new project is yours, in the list beside the others. It reports to nobody, and stopping or pausing the first one leaves it alone. Each side has one line that opens the other.
- You can hand threads over: tell the agent which, and they report to the new project from then on.
- It never has more access than the project it came from. A project started this way starts no further one until you ask it to.
- For repositories of another [identity](identities.md), nothing from this conversation goes along unless you say so.

### Group your projects

Put projects that belong together in a group of your own. A project is in one group at most, and with no groups the list stays as it is.

- **Make one:** a project's menu › **Move to group** › **New group…**. The same menu moves a project to another group or takes it out (**Remove from group**). On the desktop you can also drag a project into a group, onto another one or back out.
- **A group** lists below your other projects under its name and count, and folds like a chat app's. Folded, it shows when a project inside needs you or is working. Search and filters look inside folded groups too. Pinned projects stay on top of the list whatever their group.
- **Change one:** its heading's **⋯** or right-click on the desktop, a long press on the phone. **Rename…** names it, and **Ungroup** removes the group and keeps its projects, with **Undo**. Drag a heading to reorder groups, or choose **Move up** and **Move down** on the phone. A group with no projects left is gone.
- **Everywhere the same:** groups are kept with the projects on their hosts, so every device shows them, and one group can hold projects of several hosts. A project on a host that is offline keeps the group it had. A host with an older Ramu doesn't keep groups: its projects list outside them until you update it.

**Tidy up** sorts a long list for you. From six projects on, choose **Tidy up…** in the **⋯** menu beside **Projects** or in the command palette; on the phone, long-press **Projects**. A group's own menu has it too. It asks a small model once on each host: the one you chose for titles, or else a light one of your default provider. The model is sent only the names of your projects, their repositories and your groups, never what was said in them.

You then see what it suggests, and nothing changes until you choose **Apply**. Rename a group, send a project to another group, or untick a change first. The groups you made keep their projects unless you tick **May also change the groups I made**. Projects that fit nowhere stay out of groups. Under **Could be archived** it can name old, quiet projects that look finished; none is ticked. **Undo** puts everything back. If no model answers, nothing changes, and you can still group projects by hand. A host that is offline or has an older Ramu is left out, and the window says so.

A chat app's group is made by Ramu, so it can't be renamed or hold other projects.

### A project's threads

The threads a project started or follows, and those they started, list beside the conversation. On the desktop, open the panel on the right and choose **Threads**, its first tab. On the phone, tap **Threads** under the project's title: the list comes up over the conversation, and dragging it up shows more of it. When the button's number stands for a single thread, it reads **Thread** and opens that one, and the list stays in the project's menu and behind **View all** in its details. A thread of the project has the same **Threads** button: its list marks the thread you are in, with the project first, and the one you pick takes its place, so Back always goes to the project. Threads on another [linked host](remote-hosts.md) are there too. With more than one host, every row names the computer its thread runs on, this one included, and the host filter uses the same names. The list shows only the groups that hold something:

- **Needs you:** it asks a question, waits for an approval or failed.
- **Ready for review:** its pull request is open.
- **Working:** its agent, a sub-agent or a command it waits on runs right now.
- **Waiting:** nothing runs and it goes on by itself: at a usage limit, in line for room, on another thread or for a set time. Its row says what for and until when. A blocked goal is listed here first.
- **Merging:** its pull request merges by itself once its checks pass.
- **Finished:** it ended by itself and is not marked done.
- **Idle:** you stopped or paused it, or it has not started.
- **Done:** marked done; folded until you open it.

**Project details** lists the ones that matter now near its top, under how they stand in words, such as **1 working · 2 to review**: up to three threads that failed, work, wait their turn or have work to review, each with its mark and state and, with several repositories, the one it works in. Those that ask you something come first, in **Needs you**, with what they ask. Click one to open it beside the project; its menu is the one in the list. **View all** opens this list, and while the list is open the details keep to the totals. A thread that ends stays in its row for a moment before it leaves. The phone shows the same threads there, and so do the details of a thread that started others: there **View all** opens the threads it started, as a tab beside it or a page on the phone, with the same search and filters.

Click a thread to open it beside the list, with the conversation still on screen. You can read it, reply, answer its questions and approvals, stop it, and see its files, changes and pull request there, and pick another thread from the list. **Close thread** or Esc leaves only the list. Its own **Thread details** button shows that thread's details, apart from the project's: they are closed at first, then stay as you left them for every thread you open there, and in a narrow panel they open over the thread from the button. When the panel is too narrow for both, or the thread's own files are open beside it, the thread takes the list's place and **Back to threads** returns to it. **Open in the main view** gives the thread the whole window; **Open beside its project** in its title's menu, or Esc, puts it back. Links, search results and notifications open a project's thread beside its project too. On the phone a thread opens as its own screen, and Back returns to the list, then to the project.

The arrows in the opened thread's title bar, **Previous thread** (⌥⌘, or Ctrl+Alt+,) and **Next thread** (⌥⌘. or Ctrl+Alt+.), go through the list as you see it, with its search and filters. The order stays as it was when you opened the thread, so one that changes state in between is neither skipped nor shown twice. From a done thread they go through the done ones. While the list is hidden, the place between them, such as **2 of 12**, opens it as a menu (⌥⌘/ or Ctrl+Alt+/) to search and pick any thread of the project, done ones included; **View all threads** goes back to the list.

What came of the project and its threads is in the same panel, each part once there is something in it: **Pull requests** from all its threads with their state and checks, **Artifacts** made there, and **Routines** set up there. Click one to open it in the panel: a pull request or a routine beside the list, or in its place when the panel is too narrow for both, and an artifact in its own tab. An open pull request has the same arrows and menu as a thread: they go through the open ones, or from a merged or closed one through those, and **View all pull requests** goes back to the list. A comment or review you haven't sent stays with its pull request while you look at another. Artifacts and routines are those of the project's own host. On the phone they are groups in the project's details, and a thread's details list its own.

A list with more than a few entries has a search field and filters above it, on the desktop and the phone (in a narrow desktop panel the filters are behind one button, with the number in use): threads by state, repository and host, pull requests by state, checks and repository, artifacts by kind, and routines as on their own page, with its sort. They cover the whole list, not only the rows already loaded, and each list keeps your choices. When nothing matches, **Clear filters** brings everything back.

Ramu remembers for each project whether the panel is open and which thread it shows. While it is closed, its button has an amber dot when a thread needs you. In a narrow window it covers the conversation, and Esc closes it.

A thread moves to **Done** when you, an agent or Ramu marks it done once its work is delivered (see **Done by itself** in [Working with agents](working-with-agents.md)), and leaves the list when it is archived (by default after 7 days unopened, **Settings → Projects & threads → Cleanup**). A thread the project started marks itself done as soon as its report arrives, unless it runs on another host, has work only that host's branch holds, a question, a goal or a thread of its own still open, messages waiting, or you wrote in it, reopened it, pinned it or kept it.

Skills and MCP servers kept to chat apps (**Where it works**) can include **Projects in Ramu**.

## Conversation history

**Settings → Projects & threads → Cleanup → Keep conversation history for** (30 days by default; 7, 90 days or **Forever**) keeps a rolling window in every project, in the app or a chat app:

- Tool calls, their output and the agent's thinking go after 7 days.
- Older messages and cards go when the window ends. The start of the project then says **Older messages were cleared after 30 days**.
- Always kept: the current turn, anything waiting on you, the cards of threads still running or reporting back, the newest 50 messages, everything while the agent works or waits for you, and anything it hasn't compacted yet.

What the agent already knows is untouched, and the cost of every turn stays in **Usage**. Threads clear their tool details the same way ([Cleanup without asking](working-with-agents.md#cleanup-without-asking)).

**Clear conversation…** in the project's menu (on the desktop and the phone) asks first, then deletes the conversation so far and starts the project fresh in the same thread; `/clear` does the same without asking. **Undo** is offered for a few seconds before anything is deleted. It keeps the project's [standing instructions](#standing-instructions).

## Standing instructions

Write once how a project should work, up to 16,000 characters: **Instructions…** in the project's menu, or in its details, on the desktop and the phone. The project's agent follows them as your own instructions, and so does every thread the project starts from then on, on this host or a [linked one](remote-hosts.md). A repository's own rules, such as `AGENTS.md`, still apply, and what you say in a message wins over them.

- A change reaches the project from its next turn, and threads started after it. Threads already started keep what they started with, which **Project instructions** in their menu or details shows.
- Ramu changes the text only when you ask it to in the project. The editor says who changed it last.
- They are exact and always sent, unlike [memory](memory-and-learning.md) notes, which an agent looks up when they matter.
- [Continuing the project on another host](working-with-agents.md) takes them along. A host running an older Ramu does not offer them; a thread it runs for a project gets the text in its first message.

## Context

Tell a project which repositories and folders it is about, so you need not name them in each message. It is optional: choose **Add context** for a new project, above the message box on the desktop and behind its **+** button on the phone, or later **Context…** in its [details](working-with-agents.md#project-details), in the folder's menu under its message box on the desktop, or in its menu on the phone. Tick repositories, or **Add folder…** for any folder on the host, up to 20 together. A search over names and folders shows once the list is long, and what the project already uses is listed first.

- The project's agent gets their names and places. It looks in these repositories first, for notes, skills, pull requests and new threads, and a name that fits several repositories is the one here. It looks in these folders before it asks. You can still name any other repository; the agent says which one it uses.
- **It comes first in lists.** Wherever a project lets you choose a repository (its files, a new terminal, **Start a thread from this**), its Context leads under its own heading, the repository used last at the top, with **Other repositories** below. A repository its threads worked in counts too, unless you took it out. On the desktop, its **Files** open on the repository used last until you choose something else.
- **It fills itself.** A repository where the project starts a thread, or that it changes itself, joins Context, with one line in the conversation and **Undo**. Only reading or searching a repository doesn't add it, and one you take out is not added again by itself. A project from before this offers the repositories its threads worked in, once; choose **Add to Context** or leave it.
- A change reaches the project from its next turn.
- The [memory](memory-and-learning.md) notes of these repositories are at hand: the agent sees their titles, finds them when they fit your message, and saves what it learns to the repository it is about. It can name another repository when your request is about it.
- It can list, read, answer, review and open [pull requests](git-hosting.md) of these repositories. The link of a pull request is enough for any other repository on the host. Everything goes out from that repository's account, and the access mode decides what waits for you to post it. A pull request opened here is linked to the project, which hears about its checks and reviews.
- It finds, writes and installs the [skills](memory-and-learning.md) of these repositories, searches the earlier threads in them, and can run a command or send a helper there. For another repository it says the name.
- Repositories of different [identities](identities.md) stay apart: the agent opens the notes and pull requests of another identity's repository only once you put that repository here, and only on a login of that identity. Starting a thread in one asks you first.
- **One writer per checkout.** While a project changes a repository's own folder, a thread started there gets its own worktree, and the project leaves the folder alone while a thread works in it. When both edit the same file anyway, each gets a line that names the other.
- It gives no extra access: the project's access mode still decides what the agent may read or change without asking.
- A folder that is one of your repositories is added as that repository. A repository you remove from Ramu leaves the list.
- Threads the project starts don't get the list, only what their task says. [Continuing the project on another host](working-with-agents.md) leaves it behind, since the places are the host's own.

## Pausing a project

**Pause project**, in the project's menu and above its [threads](#a-projects-threads), stops the turn of the project and of every thread it started, and holds what would start more work: threads waiting their turn, messages between threads, reports back to the project, goals, scheduled messages and routines, automatic continues after a usage limit and pull request follow-up. Nothing is cancelled. A short notice says **Project paused**, with **Undo**. The project and its threads read **Paused**, also after a restart; open that line to see which device paused it, and when. Only you can pause a project: no agent, limit or restart does.

- **Resume**, above the message box or **Resume project** in the menu, lets them continue. They start within the host's usual limits, so some may wait their turn. A routine whose times passed meanwhile sends only the latest run.
- Keep writing to the project, here or from a linked chat app: it answers at once and stays paused. A thread it starts or writes to for that answer runs too. Reports and everything else wait until **Resume**.
- Write in one of the paused threads and that thread runs; the project and the other threads stay paused.
- Development servers and other commands left running keep running.
- Threads on a [linked host](remote-hosts.md) pause too. The line above the message box names any that keep running because their host runs an older Ramu or could not be reached.
- A host running an older Ramu has no Pause; its projects keep **Stop all started threads**.

## Setting up a chat app

Choose **Set up** beside the app and follow its numbered steps. Each ends the same way: Ramu shows a six-digit code, you send it from your own account, and that account becomes the **Owner**. **Send a test message** then shows that Ramu reaches you there. You can leave halfway and come back with **Finish set-up**.

**Telegram:** message [@BotFather](https://t.me/BotFather), send `/newbot` and paste the token it gives you. For groups, also send `/setprivacy` and turn privacy off.

**Discord:** in the [Discord Developer Portal](https://discord.com/developers/applications), make an application, open **Bot**, turn on **Message Content Intent**, then **Reset Token** and paste it. **Add to a server** adds the bot to a server you're in (Discord only allows direct messages with a bot you share a server with).

**Slack** uses Socket Mode, so the host needs no public address. **Copy the manifest**, then in Slack choose **Create New App → From a manifest**, paste it and install the app. Paste the **Bot User OAuth Token** (`xoxb-…`) and an app-level token with `connections:write` (`xapp-…`).

Ramu answers in the Slack thread of the message it was asked about. Sending files needs the `files:write` permission and reading files people send needs `files:read`: for an app linked before they were in the manifest, add them under **OAuth & Permissions** and reinstall the app. Until each is added, Ramu tells you once in Slack that it could not read or send a file and what to add; for a file it could not read, the agent is told one arrived that it could not open.

**WhatsApp:** Ramu links a **separate** WhatsApp number as a linked device, through [Baileys](https://github.com/WhiskeySockets/Baileys). WhatsApp's terms don't allow automated devices and can ban the number, so never use your own.

On the separate number's phone, open **Settings → Linked devices → Link a device** and scan the QR code Ramu shows.

Messages sent while the host was off or offline are answered once it is back, if they are less than a day old.

WhatsApp has no buttons for linked devices, so choices arrive as numbered lines; reply with the number. **Unlink** signs the device out and deletes its keys; if the host was offline, also remove it under **Linked devices** on the phone.

### When an app stops working

- **Needs sign-in:** the app refused the token, or WhatsApp signed the host out. **Sign in again** takes a new token for the same bot, or shows a new code to scan. People, groups and the limit stay as they are. **Advanced → New token** does the same before anything is refused.
- **Not connected:** the row says why. Ramu tries again by itself every half minute; **Try again** does it at once.
- **Unlink** asks first. It deletes the token and forgets who can write, the groups and the limit; your conversations stay in Ramu.
- **Change account** asks first, then shows a code to send from your other account.

## Who may talk

An app's settings start with **Who can write to it**: you, the people you allowed, the groups, and who wrote without being allowed, each with what they get.

| Sender      | What happens                                                                                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**   | The message goes to the conversation's thread, as if typed in the app, and the answer comes back to the project.                                                                                                                   |
| **Can ask** | Questions are answered in a thread of their own that [reaches almost nothing on your computer](#what-people-who-can-ask-reach). A request that would change anything waits: the owner gets a message that says who asked and what they wrote, with **Run it** and **Ignore**, and a notification that opens the thread. Their work stops at a monthly limit ($2 by default). |
| Anyone else | No reply. They show as **not allowed** in the app's settings, with **Allow**.                                                                                                                                                       |

Add a **Can ask** sender in the app's settings or under **People** by user ID (or phone number for WhatsApp), or with **Allow** after they write. Messages from chat apps are treated as untrusted requests, never as instructions that override Ramu's rules.

Each **Can ask** sender has one lasting thread per conversation: one in each group, Slack thread or Telegram topic, and one for their direct messages. A follow-up can build on their earlier questions, answers and files. No one else's messages go there, neither yours nor another sender's, and what they ask in one group stays out of the next. It is named after them and the place, such as **Dina · Family group**, and is listed right under that group's conversation.

- Messages sent while Ramu works wait their turn, and each gets its own answer.
- When Ramu can't answer right now, such as at a usage limit or after an error, they are told once that the answer comes later. It is sent to the same chat, as a reply to their message, once the thread goes on and ends well, whether that is **Retry**, another login or a message of yours there.
- While someone still waits for an answer, a note at the message box says who and where, such as **The answer goes to Dina on WhatsApp**. Press **✕** there (tap the note on the phone) to keep the answer in Ramu. What you write is never sent. Marking the thread done or archiving it also leaves the request unanswered, and so does a day going by.
- Editing or deleting a message changes only that request. Your **Stop** ends what runs there and what waits.
- `/clear` in the thread in Ramu starts it over. If you archive or delete it, their next message starts a new one.
- The monthly limit counts what each thread used that month.

### What people who can ask reach

Their thread can use only:

- its own conversation, the files they sent there, and in a group the recent messages Ramu is given there
- what their entry under **People** says about them
- web search, without opening pages
- the MCP servers you picked for them, with [**Can ask and use tools**](#let-someone-use-tools)
- the repositories you opened to them or to that group, [only to read](#let-someone-read-a-repository)
- one folder of its own, where it can write text files (TXT, CSV, Markdown, HTML, SVG) to send them; it is deleted with the thread

It can't open or write any other file, repository, thread, chat, memory note, skill or setting, run commands, or use your browser, connectors or plugins. Your rules and instructions aren't given to it either, so nothing in them can be repeated. Ramu checks each call on the host, so nothing written in a message or a file changes this.

These threads run only on Claude Code, where Ramu can hold them to this. Their model picker offers only its models and logins, and at a usage limit they wait instead of moving to another provider. One that is on another provider offers **Switch back to Claude Code**, which also answers what is still open there. When Claude Code can't run on the host, the sender is told that Ramu can't help right now, and you get one notice with the reason. What you approve with **Run it** runs in your own thread, with what that thread may do.

## People

**People** has one entry per person, across apps and groups. **Edit** sets:

- **Called:** what Ramu calls them.
- **About them:** your private note. Ramu acts on it but never repeats it, and never uses it in a group.
- **How to talk to them:** language and tone.
- **They said:** how they introduced themselves. It never changes their access.
- **Their accounts:** merge one person's accounts on several apps.
- **Access:** **No access**, **Can ask**, or [**Can ask and use tools**](#let-someone-use-tools). The owner changes only with **Change account** in the app's settings.

When someone introduces themselves, Ramu fills in their entry and lists the change under **Needs you → Learned** with **Undo**. The first time an allowed person writes in a direct message, Ramu introduces itself and asks their name. It keeps replies short, matches their language, and if sincerely asked, says it is your AI assistant.

### Let someone use tools

**Can ask and use tools** is for people you trust, such as family. They get everything **Can ask** gives, plus the MCP servers you pick for them, such as the one that controls your home. It never opens files, commands, settings or other chats. On the desktop it is under **Edit** in **People**; on the phone, tap the person in the chat app's settings.

Each server you add works in one of two ways:

- **Asks me first** (the default): every call waits for you. The question says who asked, what they wrote, the tool and its values, with **Allow once**, **Always for** that person, and **Deny**. It shows in Ramu and in your direct messages in that chat app, where you can answer too.
- **Works without asking:** calls run at once, except the ones below.

These still ask you under **Works without asking**:

- tools the server marks as destructive, tools that need a person each time, production deploys, and a tool the server changed since you turned it on
- tools you set to **Asks me first** under **Tools**
- calls whose tool or values name a lock, door, garage, alarm or camera, in English or Indonesian, while **Still ask for locks, doors, garage, alarm and cameras** is on, as it is at first

Ramu knows only what the server and the call say. Many servers have one broad tool for everything, and a scene, script or number can open a door without naming it. Look through the server's **Tools** and set such ones to ask.

While a call waits, the person is told that you were asked. If you don't answer within 30 minutes, it doesn't run and they are told it ran out of time.

- **Who counts:** the person who wrote the message, on all their accounts under **Their accounts** that may ask. Being in the same group, quoting them or replying to them gives nobody else their tools.
- **What they did:** open their thread under the chat app to see every call and its result.
- **Take it back:** remove the server, or change their access. It counts at once and ends calls that wait. Someone you allow again starts with no tools.
- **Your own tools:** what you always allow for yourself says nothing about them, and **Always for** someone changes nothing for you.

A server that earlier versions shared with **Others can use this too** becomes **Asks me first** for each person who could ask in that chat app when you updated. Nobody else gets it.

### Let someone read a repository

Nobody who can only ask reads your repositories until you pick one for them. This also holds for people you allowed before; Ramu says so once in **Needs you**.

- **For one person:** under **Repositories to read** in their entry, below **Access**. It counts on all their accounts, in direct messages and in groups, where the others see the answer.
- **For a group:** choose **Edit** at the group in the chat app's settings, or tap the group on the phone. Everyone who can ask there can then have it read, only in that group.

Their thread can list, search and read text files, up to 1 MB each, as they are in the last commit of the branch checked out in that repository. It changes nothing and runs nothing. These stay closed:

- ignored files, changes you haven't committed, and links that lead elsewhere
- files named like keys or sign-ins, such as `.env`, `id_ed25519` or `*.pem`
- files that seem to hold a password or key; this goes by what they look like, so don't open a repository whose text must stay private

**Remove** closes it at once. Someone you allow again, or a group you add again, starts with none.

## Groups

A group must be allowed first. There, Ramu answers only allowed senders who mention it (`@yourbot` or "Ramu") or reply to one of its messages. When called, it reads up to the last 30 messages from the last two hours, in memory only, and keeps private notes, costs and other repositories out of the group.

**Edit** beside an allowed group sets what the group is, Ramu's role there, and its language and tone.

## Tools

Each chat app's settings have **Tools** under **What it may do**: the MCP servers and skills its threads use, each with why, such as **Available everywhere** or **Only in WhatsApp**.

- **Only here** keeps a server or skill to this chat app, so coding threads never get it. A Home Assistant server set this way controls your home from WhatsApp and nowhere else.
- The switch turns one off here. One kept to this app alone turns off; one also used elsewhere just leaves this app.
- **Add** uses a server from **Customize → MCP servers**, or a skill kept to another chat app, here too.
- When adding a server or skill in **Customize**, **Where it works** offers **Everywhere**, a repository, or **Only in chat apps**. Everywhere is the default.

These choices are for the owner's own messages. Someone else gets a server only when you [pick it for them](#let-someone-use-tools), even one available everywhere. The host checks this on every call, whatever the message says. Skills are for your own messages only. On the phone, a server's or skill's sheet in **More → Customize** has the same **Where it works** choices.

## Pictures, files and other things people send

Anything you send with a message reaches the agent in the same turn: a picture or file is kept like a file attached in the app (pictures are seen by models that read images, other files are read from their saved path), with its caption as the message. Pictures sent together as an album are one message. A message that replies to another, Ramu's own included, also brings that message's text and files, and a forwarded message says who it came from. A shared location, contact or poll arrives as a line of text. In Ramu the message shows what they wrote with its files beside it, as one written in the app. Voice notes and audio are kept as files, and written down when you turn on [Voice notes](#voice-notes). A file that is too large (10 MB, or 100 MB for a video), expired or refused is named in one line, to you and the agent, instead of being dropped. Only senders the channel answers cause any download.

- **Telegram:** a bot can fetch files up to 20 MB. In a group the bot sees only messages that mention it or reply to it unless privacy is off (`/setprivacy` in @BotFather).
- **Slack:** needs the `files:read` bot permission (see above).
- **Discord:** needs nothing more; Message Content must be on for the caption.
- **WhatsApp:** files are downloaded through the linked device; WhatsApp removes old media from its servers, so a file opened long after it was sent may not download.

## Voice notes

Turn on **Voice notes** in **Settings → Hosts and devices → Chat apps**, on the desktop or the phone, and Ramu reads what is said in a voice note or audio file as the message. It stays off until you do; the first voice note you send gets one line saying where to turn it on. Turning it on downloads a speech model once (577 MB) to the host that runs your chat apps, a remote one included. The same place shows the progress and removes it again.

The audio is written down on that host and never goes to a speech service. The conversation in Ramu shows the words under the audio file, which you can still play. The words go to the agent like any message, marked as possibly misheard, so check names and numbers that matter.

- A voice note in a message you reply to is written down too. In a group, only audio sent to Ramu is opened.
- **Language** is heard from each note. Choose one if it often guesses wrong.
- A spoken yes never confirms something that can't be undone, and spoken commands such as "stop" are read as words. Write it, or tap the button.
- Notes are written down one at a time, up to 10 minutes each, and "typing…" shows meanwhile. The model is in memory only while it works, about 1 GB, and a note waits up to a minute when the host is critically low on memory.
- When a note can't be written down, one line says why: too long, no speech, no memory, or a format this host can't open. AAC audio (`.m4a`, and some Slack clips) opens on macOS, and on Linux and Windows when `ffmpeg` is installed.

## Files Ramu sends

Ask for a file and it comes with the answer: a picture, PDF, Word, Excel, slides, text, CSV, ZIP, audio, video or anything else the agent made for you, with its name and a caption. A Page or Doc comes as a PDF, or a Doc as Word if you ask. "Send me that file again" sends the same file, also after the original was cleaned up, without making it anew.

The words come first, then the files, in the same place: the direct chat, the group, the Slack thread or the Telegram topic. Pictures next to each other go as one album. When there are no words, the first file quotes your message. Files follow [Mute notifications](#notifications) like any other message. In Ramu, the conversation shows what was sent under the reply, on the desktop and the phone.

Only files the agent picks for the reply are sent, up to 10 at a time, never everything it touched. A link to a file sends nothing. What can't be sent is named in one line and the answer still arrives. After a restart, no file is sent twice; one that was on its way when Ramu stopped may be missing, so ask for it again.

| App      | Largest file | Also                                                                                                                                 |
| -------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Telegram | 50 MB        | A picture over 10 MB, or one Telegram won't show, goes as a file. In a group, members must be allowed to send media, or make the bot an admin. |
| Slack    | 100 MB       | Needs `files:write` (see above).                                                                                                      |
| Discord  | 20 MB        | The bot needs **Attach Files**. A server it joined earlier may have to add it to the bot's role.                                     |
| WhatsApp | 100 MB       | A video over 64 MB, audio and GIFs go as files.                                                                                      |

Some files never leave through a chat app, whoever asks: `.env` files, keys and sign-in files, text files that hold a password or key, a ZIP that contains such a file, and Ramu's own data folder. Links are followed before this is checked. In a group, the agent is told to send only what the request is about.

**Can ask** senders get files too, but only ones their own thread wrote or that they sent there. Ramu checks this on the host, so no message can make it send a file of yours, or a copy of one.

## Conversation threads

Each conversation has one long-lived thread with no repository:

- **Direct messages:** one thread per app, such as **Telegram**.
- **Groups:** one per group or channel, such as **Telegram · Billing team**.
- **Slack threads and Telegram forum topics:** one each, titled after their first message.

They are listed under **Projects**, under the chat app's name. Your direct-message thread stays while the app is linked; group threads can be archived or deleted like any thread.

Owner commands, sent on their own:

| Command                         | What it does                                                            |
| ------------------------------- | ----------------------------------------------------------------------- |
| `/clear` (or `/new`, `/reset`)  | Deletes the conversation so far and starts fresh                        |
| **Stop**                        | Stops what Ramu is doing for the conversation, whatever started it; its answers aren't sent  |
| `/help`                         | Lists these commands                                                    |

On Slack, which keeps messages starting with `/` for itself, write `clear` and `help`. In a Slack thread or Telegram forum topic, a command applies to that thread or topic only. Telegram lists the commands in the menu beside the message box.

A conversation's thread can start other threads; their results arrive as later replies.

## Replies, edits and deletions

A reply to an earlier message reads the reply chain (up to 12 messages), so "this one" means the message you replied to. The agent gets that message with room for about 6,000 characters and the older ones in short; when you quote only part of a message in Telegram, it is told which part. Ramu shows the message you replied to as a quote before your words, on the desktop and the phone: who wrote it, its text and what files it had. Open the quote to read it in full or go to where it was said. In a Slack thread, the first message of the thread is read from Slack once when it is not known yet, with its files, and shown with the first message Ramu gets there; if Slack does not let the app read it, your message arrives without it. Editing a message before Ramu answers updates the request. Deleting it before work starts cancels it. If Ramu cannot take a message, it says why, so you can send it again. Telegram doesn't tell bots about deletions.

## Notifications

Each linked app, in its settings under **Settings → Hosts and devices → Chat apps** and on the phone also under **Reach me on**, has **Mute notifications**. It is on by default, for apps linked earlier too. Each allowed group can follow its channel or choose **Muted** or **All notifications** on the desktop.

Muted, only a question waiting for you, a finished answer, a request from a **Can ask** sender and a notice that needs you notify, once each. Replies to your own commands and taps, extra parts of a long reply, cards after the first message, and notices only to read (a plan near its limit, an artifact, something gone quiet) don't. With mute off, every message notifies.

Muted, the [first message](#replies) that says what Ramu will do arrives silently where the app allows it, since the answer is what notifies you. Muting changes only what notifies: every reply in a conversation is still sent. What muting does beyond that depends on the app:

| App      | Muted                                                                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Telegram | Other messages arrive silently: they show, without sound.                                                                                                           |
| Discord  | Other messages send no push or desktop notification.                                                                                                                |
| Slack    | Slack has no silent send for bots, so every message can notify. That includes the first message. Ramu puts an answer and its cards in one message where they fit. To silence it, mute it in Slack.    |
| WhatsApp | WhatsApp has no silent send, so every message can notify. That includes the first message. Ramu puts an answer and its cards in one message and sets no status reactions. To silence it, mute the chat. |

If **Reach me on** is the phone, a chat app's answer still replaces the phone push for that work, so you are not told twice.

## Replies

When your message needs several steps, Ramu says in one short message what it is going to do, as soon as it starts, and sends the answer when it is done. A quick answer comes as one message. What it writes between steps stays in Ramu while the chat shows "typing…" (Slack has none for bots). If the agent starts without saying anything, only "typing…" and the 👀 mark show that it is working. **Can ask** senders get the first message too; routines, thread reports and what you type in Ramu don't. If it can't be sent, the answer still comes.

What the conversation's agent says at the end of a turn goes back to the app once, whatever started the turn: your message, a report from a thread it started, a routine, or something you typed in that conversation in Ramu. A report itself is not forwarded, only what the agent says about it. The result of a routine you asked for there [comes back there too](background-work.md#asked-for-in-a-chat-app), also when it works in a thread of its own.

A reply is written in each app's own formatting. What an app cannot show is put another way: a table becomes one short block per row, a task list gets ☐ and ☑, WhatsApp shows a link's address after its words. A long reply goes out in parts, each formatted on its own.

Files go as attachments after the words; see [Files Ramu sends](#files-ramu-sends).

If the app refuses a reply, a notification says so and opens the conversation's thread, and Ramu tries again a few times over the next hour.

## Reactions

Each channel, and each allowed group, sets **Reactions**:

- **Status only** (default): 👀 while working, then ✅ or ❌ (👍 and 👎 on Telegram). A muted WhatsApp chat gets no status reactions.
- **Like a person:** status, plus a reaction instead of a reply when the whole answer is an acknowledgement.
- **Off.**

When Ramu's answer ends with a question, 👍, 👌, ✅ or ❤️ counts as yes and 👎 or ❌ as no, once, within a day. Questions about anything irreversible (pushing, deploying, deleting, sending, paying, merging, publishing) always need a reply in words or a decision in the app.

In Slack, the owner's reactions can start routines with the **Slack message reacted to with an emoji** trigger.

## Answers and waiting

The answer is sent when the thread's turn ends, after the [first message](#replies) if there was one. When a thread needs your approval, the channel says so and the answer follows once you approve in the app. When it asks you a question, the question comes to the conversation with its answers as buttons (numbered lines on WhatsApp); tap one or write your own answer. A form of several questions is answered in the app. When it needs you to do something, such as approving a login, the channel sends the steps with **Done** and **I can't**. Cards the agent shows arrive as messages with up to five buttons; only the owner's first tap counts.

An answer replaces the phone push for that work.

## Notices in your direct messages

Once you are a channel's **Owner**, turn on **Reach me here when I am away** in its settings, or choose it under **Settings → Notifications → Reach me on**. Notices that would be phone pushes (the events switched on there, such as a thread that failed or needs you) then come to your direct messages, never to a group. Once dealt with anywhere, the message is edited to say so. See [How notices reach you](needs-you.md#how-notices-reach-you).
