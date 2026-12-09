# Threads and Needs you

On the desktop, one sidebar runs down the window's left edge, and the place you pick in it fills the rest of the window. At its top are Ramu's logo with **New thread** (⌘N) and **Search** (⌘K, [below](#search)), then the places in this order: **Threads**, **Needs you**, **Pull requests**, **Issues**, **Routines** and **Docs**, each with its own shortcut. At its foot are **Customize** (⌘7, [Connectors](connectors.md), MCP servers and [Skills](memory-and-learning.md#skills)) and the [hosts footer](#hosts-footer). The sidebar stays the same whichever place is open. A place's own list, such as **Threads**' own list, is a column at the start of its page, and what you pick in it fills the rest. A place's count sits beside its name. **⌘N** starts what the place holds: a routine in **Routines**, a thread everywhere else. Each place keeps what you picked and where its list was scrolled when you switch away and back. **⌘B** folds the sidebar to a 52-pixel rail of the same icons and opens it again; in a window narrower than 900 pixels it starts folded.

The place and its list show where you opened a thread from, and the rest of the page shows the thread:

- From **Needs you**, the page stays on **Needs you**, and the thread opens with Needs you's list beside it, the thread marked in it; the list's first row goes back to the inbox. Answered items leave the list while their thread stays open, and **Next thread** (⌥⌘↓) and **Previous thread** (⌥⌘↑) move through it. **Show in Threads** in the header goes to the thread's home.
- A notification, a link, search or the command palette opens a thread in **Threads**, whatever place was on screen.

Back and Forward (⌘[ and ⌘], the mouse's side buttons, or a swipe between pages when macOS sets that to three fingers) go through what you opened, across places and hosts.

Beside the places, **Threads** says how many threads are running on every host, **Needs you** counts what waits on you in amber, and **Pull requests** counts those waiting on you that no row on **Needs you** holds ([below](#needs-you)). Group headings in a list show their number in plain text.

**Threads** is the one list of threads: every host's, whatever its project, including threads with no project. Chips above it filter by state (**Active**, **Done**, **Archived** or **All threads**), project, identity (with two or more) and host; a chip set to anything but its default is highlighted with **×** to clear it, and the window remembers them until it closes. Active threads list **Pinned**, then **Needs you**, **Working**, **Ready for review** and **Idle**, newest first in each, with **Done** folded at the bottom. **Ready for review** and **Idle** show their newest ten until **Show more**. Each row names its project and branch; a thread waiting on you says whether it needs an **Approval** or has a **Question**. A thread another thread started sits under it, and the count beside the starter folds them away. The agent's mark shows only when your threads use more than one agent; who started a thread and which agents worked in it are in the card that opens when you hover over the row. The open thread fills the rest of the page. The project's files and Git are the **Explorer** and **Source Control** buttons in the header. The project switcher there moves to another project, and the **⋯** beside it has **Open project**, **New thread**, **Rename**, **Delivery…**, **Set up CI…** and the rest of the project's actions; **Settings → Projects** has every host's projects with the same actions ([Managing projects](working-with-agents.md#managing-projects)). With no thread open, the page shows the [overview](#threads-overview). The phone's **Threads** tab is the same one list, with state, host and identity chips; a project's actions are under **⋯** beside it in **New thread**'s project list.

The phone has five tabs: **Threads**, **Needs you**, **Pull requests**, **Issues** and **More**. **More** holds **Routines** and **Artifacts**. **Hosts** is the button at the top left of **Threads**, next to **Settings**. Links to the phone's older places (**Work**, **More → Pull requests**, **More → Settings**) still open these.

## Search

**Search** at the top of the sidebar (⌘K) searches every connected host at once: threads, pull requests, settings and actions (commands). **Search thread messages** (⌘⇧K, also in the command palette) searches the text of threads' messages.

## Hosts footer

The foot of the sidebar shows how many hosts are online, such as **2 hosts online**. It opens one list: each host with its status and plan usage, then **Usage and limits** (the [Usage](providers.md#usage) dialog, ⌘8), **Connect a phone** ([Remote hosts](remote-hosts.md)), **Manage hosts…** (**Settings → Hosts and phones**) and **Settings**, which shows the account you are signed in with. The gear beside it opens **Settings** (⌘,).

## Starting a thread yourself

**New thread** (⌘N, at the top of the sidebar or in the project's **⋯** menu, or in the overview after picking a project) opens a thread's message box with that project's defaults and the model, effort, access and checkout pickers. Sending with a project chosen opens the new thread right away, with your message and **Starting the agent…** while it sets up. With **Choose for me**, the box stays until it has picked the project. If the thread can't start, you're back in the box with your message still in it. Notes about where the thread will work, the worktree details, the projects to choose from and anything that went wrong show as rows at the top of the box, above its chips, each with at most one action.

The mark above the box says who you are talking to: the project's initial in a project, and Ramu's logo with no project. The options row has one checkout chip; for a new worktree it reads **New isolated worktree** (or **worktrees** for a project with several repositories), and **Worktree details…** in its menu shows the branch and folder each one gets.

**Choose for me** reads your first message and picks where it starts, with no extra step:

- **One project** it names or clearly fits: the thread starts there, in that project's default checkout.
- **Several projects** when the request names them and needs changes in each (such as an API in one and the screen that calls it in another): one thread starts in each, at the same time, and each is told which part is its own and that the others have their own thread. The first one opens.
- **Something new** that needs its own project (an app, a site, a tool): the thread starts in **No project** and asks the agent to create the project, under the short folder name Ramu suggests, the same way **New project** does below. Nothing is created until the agent has settled the name and stack with you. Something that needs no project, such as a question or a one-off page, starts with **No project** (on the phone, **Standalone**).

When it can't tell (more than one project could fit, or none does), it asks, with **New project**, **No project** and the projects to choose from. **New project** starts in No project and asks the agent to create one. The agent asks at most three questions, names the stack in one line, creates the folder, runs the framework's own generator and commits. The thread then moves into the new project and continues there with a goal checked by its build and tests ([Agents](working-with-agents.md#threads-started-by-agents)).

On the desktop, **New project…** in the Project picker does the same, and a host with no projects shows **Start something new** beside **Open a folder**. Both also take a project name and a stack:

- **Agent recommends** (the default): the agent asks what it can't work out and picks the smallest stack that does the job. Agents write code quickly, so it starts without a framework unless the app needs sign-in, stored data, many routed pages, or is a phone or desktop app.
- **No framework:** a static site, Vite (no framework), Node (no framework), Go, Rust, Swift, or **No generator**, where the agent writes every file.
- **Framework:** Next.js, Vite + React, Vite + Vue, Nuxt, Astro, React Native (Expo), a Node API with Hono, Django, FastAPI, Rails, Tauri, Electron or Flutter. Libraries aren't stacks: the agent adds them when the app needs them, such as TanStack Router once a React app has several pages and TanStack Query once it fetches server data.

With one of Ramu's stacks or **No generator**, Ramu creates the project itself (the stack's generator, `ramu.json` and a first commit) and the thread starts in it with your message, with no agent turn spent on setup.

**Other framework…**: type any framework, such as SvelteKit, Laravel or Kotlin. The agent looks up its official create command on the web and shows you the commands, with the documentation they came from, before anything runs. A SwiftUI or Android app, or Kotlin Multiplatform, starts from Xcode's, Android Studio's or JetBrains' own wizard rather than a command, so the agent writes the project's files itself.

The folder goes where your projects go (see below). **Change…** next to it opens the host's folder browser to put it somewhere else.

**Where a new project goes.** The host proposes the folder you last chose, else the folder that holds most of your projects, else a projects folder you already have (`~/Projects`, `~/Developer`, `~/Code`, `~/src` and the like), else a new `~/Projects`. It never puts a project straight into your home folder. When an agent creates the project, a card in the thread shows the folder with **Change…**, **Create project** and **Not now**, on the desktop and the phone. The host remembers the folder you approve or pick, so the next project goes there from any device. With Full access the card appears only the first time on a host. After that the agent creates the project in the remembered folder and says where it went. Other access modes always ask.

**Choosing a folder.** **Open a folder** on this computer uses the system folder dialog. For another host, for a clone, for **Change…**, and on the phone, Ramu shows the host's own folder browser. It starts at **Locations**: your home folder, the computer's root, each mounted drive (on macOS the volumes in `/Volumes`; on Linux drives mounted under `/media`, `/run/media` and `/mnt`; on Windows each drive letter), then your project folders. You can open any folder the host's user can read, or type or paste a path with the pencil button (**Type a path** on the phone). A path can start with `~` for the home folder. A filesystem root or an operating-system folder such as `/usr` or `C:\Windows` can't be a project, but you can open the folders inside it. Only owner devices can browse. To keep browsing inside chosen folders, start the host with `RAMU_BROWSE_ROOTS` set to them, separated by `:` (`;` on Windows).

On the phone, the project list has **New project**, shown as **Start something new** when the host has no projects. It starts the agent-led way, and the choice stays with the draft. The rest of the path to a live app is in [Shipping an app](shipping.md).

## Threads overview

With no thread open, **Threads** shows an overview of what is going on beside its list, for the hosts the list's host filter shows. It has the [Live apps](deploy.md#the-live-card), the pull requests waiting on you that no row on **Needs you** already holds (**All … in Pull requests** for the rest), and a summary of how many threads are working, waiting and failed per host, or per project with one host. A summary row filters the list to that host or project. With a project picked in the list's filter, the Live apps show only its card and **Open project** opens it, with its files, Git and its own threads. **New thread** starts a thread in the project you pick. Threads started while their host was away are listed at the top with **Starts when … is back**. Opening a thread replaces the overview.

In the list, **Done** and **Archived** are folded at the bottom; choosing either in the state filter opens it, 25 threads a page, newest first, with **Newer** and **Older**; older finished threads are read from each host only when you go there.

**Pull requests** ([Git hosting](git-hosting.md#the-pull-requests-page)), **Routines** ([Background work](background-work.md#routines)) and **Docs** ([Artifacts](artifacts.md)) are places of their own in the sidebar.

### Issues

**Issues** lists issues from every connected tracker on every connected host in one list, newest change first, read without a model call:

- **GitHub:** open issues of each project's repositories, and open issues anywhere that involve your account (assigned to you, mentioning you, opened or commented on by you), through the same `gh` sign-in or saved token as pull requests.
- **GitLab:** open issues of each project's repositories, and open issues assigned to you on the same server.
- **Jira** and **Linear**, built into Ramu: open issues assigned to you (on Linear also those in your teams; on Jira also those you reported or watch), once you sign in ([Jira and Linear](connectors.md#jira-and-linear)). Each issue's project is matched to a Ramu project with the same name or alias, or the Linear team's or Jira project's key.

When neither Jira nor Linear is signed in, **Connect Jira or Linear** below the list opens their sign-in; on the phone it says to sign in on the computer running Ramu, where keys are kept. **Closed** and **All** also read Jira's and Linear's issues finished in the last month. Filter by **State** (open, closed or all), tracker and project; with several trackers the list is grouped by tracker. Each row shows the issue's key and status, **Yours** when it is assigned to you, its project, and the threads and pull requests linked to it: threads started from it or naming it, their pull requests, and pull requests that name it in their title or branch. A tracker that could not be read says why above the list, and the others still show. Hosts keep the list for a minute; **Refresh** (pull down on the phone) reads the trackers again.

On the phone, **Issues** is its own tab. Tapping an issue opens a sheet with the start of its description, **New thread**, its threads and **Open … in the browser**. With no tracker connected the tab says how to connect one, and a host whose Ramu is too old to list issues asks you to update it.

Choosing an issue shows it beside the list: its key, status, project, description, and the threads and pull requests linked to it, with **Open in browser**. **Start a thread** opens a new thread in the issue's project (a repository's own project, or for Jira and Linear the project matched to the tracker's project), or in the project you pick on that issue's host. The box holds the issue's title, and its text goes to the agent as context. Once started, the thread is linked to the issue: work handed to threads about the same issue continues it, a GitHub or GitLab issue is closed by the thread's pull request, and any other issue is named in the pull request's description with its key and address. A Jira or Linear issue also gets a link to the pull request, after the connector's **Ask** or **Allow** ([Jira and Linear](connectors.md#jira-and-linear)).

## Needs you

**Needs you** (⌘2) is a triage inbox of what waits on you, across every connected host, whatever host the thread list's host filter shows. Its **Waiting** tab, its badge in the sidebar and the phone's tab count the same things, so they always give one number; anything you put in **Later** leaves that count until it comes back. **Pull requests** has a badge too, in the sidebar and on the phone's **Pull requests** tab: the pull requests whose next step is yours (a review asked of you, or one of yours that is ready to merge, has failing checks or requested changes, or is blocked) that no thread on **Needs you** already holds, so nothing is counted on both. Both badges are red, since both wait on you, and show 99+ past 99. Totals that wait on nobody get no badge.

It has three tabs:

- **Waiting** lists what waits on you in four groups, most urgent first:
  - **Decide**: questions, approvals and connector sign-ins, threads held by cleanup, goals that are blocked (with the reason and a reply box that resumes the goal) or at their turn limit (with **Continue** and **Mark done**), but not goals you paused yourself, a host low on memory or [disk space](working-with-agents.md#disk-space), and reminders that are due.
  - **Failed**: failed threads you haven't opened and goals that failed their check, threads stuck on an offline host, and live apps that are down.
  - **Ready for review**: pull requests waiting on you (replies ready to send, ready to merge, in conflict, or with nobody asked to review), and what a [pinned page](artifacts.md#pinned-pages) raised.
  - **Gone quiet**: what started and then stalled ([below](#gone-quiet-later-and-learned)).

  What it last saw on a host that is offline follows under **Last seen on offline hosts**, with its buttons off, counted nowhere, since the host may have dealt with it meanwhile. When nothing waits, it says **Nothing waits on you**.
- **Later** lists what you put away and when each comes back, with **Bring back**.
- **Learned** lists [learning reviews](memory-and-learning.md) waiting for you to apply or dismiss them, the rules Ramu learned from what you put in **Later**, the people Ramu learned about, and **Done for you**.

Rows are plain, with no buttons on them: the title, where it is (project · host) and how long ago, and one muted line of what it asks. What waits on you is marked in the primary accent, what failed in red; the badges use the same accent. On the desktop the row you pick shows in a pane beside the list: its title, one line of where it is, and the question with its options (or the item's step) once, with its own **Send** and **Dismiss**; on the phone a sheet opens with the same. Under it are **Open thread** and one **Later** menu (**Until tomorrow**, **Until it changes**, **Until a date…**), and for anything that is not a question or approval a quiet **Dismiss**, which puts it in **Later** until it changes. On the desktop the keys work while the inbox is on screen, and nothing they do animates:

| Key | Does |
| --- | --- |
| **J** / **K** (or ↓ / ↑) | Moves to the next or previous row |
| **A** | Allows an approval once, or answers: focuses the question's answer, or takes the item's first step |
| **D** | Denies an approval, or dismisses anything else into **Later** until it changes |
| **L** | Puts it in **Later** until tomorrow |
| **Enter** | Opens its thread |

**Reminders** from your routines each have **Done** (the routine moves on to its next time), **Snooze** (in 1 hour, tomorrow at 9:00 or next week) and **Open**. A reminder also shows as a notification with **Done** and **Snooze 1 hour**.

**Held by cleanup** lists threads that cleanup would have archived or deleted but left alone because their worktree has changes that aren't committed, or commits that no remote branch (and no other branch) holds. Each shows with **Keep** (cleanup never touches it again), **Push** (for unpushed commits) and **Discard** (deletes the thread, its worktree and the changes in it, after asking). The host checks each one again whenever the list is read, after a push, an archive or **Mark done** anywhere, and every minute, so a thread that was archived, reopened, marked done or deleted, or whose work is now committed and pushed (by its agent, a terminal or **Push**), leaves the list within a minute at most.

### The next step

Each item's next step is in its pane or sheet, found without a model call. The usual one is one tap: **Allow once** for an approval, an option for a single-choice question, the agent's own button (such as **Sign in**) beside **Done** and **I can't** when it asks you to do something, **Retry** or **Mark done** for a failure, **Review and send** for drafted replies, **Request review** for a pull request nobody was asked to review, **Stop idle** for a host low on memory, **Free up space** for a host low on disk. Other questions open in place with **Answer**. A question may mark one option **Recommended**; for a choice that can be reversed, the agent may also say when it goes ahead with that option if nobody answers, and the card shows the time. Once it went ahead, the question says so; tell the thread if you want otherwise, and it follows that and undoes what the recommended answer changed. Threads that start threads decide product and design choices themselves with their own recommendation in one line, and ask only for what the [autonomy policy](../security-model.md#autonomy-policy) always asks about. Each thread takes one row, its most urgent reason, with **+N more** for the rest. **Open thread** goes where its next step is: an approval or question opens the thread that asked, scrolled to the request; a pull request opens its review; a failure opens its thread, which ends on the error. Viewer devices see the pane and the sheet without buttons. When what lets a thread continue is up to you, such as resuming a goal at its turn limit, its hover card says so.

A paired phone gets a push when a thread finishes, stops with an error or needs you, except about a thread you are looking at: open on the phone with Ramu in front, or on screen in a focused desktop window. Notifications follow you to the device you are using. While you are using the desktop app (its window in front, and a key or the pointer touched in the last two minutes), the phone gets no push from that host at all: the app's own notifications show what happened. While the phone app is open and in front, it shows its own in-app banners instead of pushes, and the desktop raises no system notification. Opening a thread on the phone also clears its pushes from the notification list.

Notifications about a thread clear once they're dealt with on any device. One that says a thread finished, failed or needs you goes when its notice is read or cleared, or when the thread starts working again. A question the agent can keep working without has its own, which stays until that question is answered, dismissed or no longer needed. Deleting a thread clears its pushes. If Ramu was closed on the phone, its pushes clear the next time it's open and reaches the host. The desktop clears only the notifications it has shown since it opened. A push from an artifact, or about a routine run that couldn't start, stays until you clear it.

On an iPhone, one **Live Activity** follows the work on the host you follow. In the Dynamic Island it shows Ramu's mark in white, and beside it how long the work has run, in purple, a hand and the number waiting for you in amber, or the state's symbol: red when one failed, green when all of it is done. Expanded and on the Lock Screen it says how many threads run, need you, failed or finished (never a zero) and lists up to three of them, the most urgent first, each with what it is doing: **Working**, **Needs approval**, **Question**, **Limit reached**, **Needs you**, **Failed** or **Done**. A thread whose turn ended while its sub-agents or the commands it waits on (tests, a build) still run stays **Working**, so the activity says the work is done only after its last turn. Tapping it opens the thread it lists first.

It starts when a thread starts working or needs you while Ramu is open, or when you next open Ramu during that work. Only the app starts it, never the host, so it always has what it needs to keep updating and to leave when the work is over; there is only ever one. It changes with every thread of that stretch of work and stays while any of them works or waits for you. When none has for a few seconds (a moment between turns, or while a message you steered in is taken up, does not count), it shows the finished threads as done, or as failed, and leaves the Lock Screen about four minutes later, or at once when you open a thread it reported finished. Opening Ramu ends one left over from work that is already over. While Ramu is closed it keeps up through Ramu Link when the host is signed in to your Ramu account; those updates carry counts only, so thread names show only when Ramu updated it itself. Without them it keeps the last state it knew, and after ten minutes without an update turns grey and says **Open Ramu to update**. Swiping it away hides it until the next work. **Settings → Notifications → Live Activities** in Ramu turns it off, and **Settings → Apps → Ramu → Live Activities** on the iPhone offers **More Frequent Updates**.

A live address that stops answering opens a **Down:** thread in the project, notifies you and is listed under **Live apps down** at the top of the overview, with **Open** and **Fix it**, until it answers again ([Live address and uptime](deploy.md#live-address-and-uptime)).

### Gone quiet, Later and Learned

**Gone quiet** lists what started and then stalled with nobody asking you, from each reachable host's own state and with no model call:

- A pull request a Ramu thread opened that has waited on review or on checks, with nothing happening on it, for more than **Gone quiet after** days (3 by default). It opens the pull request.
- Mail you sent with no reply for that many days, read from the newest sent mail of the last month when a Gmail or Outlook connector is on and signed in. Only headers are read. It opens the conversation in your mailbox.
- A thread that has waited on you for more than a day. It keeps its own row in its own group, and the row adds how long it has waited.

Each row says why and since when, such as "Waiting on review for 4 days · since 3 Dec", and counts in the badge once.

**Later** on any item puts it away until tomorrow (09:00 on your device's clock), until it changes (its thread moves, its wait starts again or a newer notice replaces it, or else a month passes), or until a day you pick (09:00 that day). It leaves **Waiting** and the badge on every device and comes back by itself; **Bring back** in **Later** brings it back now. Each host keeps its own **Later** list.

Putting the same kind of item in **Later** twice within a month (the same kind of row in the same project, repository or recipient, such as approvals in one project, or pull requests in acme/app waiting on review) teaches Ramu a rule, such as "Pull requests in acme/app waiting on review wait 7 days before they show". A toast says what it learned, with **Undo**. The rule hides what it covers until it has waited three days longer than the item had, and learning the same kind of item again extends it. Each rule is saved as a memory note too, so agents know it. **Learned** lists every rule with **Undo**, which ends it, archives its note and shows what it hid again; forgetting the note in **Memory** ends the rule as well. Rules made with **Not urgent** before **Later** replaced it are kept and listed the same way. Each host keeps its own rules, and every device applies them.

### When a row appears and goes

Each host decides what waits on you from its own state; a row goes as soon as that state changes on any device, and another host's rows change as quickly as the host's own, from its events rather than a timer.

| Row | Appears when | Goes when |
| --- | --- | --- |
| Approval, sign-in or question | An agent asks and waits for you | You answer it anywhere, the turn is stopped, or the thread is archived, marked done or deleted |
| Failed | A thread's turn stops with an error you haven't opened on this device | You open it, retry it, or the thread is archived, marked done or deleted |
| Pull request (on a thread) | The thread's pull request has replies to send, is ready to merge, has conflicts or has nobody asked to review | Its next step is no longer yours, it is merged or closed, or the thread is archived, marked done or deleted |
| Goal blocked, at its turn limit or failing its check (under **Goals**, a failed check under **Failed**) | The thread's goal stops on you; a goal you paused stays out | You reply, continue or finish it, the goal ends, or the thread is archived, marked done or deleted |
| Host low on memory | The host reports too little free memory | It has room again, or this device no longer reaches it |
| Host low on disk | The host's free disk space is low | It has room again, or this device no longer reaches it |
| **Learned** | A thread's lessons wait for **Apply** | You apply or dismiss them |
| **Held by cleanup** | Cleanup's hourly pass finds a thread past its time with work not committed or pushed | The thread is archived, reopened, marked done, kept or deleted, or its work is committed and pushed |
| **Stuck on an offline host** | A thread was working when its host went offline | The host is back, or you continue the thread on another host |
| **Reminders** | A routine's reminder time comes | **Done** or **Snooze** |
| **Live apps down** | A live address stops answering | It answers again |
| **Pinned pages** | A [pinned page](artifacts.md#pinned-pages) sends a notification | You open the page or press **Done**; a newer one from the same page replaces it |
| **Done for you** (in **Learned**) | Ship pushes a fix without asking | A week passes |
| **Gone quiet** | A pull request or sent mail waits past **Gone quiet after**, or a thread waits on you for a day | The pull request or mail moves, or the thread is answered, archived, marked done or deleted |
| **Later** | You put an item in **Later** | Its day comes, it changes, or **Bring back**; until then it is out of **Waiting** and the count |
| Rule in **Learned** | You put the same kind of item in **Later** twice within a month | **Undo**, or its memory note is forgotten |
| Notice in the notification list or the phone's **Missed** | A thread finishes, fails or needs you, or the host sees checks fail or a review asked of you | You read or clear it, the thread starts working again, or it is archived, marked done or deleted; a pull request's once its checks pass or the review is no longer asked |

The sidebar's and the phone's tab badges count everything on **Waiting** but what was last seen on offline hosts, each thread once, the same on the desktop and the phone. A thread waiting for room to start shows on its own row in **Threads**, not here, and gives up its place when it is archived or marked done. App and provider updates show in the notification list only.

### How notices reach you

Each host decides where every notice goes, with no model call:

- **One event, one notice.** Every event has its own ID (a thread's turn that finished, failed or stopped for you, a question, a routine run, a pull request's commit), so a host that sees it again, after a restart included, sends nothing more. The ID is the same on every host that sees the event, so when two [linked hosts](remote-hosts.md) watch the same pull request, the first to see its checks fail tells you and the other stays quiet. A linked host that cannot be reached at that moment does not hold the notice back.
- **One place.** While you use Ramu on the desktop or phone, the app shows its own banner and nothing else goes out. Work you asked for in a [channel](channels.md) conversation gets its answer there, which is its notice, with no push. Otherwise the notice goes to **Reach me on**: your phone, or your direct messages on a linked channel (Telegram, Discord, Slack or WhatsApp) whose owner you linked, never both. A channel that cannot be reached right then leaves the notice to the phone.
- **Records are silent.** A chat line, a **Needs you** row or a notice in the list never sends a push of its own.
- **Merged.** The first notice goes at once; any more within the next two minutes arrive together as one, such as "3 threads finished". Tapping the push opens **Needs you**, and it clears once each notice in it is dealt with.
- **Dealt with once, cleared everywhere.** A notice sent to a channel is edited to say **Dealt with** once you act on it anywhere, where the app allows editing (Telegram, Discord, Slack, and WhatsApp within 15 minutes of sending); no further message is sent. A notice about failing checks or a live app that is down carries **Fix it** in the channel too.
- **Quiet until needed**, when on, lets only urgent notices out: an approval or question, a failure, a live app that is down and failing checks. Everything else, including what has gone quiet, waits in **Needs you**; a reminder you set for a time still arrives. The host looks for what has gone quiet as often as **Look for what went quiet** says (every 4 hours by default) and tells you once about each new item.
- **Quiet hours** hold notices until they end, then send what they held as one. The desktop raises no system notification during them; the notices wait in the app.
- **A second try for what blocks work.** A thread stopped for your approval or answer and still waiting after an hour is sent once more to the other place: to your phone if it was a banner in the app or went to a channel, to a linked channel's direct messages if it went to the phone. It waits for quiet hours to end, then waits in **Needs you**.
- **Your pull requests.** From the pull request lists the host already reads, it tells you once when checks fail on a new commit of your pull request, or when a review is asked of you. The notice opens the pull request and leaves on its own once the checks pass or the review is no longer asked. A repository the host reads for the first time tells you nothing about what was already so.
- **Plans near their limit.** From the [Usage](providers.md#usage) readings the host already keeps, it tells you once per usage window when a provider plan passes 80%, with the next step: the provider threads move on to when it runs out, or adding a fallback in **Usage**. The notice opens **Usage** and leaves once the window resets.
- **Fix it** on a notice about failing checks or a live app that is down, in the desktop's notification list or a channel, starts a thread on the pull request's branch with the failing checks as its brief (or asks the thread already on it), or asks the thread of the app that is down. Ramu learns from **Fix it**: once you choose it three times in a row on failing checks in one repository, or on a live app that is down in one project, the next one there starts its fix by itself, and the thread reports as usual. Dismissing such a notice instead teaches it to wait for you again, and a project whose **Start threads** asks first is always left to you. Watching and building these notices take no model call; only the thread **Fix it** starts or asks does.
- **Don't tell me about this** on a notice in the desktop's notification list mutes its kind. A short note says so, with **Undo** and **Settings**, which opens **Muted notifications** to turn it back on later.

**Settings → Notifications**, on the desktop and the phone, holds **Reach me on** (a linked channel is offered on the desktop once its owner is linked), **Quiet hours** (off by default; times on the host's clock), **Quiet until needed** (off by default) with **Look for what went quiet** and **Gone quiet after**, **Second try for approvals and questions** (on by default) and **Muted notifications**, with **All notifications** to turn every kind off or on at once and a switch for each kind. Each host keeps its own. The phone's own **Background alerts** switches still choose which pushes it shows.

### Running and Resources

On the phone, **Resources** at the top of **Threads** shows, on owner devices, what working threads use:

- A memory bar per host: Ramu's threads, Ramu itself, other apps and what is available, with Ramu's share of the CPU and **Low memory**.
- Threads, heaviest first, each with a memory bar next to the heaviest thread's and a CPU bar where full is one busy core. A thread with servers shows how many.

Expand a thread to see its agent, terminals, commands, test devices and servers, each with **Stop**. A command still alive under finished work reads **Still running**. Figures are approximate and are read only while the tab is open. Ramu never stops work by itself.

On the phone, the host's own work (such as learning or memory cleanup) is listed under **On the host** in **Threads**, beside **Resources**, with **Stop** for work that can be stopped safely. **Needs you** holds only what waits on you.

### Learned and Done for you

- **Learned** lists [learning reviews](memory-and-learning.md) waiting for you to apply or dismiss them, and the rules learned from **Later**, each with **Undo**.
- **Done for you**, under **Learned**, lists what [shipping](git-hosting.md#shipping-a-change) did without asking in the last week, such as "Fixed failing checks on #42" or "Replied to reviewers on #42". A row opens its thread. **Undo** on a fix pushes a commit that reverts it and tells the thread not to push it again. It works while nothing came after the fix on the branch and the checkout has no uncommitted changes; otherwise undo it from the thread. **Undo** on replies deletes the replies Ramu posted; the fixes stay pushed.

Nothing needs clearing. Rows leave as you answer or finish them.
