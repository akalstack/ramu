# Ramu, Work and Needs you

On the desktop, the rail along the window's left edge has three places: **Ramu**, **Work** and **Needs you**. Below them are **Connect a phone** and the account button, whose menu opens **Settings…** (⌘,), **Usage** (⌘⇧U, which opens **Settings → Usage and limits**), **Connectors** and **Plugins**. A page fills the window beside the rail. While a thread or project is open, the sidebar beside it lists every open thread on that host, whatever its project, as **Work → Threads** does: **Pinned**, then **Needs you**, **Working**, **Ready for review** and **Idle**, newest first in each, with **Done** folded at the bottom. **Ready for review** and **Idle** show their newest ten until **Show more**. Each row names its project and branch; a thread waiting on you says whether it needs an **Approval** or has a **Question**. A thread another thread started sits under it, and the count beside the starter folds them away. The agent's mark shows only when your threads use more than one agent; who started a thread and which agents worked in it are in the card that opens when you hover over the row. The project's files and Git are the **Explorer** and **Source Control** buttons in the header. The project switcher there moves to another project, and the **⋯** beside it has **Open project**, **New thread**, **Rename**, **Finish line…**, **Set up CI…** and the rest of the project's actions. Every project's threads are in **Work → Threads**.

The phone has the same places as its tabs: **Ramu**, **Work**, **Needs you** and **Settings**.

## Ramu

