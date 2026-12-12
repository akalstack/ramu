# Threads and Needs you

On the desktop, one sidebar runs down the left edge:

- At the top: **New thread** (⌘N) and **Search** (⌘K, [below](#search)).
- The places, each with its own shortcut: **Threads**, **Needs you**, **Pull requests**, **Issues**, **Routines** and **Docs**.
- At the foot: **Customize** (⌘7: [Connectors](connectors.md), MCP servers and [Skills](memory-and-learning.md#skills)) and the [hosts footer](#hosts-footer).

A place's own list is a column at the start of its page, and what you pick fills the rest. Each place remembers what you picked and its scroll position. **⌘N** starts what the place holds: a routine in **Routines**, a thread everywhere else. **⌘B** folds the sidebar to a rail of icons; narrow windows start folded. Back and Forward (⌘[ and ⌘], or the mouse's side buttons) move through what you opened, across places and hosts.

A thread opens in **Threads**, beside the thread list, wherever you open it from: **Needs you**, a notification, a link, search or the command palette. **Next thread** (⌥⌘↓) and **Previous thread** (⌥⌘↑) move through the thread list. ⌘1 to ⌘8 (Alt+1 to Alt+8 on Windows and Linux) open the thread at that place in the thread list, and ⌘9 the last one. Once the thread on screen no longer waits on you and others do, a button such as **Next: 2 threads need you** opens the next one, across hosts, in the order **Needs you** lists them: in the thread's header on the desktop, floating over the conversation on the phone. In its message box, ⌘Enter sends your reply and then opens the next waiting thread; while the agent is working, ⌘Enter steers or queues instead ([Messages while an agent works](background-work.md#messages-while-an-agent-works)). A tablet or phone with a hardware keyboard works the same way: **Enter** sends, **Shift+Enter** starts a new line, and ⌘Enter (Ctrl+Enter on Android) sends and moves on, or steers or queues while the agent works.

Beside the places, **Threads** counts running threads on every host, **Needs you** counts what waits on you, and **Pull requests** counts those waiting on you that **Needs you** doesn't already hold ([below](#needs-you)).

**Threads** is one list of every host's threads, with or without a project:

- Chips filter by state (**Active**, **Done** or **All threads**), project, identity and host. Archived threads are never listed here; see [Archived chats and threads](working-with-agents.md#archived-chats-and-threads).
- Active threads group as **Pinned**, **Needs you**, **Working**, **Ready for review** and **Idle**, newest first, with **Done** folded at the bottom.
- A thread started by another thread sits under it.
- Hover a row to see who started it and which agents worked in it.
- The header has **Explorer**, **Source Control**, the project switcher and the project's **⋯** menu (**Open project**, **New thread**, **Rename**, **Delivery…**, **Set up CI…** and more). **Settings → Projects** has every host's projects ([Managing projects](working-with-agents.md#managing-projects)).

The phone has five tabs: **Threads**, **Needs you**, **Pull requests**, **Issues** and **More** (**Routines** and **Artifacts**). **Hosts** and **Settings** are at the top of **Threads**.

## Search

**Search** (⌘K) searches every connected host at once: threads, pull requests, settings and actions. **Search thread messages** (⌘⇧K) searches the text of messages.

## Hosts footer

The foot of the sidebar shows how many hosts are online. It opens a list of each host with its status and plan usage, then **Usage and limits** ([Usage](providers.md#usage), ⌘8), **Connect a phone** ([Remote hosts](remote-hosts.md)), **Manage hosts…** and **Settings** (⌘,).

## Starting a thread yourself

**New thread** (⌘N) opens a message box with the project's defaults and pickers for model, effort, access and checkout. Sending opens the thread at once with **Starting the agent…**. If it can't start, your message is back in the box. For a new worktree the checkout chip reads **New isolated worktree**; **Worktree details…** shows the branch and folder.

**Choose for me** reads your first message and picks where to start:

- **One project** it names or clearly fits: the thread starts there.
- **Several projects** the request needs changes in: one thread starts in each, each told which part is its own.
- **Something new** (an app, a site, a tool): the agent creates a project after settling the name and stack with you. Something that needs no project, such as a question, starts with **No project** (**Standalone** on the phone).

When it can't tell, it asks, offering **New project**, **No project** and the matching projects.

**New project** (or **Start something new**) asks for a name and what you want to build; you can mention a preferred language or framework. The agent picks a maintained stack, follows its official setup, records the dev, build, test and quick-check commands in `ramu.json`, initializes Git and continues with a goal ([Agents](working-with-agents.md#threads-started-by-agents), [Shipping an app](shipping.md)).

**Where a new project goes:** the folder you last chose, else where most of your projects are, else an existing projects folder (`~/Projects`, `~/Developer`, `~/Code`, `~/src`), else a new `~/Projects`, never your home folder itself. A card shows the folder with **Change…**, **Create project** and **Not now**. With Full access it asks only the first time on a host.

**Cloning over SSH or HTTPS:** when the host refuses a clone over SSH (no key, an unknown or changed host key), Ramu tries once over HTTPS with the account you signed in to for that server (GitHub, GitLab or Azure DevOps in **Settings → Git**, else the host's own Git credentials), and the reverse when HTTPS is refused. It says which one worked and tries that one first for the server next time. A missing repository or an unreachable server is not retried.

**Choosing a folder:** on this computer, **Open a folder** uses the system dialog. For another host, for a clone and on the phone, Ramu shows the host's folder browser, starting at your home folder, the root and each mounted drive. You can type a path (`~` works). System folders such as `/usr` or `C:\Windows` can't be projects. Only owner devices can browse. To limit browsing, start the host with `RAMU_BROWSE_ROOTS` set to the allowed folders, separated by `:` (`;` on Windows).

## Threads overview

With no thread open, **Threads** shows an overview for the hosts in its filter: [Live apps](deploy.md#the-live-card), pull requests waiting on you, and how many threads are working, waiting and failed per host or project. Threads started while their host was away show **Starts when … is back**.

**Done** lists 25 threads a page, newest first.

**Pull requests** ([Git hosting](git-hosting.md#the-pull-requests-page)), **Routines** ([Background work](background-work.md#routines)) and **Docs** ([Artifacts](artifacts.md)) are their own places.

### Issues

**Issues** lists issues from every connected tracker on every host, newest change first:

- **GitHub:** open issues in your projects' repositories, and anywhere that involves you, through the same sign-in as pull requests.
- **GitLab:** open issues in your projects' repositories, and those assigned to you.
- **Jira** and **Linear:** open issues assigned to you (also your teams' on Linear; reported or watched on Jira), once you [sign in](connectors.md#jira-and-linear). Each is matched to a Ramu project by name, alias or key.

Filter by state, tracker and project. Each row shows the key, status, **Yours** when assigned to you, the project and linked threads and pull requests. A tracker that fails says why while the others still show. **Refresh** (pull down on the phone) reads them again.

Choosing an issue shows its details. **Start a thread** opens a thread in the issue's project with the issue as context. The thread stays linked: its pull request closes a GitHub or GitLab issue, or names any other issue in its description. A Jira or Linear issue also gets a link to the pull request, after the connector's **Ask** or **Allow**.

## Needs you

**Needs you** (⌘2) is a triage inbox of what waits on you across every connected host. Its **Waiting** tab, the sidebar badge and the phone's tab always show the same number. **Pull requests** has its own badge for pull requests whose next step is yours that no **Needs you** row holds, so nothing counts twice.

It has three tabs:

- **Waiting**, most urgent first:
  - **Decide:** questions, approvals, connector sign-ins, threads held by cleanup, blocked goals or goals at their turn limit, hosts low on memory or [disk space](working-with-agents.md#disk-space), and due reminders.
  - **Failed:** failed threads you haven't opened, goals that failed their check, threads stuck on an offline host, and live apps that are down.
  - **Ready for review:** pull requests waiting on you, and what a [pinned page](artifacts.md#pinned-pages) raised.
  - **Gone quiet:** what started and then stalled ([below](#gone-quiet-later-and-learned)).

  Items last seen on an offline host show under **Last seen on offline hosts**, without buttons or counts.

- **Later:** what you put away and when it comes back, with **Bring back**.
- **Learned:** [learning reviews](memory-and-learning.md), rules learned from **Later**, and **Done for you**.

Pick a row to see it in a pane (a sheet on the phone) with its question or next step, **Open thread** and a **Later** menu (**Until tomorrow**, **Until it changes**, **Until a date…**). Desktop keys:

| Key | Does |
| --- | --- |
| **J** / **K** (or ↓ / ↑) | Next or previous row |
| **A** | Allow once, or answer, or take the first step |
| **D** | Deny an approval, or dismiss into **Later** until it changes |
| **L** | **Later** until tomorrow |
| **Enter** | Open its thread |

**Reminders** from routines have **Done**, **Snooze** and **Open**.

**Held by cleanup** lists threads cleanup left alone because their worktree has uncommitted changes or unpushed commits, with **Keep**, **Push** and **Discard** (asks first). A thread leaves the list within a minute once its work is committed and pushed, or it is archived, reopened, marked done or deleted.

### The next step

Each item's next step is usually one tap: **Allow once**, an answer option, **Retry** or **Mark done** for a failure, **Review and send** for drafted replies, **Request review** for a pull request with no reviewer, **Stop idle** for a host low on memory, **Free up space** for a host low on disk. When an agent asks you to do something, its button (such as **Sign in**) sits beside **Done** and **I can't**.

A question may mark one option **Recommended** and, for a reversible choice, say when it goes ahead with it if nobody answers. If it did, tell the thread if you want otherwise and it undoes that. Threads that start threads make product and design choices themselves, and ask only what the [autonomy policy](../security-model.md#autonomy-policy) requires.

Each thread takes one row for its most urgent reason, with **+N more**. **Open thread** goes straight to the request, review or error. Viewer devices see items without buttons.

### Phone notifications and Live Activity

A paired phone gets a push when a thread finishes, fails or needs you, unless you are looking at that thread. While you use the desktop app, or the phone app is open, the app shows its own banner instead. Notifications clear on every device once dealt with.

On an iPhone, a **Live Activity** follows the work on the host you follow: how long it has run, how many threads need you, failed or finished, and up to three threads with their state. Tapping it opens the first. A chat, in Ramu or a chat app, shows there only while it waits on you; the threads it starts show as their own. It leaves the Lock Screen a few minutes after the work ends. While Ramu is closed it updates through [Ramu Link](remote-hosts.md#ramu-link) when the host is signed in to your Ramu account, with counts only. Turn it off in **Settings → Notifications → Live Activities**.

A live address that stops answering opens a **Down:** thread, notifies you and shows under **Live apps down** with **Open** and **Fix it** until it answers again ([Live address and uptime](deploy.md#live-address-and-uptime)).

### Gone quiet, Later and Learned

**Gone quiet** lists what stalled with nobody asking you:

- A pull request a Ramu thread opened, waiting on review or checks with no activity for more than **Gone quiet after** days (3 by default).
- Mail you sent with no reply for that long, when a Gmail or Outlook connector is signed in. Only headers are read.
- A thread that has waited on you for more than a day.

**Later** puts an item away until tomorrow (09:00), until it changes, or until a day you pick. An approval, a question or a sign-in has no **Later**: the agent is stopped until you answer, so you allow, deny, answer or stop the thread instead. It leaves **Waiting** and the badge on every device and comes back by itself.

Putting the same kind of item in **Later** twice within a month teaches Ramu a rule, such as "Pull requests in acme/app waiting on review wait 7 days before they show". A toast offers **Undo**. Each rule is also saved as a memory note, so agents know it. **Learned** lists every rule with **Undo**. Each host keeps its own **Later** list and rules.

### When a row appears and goes

A row goes as soon as its state changes on any device.

| Row | Appears when | Goes when |
| --- | --- | --- |
| Approval, sign-in or question | An agent asks and waits | You answer anywhere, the turn stops, or the thread is archived, done or deleted |
| Failed | A turn stops with an error you haven't opened | You open or retry it, or the thread is archived, done or deleted |
| Pull request | The thread's pull request has replies to send, is ready to merge, has conflicts or has no reviewer | Its next step isn't yours, it's merged or closed, or the thread is archived, done or deleted |
| Goal | The goal is blocked, at its turn limit or failing its check (not when you paused it) | You reply, continue or finish it, or the goal ends |
| Host low on memory or disk | The host reports too little | It has room again |
| Host overloaded | The processor stays busy. The row says what uses it, measured over every process on the host: a thread by name, with **Stop**, when it uses at least half of the CPU in use and more than any other app; the other apps by name when Ramu's part is under a quarter; otherwise both parts in percent. Helper processes count as their app | The processor has room again |
| **Learned** | A thread's lessons wait for **Apply** | You apply or dismiss them |
| **Held by cleanup** | Cleanup finds a thread past its time with unpushed work | The work is pushed, or the thread is kept, archived, reopened, done or deleted |
| **Stuck on an offline host** | A working thread's host went offline | The host is back, or you continue elsewhere |
| **Reminders** | A routine's reminder is due | **Done** or **Snooze** |
| **Live apps down** | A live address stops answering | It answers again |
| **Pinned pages** | A [pinned page](artifacts.md#pinned-pages) notifies | You open it or press **Done** |
| **Done for you** | Shipping pushes a fix without asking | A week passes |
| **Gone quiet** | A pull request, sent mail or thread waits too long | It moves, or the thread is answered, archived, done or deleted |
| **Later** | You put an item away | Its time comes, it changes, or **Bring back** |

### How notices reach you

Each host decides where every notice goes, with no model call:

- **One event, one notice,** even across restarts and [linked hosts](remote-hosts.md).
- **One place.** While you use Ramu, the app shows a banner and nothing else goes out. Work asked for in a [channel](channels.md) is answered there. Otherwise the notice goes to **Reach me on**: your phone or a linked channel's direct messages, never both.
- **Merged.** Notices within two minutes of the first arrive together, such as "3 threads finished".
- **Cleared everywhere.** A channel notice is edited to **Dealt with** once you act on it anywhere.
- **Quiet until needed** lets only urgent notices out: approvals, questions, failures, live apps down and failing checks.
- **Quiet hours** hold notices and send them as one when they end.
- **A second try.** An approval or question still waiting after an hour is sent once more to the other place.
- **Your pull requests.** You hear once when checks fail on a new commit, or a review is asked of you.
- **Plans near their limit.** You hear once per usage window when a plan passes 80%, with the next step ([Usage](providers.md#usage)).
- **Fix it** on a notice about failing checks or a down app starts a thread to fix it. After you choose it three times in a row for the same repository or project, Ramu starts the fix by itself; dismissing such a notice turns that off again.
- **Don't tell me about this** mutes a kind of notice, with **Undo**.
- **On the phone, More → Notifications** lists what your hosts are keeping for you, newest first, with how many on its row in **More**. A tap opens what a notice is about and takes it off every device, a swipe dismisses it, a long press offers its other steps (**Fix it**, a reminder's **Done** and **Snooze 1 hour**, **Don't tell me about this**), and **Clear all** empties the list.

**Settings → Notifications**, on the desktop and the phone, holds **Reach me on**, **Quiet hours**, **Quiet until needed** with **Look for what went quiet** and **Gone quiet after**, **Second try for approvals and questions** and **Notify me about**, a switch per kind. Each host keeps its own settings.

### Running and Resources

On the phone, **Resources** at the top of **Threads** shows owner devices what working threads use: memory per host, threads heaviest first with memory and CPU, and **Service responsiveness**. Expand a thread to see its agent, terminals, commands, test devices and servers, each with **Stop**. Ramu never stops work by itself. The host's own work (such as learning) shows under **On the host**.

### Learned and Done for you

- **Learned** lists [learning reviews](memory-and-learning.md) waiting for you, and the rules learned from **Later**, each with **Undo**.
- **Done for you** lists what [shipping](git-hosting.md#shipping-a-change) did without asking in the last week, such as "Fixed failing checks on #42". **Undo** on a fix pushes a revert commit, while nothing came after it on the branch; **Undo** on replies deletes them.
