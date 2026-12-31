# Threads and Needs you

On the desktop, one sidebar runs down the left edge:

- At the top: **Search** (⌘K, [below](#search)).
- Rows: **New project**, with a **New thread** button at its end (when your hosts all run a Ramu too old for projects, the row itself is **New thread**), **Needs you**, **Pull requests**, **Issues**, **Customize** ([Connectors](connectors.md), MCP servers and [Skills](memory-and-learning.md#skills)) and **More**, which holds **Routines**, **Artifacts**, [Usage and limits](providers.md#usage) and **Customize sidebar…**, where you choose which places are rows.
- Your [projects and threads](#projects-and-threads).
- At the foot: the [hosts footer](#hosts-footer).

Opening a place leaves the sidebar as it is, with your threads one click away. **Customize** lists its sections in a column beside the sidebar; drag its edge to resize it (double-click makes it follow the window again). In a narrow window the sections are tabs above the content. Each place remembers what you picked and its scroll position. **⌘N** starts what the place holds: a routine in **Routines**, a thread everywhere else. **⌘B** hides the sidebar, leaving New, Search and the bell in the window's title bar; narrow windows start hidden. Back and Forward (the arrows in the title bar, ⌘[ and ⌘], or the mouse's side buttons) move through what you opened, across places and hosts.

A thread opens beside the sidebar, wherever you open it from: **Needs you**, a notification, a link, search or the command palette. **Next thread** (⌥⌘↓) and **Previous thread** (⌥⌘↑) move through the thread list. ⌘1 to ⌘8 (Alt+1 to Alt+8 on Windows and Linux) open the thread at that place in the thread list, and ⌘9 the last one. While other threads wait on you, a button above the message box says what comes next, such as **Next: question in Fix login** (**2 need you · Next** in a narrow window). A question on a thread's card in the conversation you are in is scrolled to and opened there. Otherwise it opens that thread at what it needs, across hosts, in the order **Needs you** lists them; ⌥⌘N does the same. With a thread open beside its project, the button shows once, over the project's message box, and leaves out the conversations you already see. It steps aside while the card it leads to, or something you are answering, is on screen.

In the message box, **Enter** sends and **Shift+Enter** starts a new line. ⌘⇧Enter sends your reply and then opens the next waiting thread. While the agent is working, ⌘Enter steers or queues ([Messages while an agent works](background-work.md#messages-while-an-agent-works)). On a tablet or phone with a hardware keyboard, ⌘Enter (Ctrl+Enter on Android) does both: it sends and moves on, or steers or queues while the agent works.

**Needs you** counts what waits on you, and **Pull requests** counts the pull requests that need you ([below](#needs-you)).

The phone has five tabs: **Work** (your projects and threads), **Needs you**, **Pull requests**, **Issues** and **More** (**Routines**, **Artifacts**, **Usage and limits**, **Resources**, **Customize** and **Settings**).

## Projects and threads

The sidebar lists your projects and every host's threads, with or without a repository:

- **Filter** narrows the list to threads that need you or are running, or to a repository, identity or host. The **×** beside it, or ⌥⌘F (Ctrl+Alt+F), clears the search and every filter. Archived threads are never listed here; see [Archived projects and threads](working-with-agents.md#archived-projects-and-threads).
- Pinned threads come first, then those that need you, are working, are waiting and are finished. Drag a row to set your own order, or choose **Sort by dragging** in **Filter**; **Sort automatically** goes back. Done threads fold at the bottom and open ten at a time, newest first.
- A project is one row that says how its threads stand. They list [beside the project](channels.md#a-projects-threads).
- Threads started while their host was away show **Starts when … is back**.
- Hover a row to see who started it and which agents worked in it.

[Managing repositories](working-with-agents.md#managing-repositories) covers the repository menu and **Settings → Repositories**.

## Search

**Search** (⌘K) searches every connected host at once: threads, pull requests, settings and actions. **Search thread messages** (⌘⇧K) searches the text of messages.

## Hosts footer

The foot of the sidebar shows who is signed in, or the host, with a dot for whether your hosts are online; it reads **Connecting…** until each has answered or had its time. It opens a list of each host with its status, then **Connect a phone** ([Remote hosts](remote-hosts.md)), **Manage hosts…** and **Settings** (⌘,). A gauge beside it appears while a login in use is close to its limit (amber dot) or at it (red dot). Hover it to see which logins, how much each plan has left, when it resets, and whether another login of that provider still has room. Click it to open [Usage and limits](providers.md#usage).

## Starting a thread yourself

**New thread** (⌘N, the button at the end of the **New project** row, or **+** on the **Threads** heading) opens a message box with the repository's defaults and pickers for model, effort, access and checkout. Sending opens the thread at once with **Starting the agent…**. If it can't start, your message is back in the box. For a new worktree the checkout chip reads **New isolated worktree**; **Worktree details…** shows the branch and folder.

What you send, here or from [New project](channels.md), is in the list at once and says **Starting…** until its agent runs. You can go anywhere meanwhile, or start another; it opens by itself only while you are still on the page you sent it from. If it can't start after you left, its row says why and keeps your message: open it to have the message, files and settings back in the box.

**Choose for me** reads your first message and picks the repository, or starts a project when the work needs several:

- **One repository** it names or clearly fits: the thread starts there.
- **Several repositories** that all need changes: a new project starts with your message, those repositories in its **Context**, and the model, effort and access you chose. It starts the threads and reports as one. Its first line names the repositories; until it has started a thread, **Use one repository instead** there brings your message and files back to New thread to choose one.
- **Something new** that belongs to none of them: the thread starts with **No repository** (**Standalone** on the phone), and the agent creates a repository when the work needs one.

When it can't tell, it asks. If the request may need more than one, **Start a project with …** is among the choices. It also asks when the repositories belong to different identities or are on different hosts, since one project leads threads on its own host. Files, mentions and added context go along with whatever you choose, and your message leaves the box only once it has started.

When no repository matches, it asks, offering **No repository**, **Ask in a project** (your message moves to a new project for you to send) and the matching repositories.

**Building something new:** ask for it in a project, or in a thread with no repository. The agent creates the repository and the work continues there ([Agents](working-with-agents.md#threads-started-by-agents), [Shipping an app](shipping.md)). To make the folder yourself, use **Empty repository…** in **Settings → Repositories**: a name and where it goes.

**Where a new repository goes:** the folder you last chose, else where most of your repositories are, else an existing repositories folder (`~/Projects`, `~/Developer`, `~/Code`, `~/src`), else a new `~/Projects`, never your home folder itself. When an agent creates one, a card shows the folder with **Change…**, **Create repository** and **Not now**. With Full access it doesn't ask.

**Cloning over SSH or HTTPS:** when the host refuses a clone over SSH (no key, an unknown or changed host key), Ramu tries once over HTTPS with the account you signed in to for that server (GitHub, GitLab or Azure DevOps in **Settings → Git**, else the host's own Git credentials), and the reverse when HTTPS is refused. It says which one worked and tries that one first for the server next time. A missing repository or an unreachable server is not retried.

**Choosing a folder:** on this computer, **Open a folder** uses the system dialog. For another host, for a clone and on the phone, Ramu shows the host's folder browser, starting at your home folder, the root and each mounted drive. You can type a path (`~` works). System folders such as `/usr` or `C:\Windows` can't be repositories. Only owner devices can browse. To limit browsing, start the host with `RAMU_BROWSE_ROOTS` set to the allowed folders, separated by `:` (`;` on Windows).

## Issues

**Issues** lists issues from every connected tracker on every host, newest change first:

- **GitHub:** open issues in your repositories, and anywhere that involves you, through the same sign-in as pull requests.
- **GitLab:** open issues in your repositories, and those assigned to you.
- **Jira** and **Linear:** open issues assigned to you (also your teams' on Linear; reported or watched on Jira), once you [sign in](connectors.md#jira-and-linear). Each is matched to a Ramu repository by name, alias or key.

Filter by state, tracker, repository and identity. **Clear filters** (⌥⌘F, or Ctrl+Alt+F) shows everything again, here and on every other page with filters. Issues are grouped into **Assigned to you**, **In your repositories** and **Elsewhere, involving you**. Each row shows the key, status, **Yours** when assigned to you, the repository and linked threads and pull requests. Each tracker's issues show as it answers, over the list from last time, and the page names the ones still being read. A tracker that fails says why while the others still show. **Refresh** (pull down on the phone) reads them again.

**Load more issues** adds the next ones below, newest change first over every tracker and host, as far back as each tracker goes; with a filter on, it reads only where matching issues can be. A computer that can't be reached keeps the others going, and pressing again tries it again.

**Search** (`/` on desktop) filters the loaded issues as you type and, once you pause, asks each service's own search, so it also finds older issues the list has not loaded, within the state shown. A number finds that issue. GitHub and GitLab search the same places the list reads; Jira and Linear search the issues the list covers, with no age limit on closed ones. A host that is offline, or runs an older Ramu, is searched only in the issues already loaded, and the page says so.

Choosing an issue shows it in full, with its formatting: who opened it, assignees, priority, labels and milestone, its description, and its latest comments, with a link to the rest on the tracker. When the tracker or the host can't be reached, the start of the description still shows.

On the phone an issue opens on its own page: the title, its key (which opens it on the tracker; hold it for **Copy link** and **Share**), its facts, the projects, threads and pull requests already on it, then its description and comments. The main action stays at the bottom, and the **⋯** menu has the rest. Hold an issue in the list for the same actions without opening it. A link to an issue in a thread, a pull request or another issue opens this page too; one none of your hosts can find opens in the browser. On a wide tablet the list stays beside the issue.

**Start project**, there and on the issue's row, opens [New project](channels.md) with the issue written in the message box and its full text as context. Nothing is sent until you send it, and the project takes the issue's title. Ramu looks for the issue's repository among your hosts by its Git remote, never by its name:

- **On this host:** it is added to the project as context, so the threads it starts work there.
- **On another linked host:** the page names that host, and **Start it there** moves the project to it.
- **On none:** the page offers **Clone repository** and **Use an existing clone**. You can plan in the meantime; nothing is cloned until you ask.
- **An issue that names no repository**, such as one in Jira or Linear: add a repository as context, or go on without one.

Once a project or thread is on the issue, the button opens it instead (**Open project** or **Open thread**). The **⋯** menu has the rest: **Start another project**, **Edit brief…**, **Copy prompt**, **Start in another repository** and, for a small issue whose repository is on the host, **Start thread** and **Start with plan first**. A host that runs an older Ramu starts threads only.

Work started from an issue stays linked: a thread's pull request closes a GitHub or GitLab issue, or names any other issue in its description. A Jira or Linear issue also gets a link to the pull request, by the thread's access mode or the connector's own choice.

## Needs you

**Needs you** is one list of what waits on your decision or answer across every connected host. Its list, the sidebar badge and the phone's tab always show the same number. **Pull requests** has its own badge for every pull request whose next step is yours; its tooltip says how many of them **Needs you** lists too, such as **6 need you, 2 of them in Needs you**.

Items are grouped most urgent first:

- **Decide:** questions, approvals, connector sign-ins and secrets, threads held by cleanup, [learned skills](memory-and-learning.md#learning) waiting for **Apply**, hosts low on memory or [disk space](working-with-agents.md#disk-space) or overloaded, hosts [the Ramu account signed out](account.md#when-the-account-signs-a-device-out), chat apps and AI provider logins that need you to sign in again, devices waiting to connect, and due reminders.
- **Failed:** failed threads you haven't opened, and threads stuck on an offline host.
- **Ready for review:** pull requests waiting on you.

Items last seen on an offline host show under **Last seen on offline hosts**, without buttons or counts.

Pick a row to see it in a pane (a sheet on the phone) with its question or next step and **Open thread**. Desktop keys:

| Key | Does |
| --- | --- |
| **J** / **K** (or ↓ / ↑) | Next or previous row |
| **A** | Allow once, or answer, or take the first step |
| **D** | Deny an approval |
| **Enter** | Open its thread |

**Reminders** from routines have **Done** and **Snooze**.

**Held by cleanup** lists threads cleanup left alone because their worktree has uncommitted changes or unpushed commits, with **Keep**, **Push** and **Discard** (asks first). A thread leaves the list within a minute once its work is committed and pushed, or it is archived, reopened, marked done or deleted.

### The next step

Each item's next step is usually one tap: **Allow once**, an answer option, **Retry** or **Mark done** for a failure, **Review and send** for drafted replies, **Request review** for a pull request with no reviewer, **Stop idle** for a host low on memory, **Free up space** for a host low on disk, **Sign in** for a signed-out chat app or login, **Review** or **Deny** for a device that wants to connect. When an agent asks you to do something, its button (such as **Sign in**) sits beside **Done** and **I can't**.

A question may mark one option **Recommended** and, for a reversible choice, say when it goes ahead with it if nobody answers. If it did, tell the thread if you want otherwise and it undoes that. Threads that start threads make product and design choices themselves, and ask only what the [autonomy policy](../security-model.md#autonomy-policy) requires.

Each thread takes one row for its most urgent reason, with **+N more**. **Open thread** and [**Next**](#threads-and-needs-you) go straight to the request, review or error. A question is ready for your answer; an approval keeps the keyboard in the message box, so a key you were typing can't allow it. Viewer devices see items without buttons.

In the thread itself, the line above the message box says why it needs you, with the same words and first step as its row: **Goal reached its turn limit** with **Continue**, **Stopped by an error** with **Retry**, **Held by cleanup** with **Push** or **Keep**, a reminder with **Done** and **Snooze**. A question or approval whose card is in view needs no line; when its card is out of view, or a helper asked, **Show**, **Answer** or **Sign in** takes you to it. On the phone it stays a chip above the message box, and **Next** opens it for you. The line goes when the need is settled on any device. Opening a failed thread takes it off the count, but its line stays until the thread goes on or is marked done.

### Where a thread stands

What is true of a thread now stays in one row above the message box, on the desktop and the phone, however far you scroll. What happened stays in the conversation. The row holds:

- what needs you, as above
- its pull request, with its checks, conflicts, a queued or automatic merge, and **Open PR**, plus **Resolve conflicts** while it has some
- **Ready for a pull request** with **Create pull request**, and one being created or that could not be
- a usage limit, its own or that of threads it started
- messages paused by a **Stop**, with **Resume messages**, and a paused or blocked goal, with **Resume goal**
- waiting for room, with **Start now**, or for another thread, with **Open thread**
- work that was pushed, and **Done** with **Reopen**

With several, the row shows the one that matters most: what needs you, then what failed or is stuck, then what is ready, then what is under way, then what is finished. **+2** at its end opens the others as a list. Press the words where they have a small arrow to read or change the rest.

A finished state, such as a merged pull request, leaves once you have seen it and moved on from the thread, when you send a message, or with **×**. One that failed or waits stays for as long as it is true.

### Phone notifications and Live Activity

A paired phone gets a push when a thread fails or needs you, unless you are looking at that thread. A routine's run sends one when it finishes, under **Routines**. Any other finished thread sends one only when **Finished work** is on; otherwise it shows its unread dot and its row's state. While you use the desktop app, or the phone app is open, the app shows its own banner instead, and a banner you can see on your computer [makes the phone wait](#how-notices-reach-you). Notifications clear on every device once dealt with. A push about one thread opens that thread. One that isn't about a thread opens the place that lists it: a review asked of you opens **Pull requests**, a device asking to pair opens **Devices**, and several together open **Needs you** when one is a question, approval or failure, otherwise **Work**. A pull request being ready to merge sends nothing: **Pull requests** and the **Merge** button show it. A plan near its limit sends nothing either; the gauge at the foot of the sidebar shows it.

On an iPhone, a **Live Activity** follows the work on the host you follow: how long it has [worked](background-work.md#messages-while-an-agent-works), how many threads need you, failed or finished, and up to three threads with their state. Tapping it opens the first. A project, in Ramu or a chat app, shows there only while it waits on you; the threads it starts show as their own. It leaves the Lock Screen a few minutes after the work ends. While Ramu is closed it updates through [Ramu Link](remote-hosts.md#ramu-link) when the host is signed in to your Ramu account, with counts only. Turn it off in **Settings → Notifications → Live Activities**.

### When a row appears and goes

A row goes as soon as its state changes on any device.

| Row | Appears when | Goes when |
| --- | --- | --- |
| Approval, sign-in or question | An agent asks and waits | You answer anywhere, the turn stops, or the thread is archived, done or deleted |
| Failed | A turn stops with an error you haven't opened. The row says the error in short | You open or retry it, or the thread is archived, done or deleted |
| Pull request | The thread's pull request has replies to send, is ready to merge, has conflicts or has no reviewer | Its next step isn't yours, it's merged or closed, or the thread is archived, done or deleted |
| Chat app or login signed out | A chat app you linked ended its sign-in, or a thread stopped because its login was refused and no other login or fallback model can go on. One row per app or login on each host, also when several threads stopped on it; a connection problem is not a sign-out | You sign in again |
| Device wants to connect | A device asks to pair, or another host to link itself. **Review** shows the number to compare; there is no way to allow it from the row. The buttons show only where you may manage that host's devices | You answer, or the request expires |
| Host low on memory or disk | The host reports too little | It has room again |
| Host overloaded | The processor stays busy. The row says what uses it, measured over every process on the host: a thread by name, with **Stop**, when it uses at least half of the CPU in use and more than any other app; the other apps by name when Ramu's part is under a quarter; otherwise both parts in percent. Helper processes count as their app | The processor has room again |
| **Learned skills** | A skill an agent learned waits for **Apply** | You apply or dismiss them |
| **Held by cleanup** | Cleanup finds a thread past its time with unpushed work | The work is pushed, or the thread is kept, archived, reopened, done or deleted |
| **Stuck on an offline host** | A working thread's host went offline | The host is back, or you continue elsewhere |
| **Reminders** | A routine's reminder is due | **Done** or **Snooze** |

### How notices reach you

Each host decides where every notice goes, with no model call:

- **One event, one notice,** even across restarts and [linked hosts](remote-hosts.md). One still waiting to go when the host stops goes out then, or when it starts again.
- **One place.** While you use Ramu, the app shows a banner and nothing else goes out. Work asked for in a [channel](channels.md) is answered there. Otherwise the notice goes to **Reach me on**: your phone or a linked channel's direct messages, never both.
- **Your computer first.** When you work in another app and a connected computer shows the banner, the phone or chat app waits about five minutes. It hears only if you have not dealt with the thing by then, opened its banner or looked at its thread on any of your devices. It hears at once when nobody is at the computer (no key or pointer for two minutes, a locked screen or a computer going to sleep), when no banner was shown there (this event is off or **Only in Ramu**, the system does not allow notifications, or that computer runs an older Ramu), and when the computer locks, is left or loses its connection during the wait. A reminder at a time you set goes to both on time. Wayland does not say when you last used the computer, so nothing waits for one that uses it.
- **What it says.** On the phone, the name of the thread or project with **Finished**, **Needs your input** or **Stopped with an error**, as in the app, and never the question or an answer. The name shows on the lock screen and passes through Expo's push service and Apple's or Google's; anything in it that looks like a password or key is left out. Hide it with your phone's own notification settings, or switch the event off below.
- **Merged.** Notices within two minutes of the first arrive together, such as "3 threads finished". On the computer, three or more banners within a few seconds of each other become one. An approval, a question, a reminder you set, or a device asking to pair or for a permission always shows on its own there.
- **Cleared everywhere.** A channel notice is edited to **Dealt with** once you act on it anywhere.
- **You choose what notifies you.** Each kind of event has its own choice for this computer and its own switch for the phone and chat apps (below). Whatever you turn off still shows in **Needs you** or on the thread's row. A device asking to pair, or a new one that was added, always notifies you.
- **Quiet hours** (off until you set them) hold notices and send them as one when they end, on the phone and as one banner on the computer. The phone's waits for the computer's in the same way. What you dealt with meanwhile is left out. A reminder you set for a time inside them still arrives on time.
- **A second try.** An approval or question still waiting after an hour is sent once more to the other place.
- **Your pull requests.** You hear once when a review is asked of you.
- **Notices have no list.** What waits for you is in **Needs you** and on the thread rows; a toast shows only what needs you at that moment.

**Settings → Notifications** lists each event once, with a choice for this computer and a switch for the phone and chat apps. The phone, and a browser page, show only the switch:

| Event | What it covers | This computer | Phone and chat apps |
| --- | --- | --- | --- |
| **Needs you** | An approval, a question, or a goal or usage limit that waits for you | Banner | On |
| **Failed work** | A thread or a routine run stopped with an error | Banner | On |
| **Finished work** | A thread finished | Off | Off |
| **Routines** | A reminder, a wait that ended or a run that finished or could not start | Banner | On |
| **Review requests** | A pull request asks for your review | Banner | On |
| **Artifacts** | A notice from an artifact you allowed to notify you. Shown once one may, or when you changed it | Banner | On |

- **This computer** (desktop only) is kept on that computer and covers every host it is connected to. **Banner** shows a system notification while you are in another app and a toast while you are in Ramu, **Only in Ramu** shows just the toast, and **Off** shows neither. **Notifications on this computer** says whether the system lets Ramu notify you, with a test or the way to allow it. **Notification sound** is the system's sound or none, for every banner. On a Mac, **Bounce the Dock icon when Ramu needs you** (off) bounces it once with a banner that needs you.
- **Phone and chat apps** holds **Reach me on** and a switch per event, kept on each host. **Notifications on this phone**, in the phone's own settings, turns all of them on or off for that phone.
- **Quiet hours** apply to both.

A routine's run tells you once, when all of it has ended: after its last step, not at each turn, and not for what you ask in its thread later. It stays quiet when the routine's own message reached you at its time, or when its result goes to a chat app, which notifies you itself. A routine that runs often notifies you each time; turn that off for all routines with **Routines**.

### Running and Resources

On the desktop, **Resources** opens on the host of the thread you opened last, or else this computer; its host menu shows another until you close the page, and the sidebar’s host filter doesn’t change it.

On the phone, **Resources** under **More** shows owner devices what working threads use on one host: its memory, processor and storage, then threads heaviest first, **Ramu** itself and **Other apps**, each with memory and processor. While work waits because the host is short of something, one line says how many threads wait and why, and opens to them with **Start now**; when Ramu's service answers late, **Ramu is slow to respond** shows. The desktop's page shows the same. It starts on the host of the thread you opened last, or else the host you browse threads on. With more than one linked host, tap the host name under the title to see another; an offline one says so, and the host you browse threads on stays as it is. Expand a thread to see its agent, terminals, commands, test devices and servers, each with **Stop**. What Ramu stops by itself is in [Agents see and free resources](background-work.md#agents-see-and-free-resources).