The app opens on **Ramu**: the chat with Ramu on the host on screen. The header names the host, with a picker when more than one host is reachable. Send `/new` to begin a new session; the next message carries the last few exchanges. When the chat moves files to the trash or backs them up before a change, the newest steps are listed under it with **Undo**. On the phone, **Ramu** is the first tab, with the same header, `/new` and **Undo** (the steps sit above the message box). **Settings → Appearance → Open Ramu on** chooses what the app shows when it starts, on the desktop and the phone alike ([Configuration](configuration.md)). Each thread the chat starts shows as a [work card](working-with-agents.md#work-cards), and `@` in the message box, on the desktop and the phone, sends a message straight to a running thread or starts a thread in a project.

### Morning brief

Once a day at the time in **Settings → Notifications → Morning brief** (08:00 in the host's time zone unless you change it, or **Off**), each host sends a brief: a notification that opens **Needs you**, and a card at the top of it. On the desktop, **Ramu**'s page shows what is live instead: up to three things that wait on you, each with its answer, approval or **Retry** beside it, the threads running now and how many finished since your last visit. On the phone, **Ramu** shows the threads running now above the message box, each one tap from open, and how many finished since your last visit; what waits on you is counted on **Needs you**. It lists what needs a fix (checks that failed on your pull request, a review waiting on you, a live app that is down, a plan near its limit), what finished since the brief before, what waits on you (the same threads **Needs you** lists), what is running and the routines still to run today, each thread with **Open**. Each item that needs a fix carries the one step that deals with it: **Fix it** on failing checks starts a thread on the pull request's branch with the failing checks as its brief (or asks the thread already on it), and opens it; **Fix it** on a live app that is down asks its **Down:** thread; a review opens the pull request; a plan near its limit opens **Usage**. On Mondays it also says what [cleanup](working-with-agents.md#cleanup-without-asking) did in the last week, such as "Cleaned 31 threads, 9 worktrees, 4.2 GB", with **Undo** for the threads it archived. The host fills the card from its own state, with no model call; it shows the current state each time you look, and **×** puts it away on every device until the next day.

## Starting a thread yourself

**New thread** (⌘N, at the top of the sidebar or in the project's **⋯** menu, or in **Work → Threads** after picking a project) opens a thread's message box with that project's defaults and the model, effort, access and checkout pickers. Sending with a project chosen opens the new thread right away, with your message and **Starting the agent…** while it sets up. With **Auto**, the box stays until it has picked the project. If the thread can't start, you're back in the box with your message still in it.

With **Auto**, a request that fits no project asks where to start. **New project** starts in No project and asks the agent to create one. The agent asks at most three questions, names the stack in one line, creates the folder, runs the framework's own generator and commits. The thread then moves into the new project and continues there with a goal checked by its build and tests ([Agents](working-with-agents.md#threads-started-by-agents)). **No project** (on the phone, **Standalone**) is for something that needs no project yet, such as a page or a question.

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

## Work

**Work** has five tabs:

- **Threads**: threads on every host, pinned first, then by what they need: **Needs you**, **Working**, **Ready for review** and **Idle**. A thread another thread started on the same host, such as a review, is nested under it when both are in one group, and the count beside it folds them away. Filter by state (**Active**, **Done** or **Archived**), project and host. **Done** and **Archived** show 25 threads a page, newest first and grouped by day, with **Newer** and **Older**; older finished threads are read from each host only when you go there. **New thread** starts a thread in the project you pick. With a project picked in the filter, **Open project** opens it, with its files, Git and its own threads in the sidebar. Threads started while their host was away are listed at the top with **Starts when … is back**.
- **Routines**: routines and reminders ([Background work](background-work.md#routines)).
- **Issues** ([below](#issues)), once a tracker is connected.
- **Pull requests** ([Git hosting](git-hosting.md#the-pull-requests-page)), with those waiting on you in red and the other open ones as a plain number, on the desktop and the phone.
- **Artifacts** ([Artifacts](artifacts.md)).

On the phone the tabs scroll sideways under **Work**.

### Issues

**Issues** lists issues from every connected tracker on every connected host in one list, newest change first, read without a model call:

- **GitHub:** open issues of each project's repositories, and open issues anywhere that involve your account (assigned to you, mentioning you, opened or commented on by you), through the same `gh` sign-in or saved token as pull requests.
- **GitLab:** open issues of each project's repositories, and open issues assigned to you on the same server.
- **Jira** and **Linear**, built into Ramu: open issues assigned to you (on Linear also those in your teams; on Jira also those you reported or watch), once you sign in ([Jira and Linear](connectors.md#jira-and-linear)). Each issue's project is matched to a Ramu project with the same name or alias, or the Linear team's or Jira project's key.
- **Plugins** whose data source lists issues ([Plugins](plugins.md#ramus-fields)).

The tab appears once a host has one of these. When neither Jira nor Linear is signed in, **Connect Jira or Linear** below the list opens their sign-in; on the phone it says to sign in on the computer running Ramu, where keys are kept. **Closed** and **All** also read Jira's and Linear's issues finished in the last month. Filter by **State** (open, closed or all), tracker and project. Each row shows the issue's key and status, **Yours** when it is assigned to you, its project, and the threads and pull requests linked to it: threads started from it or naming it, their pull requests, and pull requests that name it in their title or branch. A tracker that could not be read says why above the list, and the others still show. Hosts keep the list for a minute; **Refresh** (pull down on the phone) reads the trackers again.

**New thread** on an issue opens a new thread in the issue's project (a repository's own project, or for a plugin the project with the tracker project's name), or in the project you pick on that issue's host. The box holds the issue's title, and its text goes to the agent as context. Once started, the thread is linked to the issue: work handed to threads about the same issue continues it, a GitHub or GitLab issue is closed by the thread's pull request, and any other issue is named in the pull request's description with its key and address. A Jira or Linear issue also gets a link to the pull request, after the connector's **Ask** or **Allow** ([Jira and Linear](connectors.md#jira-and-linear)).

## Needs you

**Needs you** (⌘⇧I) shows what needs you across every connected host. Its tabs are **Needs you** and **Learned**, on the desktop and the phone; running and finished threads are in **Work → Threads**. Its badge counts the threads **Needs you** lists, each once, and hosts low on memory. **Work** has a badge too, on the rail and on the phone's tab: the pull requests whose next step is yours (a review asked of you, or one of yours that is ready to merge, has failing checks or requested changes, or is blocked) that no thread on **Needs you** already holds, so nothing is counted on both. Both badges are red, since both wait on you, and show 99+ past 99. Totals that wait on nobody get no badge.

The day's [morning brief](#morning-brief) comes first. **Reminders** from your routines follow, each with **Done** (the routine moves on to its next time), **Snooze** (in 1 hour, tomorrow at 9:00 or next week) and **Open**. A reminder also shows as a notification with **Done** and **Snooze 1 hour**.

**Held from cleanup** lists threads that cleanup would have archived or deleted but left alone because their worktree has changes that aren't committed, or commits that aren't pushed. Each is listed once, with **Keep** (cleanup never touches it again), **Push** (for unpushed commits) and **Discard** (deletes the thread, its worktree and the changes in it, after asking).

### Needs you

**Needs you** lists what needs you, most urgent first, without a model call:

1. Approvals, connector sign-ins and questions
2. Failed threads you haven't opened, and pull requests waiting on you: replies ready to send, ready to merge, in conflict, or with nobody asked to review
3. Goals that failed their check, are blocked, reached their turn limit or are paused
4. A host low on memory

The usual next step is one tap: **Allow once** for an approval, an option for a single-choice question, **Retry** or **Mark done** for a failure, **Review and send** for drafted replies, **Request review** for a pull request nobody was asked to review, **Stop idle** for a host low on memory. Other questions open in place with **Answer**. Each thread takes one row, its most urgent reason, with **+N more** for the rest, and a thread of a [topic](working-with-agents.md#topics) names it. Opening a row goes where its next step is: an approval or question opens the thread that asked, scrolled to the request; a pull request opens its review; a failure opens its thread, which ends on the error. Five rows show, then **See all**. Viewer devices see rows without buttons. When what lets a thread continue is up to you, such as resuming a goal at its turn limit, its hover card says so.

A paired phone gets a push when a thread finishes, stops with an error or needs you, except about a thread you are looking at: open on the phone with Ramu in front, or on screen in a focused desktop window. Notifications follow you to the device you are using. While you are using the desktop app (its window in front, and a key or the pointer touched in the last two minutes), the phone gets no push from that host at all: the app's own notifications show what happened. While the phone app is open and in front, it shows its own in-app banners instead of pushes, and the desktop raises no system notification. Opening a thread on the phone also clears its pushes from the notification list.

Notifications about a thread clear once they're dealt with on any device. One that says a thread finished, failed or needs you goes when its notice is read or cleared, or when the thread starts working again. A question the agent can keep working without has its own, which stays until that question is answered, dismissed or no longer needed. Deleting a thread clears its pushes. If Ramu was closed on the phone, its pushes clear the next time it's open and reaches the host. The desktop clears only the notifications it has shown since it opened. A push from an artifact, or about a routine run that couldn't start, stays until you clear it.

On an iPhone, one **Live Activity** follows the work on the host you follow. In the Dynamic Island it shows Ramu's mark in white, and beside it how long the work has run, in purple, a hand and the number waiting for you in amber, or the state's symbol: red when one failed, green when all of it is done. Expanded and on the Lock Screen it says how many threads run, need you, failed or finished (never a zero) and lists up to three of them, the most urgent first, each with what it is doing: **Working**, **Needs approval**, **Question**, **Limit reached**, **Needs you**, **Failed** or **Done**. Tapping it opens the thread it lists first.

It starts when a thread starts working or needs you while Ramu is open, or when you next open Ramu during that work. Only the app starts it, never the host, so it always has what it needs to keep updating and to leave when the work is over; there is only ever one. It changes with every thread of that stretch of work and stays while any of them works or waits for you. When none has for a few seconds (a moment between turns, or while a message you steered in is taken up, does not count), it shows the finished threads as done, or as failed, and leaves the Lock Screen about four minutes later, or at once when you open a thread it reported finished. Opening Ramu ends one left over from work that is already over. While Ramu is closed it keeps up through Ramu Link when the host is signed in to your Ramu account; those updates carry counts only, so thread names show only when Ramu updated it itself. Without them it keeps the last state it knew, and after ten minutes without an update turns grey and says **Open Ramu to update**. Swiping it away hides it until the next work. **Settings → Notifications → Live Activities** in Ramu turns it off, and **Settings → Apps → Ramu → Live Activities** on the iPhone offers **More Frequent Updates**.

Deployed apps reach you as notifications, not **Needs you** rows. A live address that stops answering opens a **Down:** thread in the project and notifies you ([Live address and uptime](deploy.md#live-address-and-uptime)).

### How notices reach you

Each host decides where every notice goes, with no model call:

- **One event, one notice.** Every event has its own ID (a thread's turn that finished, failed or stopped for you, a question, a routine run, a pull request's commit), so a host that sees it again, after a restart included, sends nothing more. The ID is the same on every host that sees the event, so when two [linked hosts](remote-hosts.md) watch the same pull request, the first to see its checks fail tells you and the other stays quiet. A linked host that cannot be reached at that moment does not hold the notice back.
- **One place.** While you use Ramu on the desktop or phone, the app shows its own banner and nothing else goes out. Work you asked for in a [channel](channels.md) conversation gets its answer there, which is its notice, with no push. Otherwise the notice goes to **Reach me on**: your phone, or your direct messages on a linked channel (Telegram, Discord, Slack or WhatsApp) whose owner you linked, never both. A channel that cannot be reached right then leaves the notice to the phone.
- **Records are silent.** A chat line, a **Needs you** row or a notice in the list never sends a push of its own.
- **Merged.** The first notice goes at once; any more within the next two minutes arrive together as one, such as "3 threads finished". Tapping the push opens **Needs you**, and it clears once each notice in it is dealt with.
- **Dealt with once, cleared everywhere.** A notice sent to a channel is edited to say **Dealt with** once you act on it anywhere, where the app allows editing (Telegram, Discord, Slack, and WhatsApp within 15 minutes of sending); no further message is sent. A notice about failing checks or a live app that is down carries **Fix it** in the channel too.
- **Quiet hours** hold notices until they end, then send what they held as one. The desktop raises no system notification during them; the notices wait in the app.
- **A second try for what blocks work.** A thread stopped for your approval or answer and still waiting after an hour is sent once more to the other place: to your phone if it was a banner in the app or went to a channel, to a linked channel's direct messages if it went to the phone. It waits for quiet hours to end, then waits in **Needs you**.
- **Your pull requests.** From the pull request lists the host already reads, it tells you once when checks fail on a new commit of your pull request, or when a review is asked of you. The notice opens the pull request and leaves on its own once the checks pass or the review is no longer asked. A repository the host reads for the first time tells you nothing about what was already so.
- **Plans near their limit.** From the [Usage](providers.md#usage) readings the host already keeps, it tells you once per usage window when a provider plan passes 80%, with the next step: the provider threads move on to when it runs out, or adding a fallback in **Usage**. The notice opens **Usage** and leaves once the window resets.
- **Fix it** on a notice about failing checks or a live app that is down, in the desktop's notification list or a channel, starts the fix as the morning brief's does. Watching and building these notices and the brief take no model call; only the thread **Fix it** starts or asks does.
- **Don't tell me about this** on a notice in the desktop's notification list mutes its kind.

**Settings → Notifications**, on the desktop and the phone, holds **Morning brief**, **Reach me on** (a linked channel is offered on the desktop once its owner is linked), **Quiet hours** (off by default; times on the host's clock), **Second try for approvals and questions** (on by default) and **Muted notifications**, with a switch for each kind. Each host keeps its own. The phone's own **Background alerts** switches still choose which pushes it shows.

### Running and Resources

On the phone, **Resources** in **Work → Threads** shows, on owner devices, what working threads use:

- A memory bar per host: Ramu's threads, Ramu itself, other apps and what is available, with Ramu's share of the CPU and **Low memory**.
- Threads, heaviest first, each with a memory bar next to the heaviest thread's and a CPU bar where full is one busy core. A thread with servers shows how many.

Expand a thread to see its agent, terminals, commands, test devices and servers, each with **Stop**. A command still alive under finished work reads **Still running**. Figures are approximate and are read only while the tab is open. Ramu never stops work by itself.

On the phone, the host's own work (such as learning or memory cleanup) is listed under **On the host** in **Needs you**, with **Stop** for work that can be stopped safely.

### Learned and Done for you

- **Learned** lists [learning reviews](memory-and-learning.md) waiting for you to apply or dismiss them.
- **Done for you**, under **Needs you**, lists what [shipping](git-hosting.md#shipping-a-change) did without asking in the last week, such as "Fixed failing checks on #42" or "Replied to reviewers on #42". A row opens its thread. **Undo** on a fix pushes a commit that reverts it and tells the thread not to push it again. It works while nothing came after the fix on the branch and the checkout has no uncommitted changes; otherwise undo it from the thread. **Undo** on replies deletes the replies Ramu posted; the fixes stay pushed.

Nothing needs clearing. Rows leave as you answer or finish them.
