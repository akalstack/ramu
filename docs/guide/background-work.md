# Background work

The desktop app connects to a local service that owns threads, terminals and routines. Closing the window leaves them running, and reopening reconnects. The host must stay awake. **Settings → Keep working while away** controls the service and starting at login. Updates are under **Settings → About**.

Setup's **While you're away** step turns on **Start at login** and **Keep working while I'm away**, which keeps the host awake while it is plugged in, and on battery while agents work and for a minute after, unless you turn its switch off there; otherwise both stay off until you choose them, and choosing **This network** or **Anywhere** in **Hosts and phones** turns both on. **Keep running when Ramu closes** is on by default, so closing the window never cuts off an agent mid-task. Turned off, the service runs only while the app is open: quitting Ramu stops it, so running threads stop, routines wait and paired devices can't connect until you open Ramu again. **Start at login** needs it on, and turning it off turns starting at login off too.

**Settings → Keep working while away → Restart service** restarts it, as does **Restart background service** in the command palette (Cmd/Ctrl+Shift+P, or `>` in Cmd/Ctrl+P), which also offers **Reload window** and **Reload window and background service**. Restarting asks first only when agents, terminals or commands are running, since it stops them; unfinished threads resume when restart recovery is on. With another host selected, **Settings → Keep working while away → Restart service** restarts that host's service when its system starts it again (it starts at login, or runs as `ramu up`), and waits until it answers; a host started some other way is restarted on that computer. While it restarts, this host reads **Restarting…** rather than offline, and the window reconnects and refreshes as soon as the new service answers. Messages and new threads you write meanwhile wait on this device and go out in order once it is back ([how](remote-hosts.md#from-the-desktop-app)). Settings has no Stop, since a stopped service leaves nothing for the app to reconnect to: to run it only while Ramu is open, turn off **Keep running when Ramu closes**, or stop it with `ramu stop` in a terminal.

The signed macOS app, the Windows app installed with `Ramu-Setup.exe` and an AppImage in a folder you can write to download and install Ramu updates themselves. A `.deb`, `.rpm` or Flatpak install gets them from `apt`, `dnf`, the AUR or `flatpak update` with your other updates, and **Settings → About** shows when one is out; other builds link to the release to install by hand.

With **Auto-update Ramu** on (**Settings → About**), a downloaded update installs and restarts Ramu on its own once no thread is working or waiting for you, no terminal or command is running, nothing in the window would be lost (an unsaved file, an open terminal tab, an attachment still uploading), and nobody has used the computer for five minutes. An update downloaded while Ramu was closed installs as Ramu opens, before its window appears; running threads keep going. **Restart to update** in the status bar installs it right away. When nothing is running, the background service updates with it; otherwise running threads keep going and the service updates on its own once no thread is working or waiting for you and no terminal or command is running.

## Messages while an agent works

Enter uses your Steer or Queue choice, and Cmd/Ctrl+Enter uses the other. **Steer** adds your message to the running turn. **Queue** waits for the turn to end. A steered message waits for running tools to finish. To redirect the agent sooner, choose **Stop turn and send now** from a queued message's menu, or tap its send button on the phone. The turn stops, that message starts the next one, and the rest of the queue follows. **Edit** on a queued or steered message opens it in the message box, and whatever you were typing comes back after. The host holds the message in its place meanwhile. **Save** replaces it, and Escape or the chip's **×** cancels. Agents can ask questions and keep working on independent parts while they wait for your answer. While a steer waits on a tool call, **Stop turn and send now** beside it stops the turn and sends it at once. Editing a queued message or a waiting steer also opens its files, to remove or add to.

What finishes in the background never interrupts the agent. A sub-agent's report or note, another thread's report, passing checks after a push and a test device that restarted or was given back wait in the queue as **Goes with the next message**. They go in the same request as the next message you send or steer, or together in one request once the agent is free, and each still has its own row in the thread. A slash command goes alone. Some messages stay separate: failed checks, review comments and **Ship** steps ask for work, so each gets its own turn, and a sub-agent's question, the advisor's answer and your own answers still reach the agent while it works. Claude Code delivers results from its own background commands itself.

A steered message stays part of the turn it joined, and it is sent into the running turn as soon as the agent's current tools finish, even when the queue was paused by an earlier **Stop**: the turn keeps one timer and folds under one **Worked for** with its whole time, and the work after each steer folds under **Continued for** below that message. A turn folds only once it has finished. A stopped turn says **Stopped after**.

**Worked for** appears only once the thread has stopped working. While sub-agents the turn started are still running, or the agent has picked the work up again and shown nothing new yet, the row keeps counting as **Working for**, and the finished time runs to the last of those sub-agents. A background command keeps the row counting the same way only when the agent says it is waiting on it (`background_wait`, for a Claude Code thread's own background commands, such as a test run or a build): the thread then shows as working until the command ends, the agent clears the wait or you stop the turn. A turn whose last reply says it will carry on when they finish ("I'll pick up when the tests finish") counts as that wait for the background commands it started in that turn. Such a thread reads as **Checks running · 2** in every thread list, on the desktop and the phone, with the commands' names on hover or on the phone's detail line. It isn't reported as finished to Ramu's chat or the thread that started it, and it continues by itself when they end. The same goes for commands an agent of any provider launched through Ramu (`background_terminal_launch`): they show **Agent is waiting**, and when the last of them ends the thread gets a message from Ramu with how each ended, which starts its next turn. Stopping the turn lets them go without waking it. A dev server or watcher left running from an earlier turn does not hold the turn. Work the agent picks up by itself after a result keeps the turn's timer and folds under **Continued for** rather than a second **Worked for**: a goal continuing, the commands it waited on ending, or anything else within 10 minutes of the turn's last work (its sub-agents and commands included). Work picked up later than that, or a goal resumed after it was paused, starts a new timer.

Sub-agents started together read as one row, such as **3 agents** with how many are done and running, that opens to each agent; it starts open while any of them is working. The same error or notice back to back shows once with its count, such as **×3**.

Threads in the same checkout work at the same time. A message waits only for the few seconds an undo or restore rewrites that checkout's files. See [Threads sharing a checkout](working-with-agents.md#threads-sharing-a-checkout) for how each thread keeps its own changes apart.

On the phone, **Settings → Threads** sets the choice for **All devices** (the host's own setting), **All mobile devices** (every phone paired with that host) or **This phone**. The narrowest one set wins, and the page shows where the current value comes from.

## Background commands

Agents can start a development server, watcher or long test run that keeps going after their reply. It runs on the thread's host, in its checkout. Outside Full access you approve each exact command first, and Full access still asks before a production deploy.

**Background commands** (above the composer on the desktop, a pill on the phone) lists the ones still running, oldest first. **Agent is waiting** means the agent continues when the command ends, and **Keeps running** means it goes on after the agent's reply. Claude's own background commands are in the same list, including any still running after the **Move slow commands to background** time.

Open a command for its state, its input, what it prints as it prints it, and **Stop** (on the phone, in **Output** and **Input** tabs). If a command started with Ramu's tools doesn't stop, **Force stop** appears, and on the desktop **Open in terminal** shows its output with its colors. A command leaves the list when it ends, but an open one stays open with how it ended, and the thread says so too. For a Claude command, opening that note shows its output (on the phone, with **Show output**) for as long as Claude keeps it on the host. Ramu shows only the latest output of a long one, and says when earlier output is left out or the host needs an update to show it.

**Servers**, above the composer on the desktop, lists what the thread's agents, terminals and commands are listening on, such as `localhost:5173 · npm run dev · node`. Click one that serves pages to open it in the browser pane. ⌘-click (Ctrl-click) opens it in your own browser when the host is this device. **Stop** ends that server only. A server started with `nohup` or `&` still shows under the thread that started it, and one that outlived its terminal or agent says so. On the phone, a **Servers** pill above the composer opens the same list: tap a server that serves pages to open it in the thread's browser on the host, or **Stop** it. Resources lists every thread's servers too. Ports used by an agent's own program are left out.

Instead of sleeping and checking again, an agent waits on a command until it exits, prints text it names (such as "ready" or "error"), stops printing for a while, or a time limit passes. The thread shows the result, such as **Saw "ready"** or **Background command failed** with the exit code. Stopping the turn or the command ends the wait, and the agent doesn't restart a command you stopped.

## Sharing the host

Agents share the host's memory and processor, so work nobody started just now takes turns. Routine runs, threads Ramu's chat starts, the parts of a request across projects that start by themselves, threads a watcher starts (such as a live app that is down) and goal continuations wait while the host is low on memory, its processor has stayed above 90% for two checks in a row, or as many agents run as **Settings → Keep working while away → Agents running at once** allows, on the desktop or the phone. **Automatic** allows one agent for every 4 GB of memory, from 2 to 12; test devices count as running work too. Waiting threads show **Waiting for room** on their row, their card in Ramu's chat and in the threads list, on the desktop and the phone, and start by themselves in the order they asked, also after a restart. **Start now** starts one at once.

Threads you start, and messages you send, always start. While the host is low on memory or busy, a one-line notice above the message box says so with **Stop 3 idle agents** (the number it found), which stops agents that finished their turn and wait for nothing. Agents paused or waiting for room are never counted as idle.

## Restart recovery

**Continue threads after restart** (on by default) resumes unfinished threads after the service restarts. Finished, failed and stopped threads stay stopped, and queued messages are kept.

## Routines

A routine is anything standing: a job that repeats, one that starts on an event, or a reminder. Routines are in the **Routines** section on the desktop (⌘6; **+** or ⌘N makes one) and **Work → Routines** on the phone. Each row says when it runs next and how its last run went, with a red dot when that run failed; choosing one shows it and its runs in the center. Ask for one in any thread ("every weekday at 9, check the open pull requests") and the agent sets it up (`routine_create`), saying the timing back in words with the next times.

Routines run once, daily, weekly, monthly or every few minutes (at least five). **Run now** runs one immediately, and **Pause** stops future runs. Missed runs either run once or are skipped. Each run records how it ended: completed, failed, needs input, cancelled, interrupted or missed. Three failed runs in a row pause the routine, so a broken task stops spending tokens, and so does nobody opening its results for 14 days.

A run continues the routine's last thread when it is about the same subject (the same pull request, issue or webhook subject), picks up that thread's unfinished work from the last day, or follows while its prompt cache is still warm. Otherwise it starts a new thread. **Schedule a message…** in a thread's menu, on the desktop or the phone, opens a routine that sends its prompt into that thread on each run, with the thread's own agent and settings. A run waits behind a turn already at work. An agent asked to check back later can set one on its own thread. **Start a new thread each run** in the editor turns a routine back into one that uses its own threads.

The host also follows deployed apps without a routine. After a push or merge from a thread, it wakes that thread once when the checks on the commit (platform deploys included) finish ([After a push](deploy.md#after-a-push)). It checks each watched live address every five minutes and opens an incident thread when it stops answering ([Live address and uptime](deploy.md#live-address-and-uptime)).

With several hosts connected, **Runs on** saves a routine on another host, and Routines lists each host's routines. A routine always runs on its own host.

A routine's runs list its whole history, newest first: **Show earlier runs** reads the next ones from its host, on the desktop and the phone.

### Reminders, timing and limits

- **Reminders:** a routine can hold a message for you instead of, or beside, a prompt. The message is sent as written at each time, with no model call, even when the prompt's run fails. It arrives once, where you are ([How notices reach you](needs-you.md#how-notices-reach-you)), and waits under **Reminders** in **Needs you** with **Done** and **Snooze**.
- **Any timing you say:** the agent turns the words into a rule once, and the host works out every later time itself: every N minutes (five at least), hours, days, weeks, months or years, at one or several times a day, different times on different days, the second Tuesday, the last working day of the month, a number of times or an end date, a heads-up before each time, or "every 30 minutes until I do it" (24 hours at most). Working days skip weekends and the public holidays of **Holiday country** (**Settings → Routines**). Repeating more often than hourly asks you first.
- **Limits:** a routine can have a monthly limit, in dollars on a login that pays per token or as a share of the plan's weekly usage on a subscription. A run at the limit doesn't start, and the routine pauses. Your own threads never count against it.
- **Scope:** a routine can be read-only, keep to one identity, and also start for each new issue or pull request beside its clock.

All of this is in the editor too, on the desktop and the phone, so no chat is needed:

- **Message for you** makes the routine a reminder; a routine needs a prompt, a message or both. With a message, **Heads-up** adds early notices (10 or 30 minutes, an hour or a day before) and **Every 30 minutes until I mark it done** repeats it until **Done**, for 24 hours at most; turning that off restores the timing it had. A timing set in a chat shows in words as **Custom timing** and keeps its rule.
- **Read only**, **New thread every run** (instead of continuing the last run's thread) and **Identity** (with two or more identities) set its scope.
- **Monthly limit** is in US$ on a login that pays per token and in percent of the plan's weekly limit on a subscription. Beside it, the estimate says about how many runs a month the timing makes and, once the routine has run, what a month of runs comes to from its last 30 days. A message alone says it makes no model call.
- **Reminders** above the list shows only routines with a message.
- Changing the times of a repeating reminder asks **Just the next one** (only the next time moves, and the edit's other changes are kept) or **All from now**.

### Standby host

A routine can keep running while its host is offline, on another of its [linked hosts](remote-hosts.md#from-the-desktop-app). The card names the host it runs on and its standby, such as **On Server, standby Mac mini**.

- **Standby host** in the editor picks it. **Automatic** uses a linked host that keeps working while you are away (it runs as a service, or keeps itself awake); **None** has no standby. A routine started by webhooks stays on its host, since senders use that host's address.
- **The standby keeps a copy:** the routine, when it is due and when it last ran, sent whenever it changes and every five minutes. It holds no secrets and doesn't run the copy. **Standing by** on the standby's Routines page lists the copies it keeps.
- **Taking over needs two witnesses.** The standby takes a routine over only after it has not reached the routine's host for ten minutes and another linked host it asks cannot reach that host either. With no other linked host to ask, or when nobody answers because the standby lost its own network, it waits. A routine whose project the standby doesn't have, by name, stays a copy and says why.
- **One host runs it.** Each takeover and move raises the routine's term, and every run records the term it ran under. A host that comes back and learns a later term stops running that routine and becomes its standby. The card on the new host says "‹routine› moved to ‹host› while ‹host› was offline", with **Move back** and **Dismiss**.
- **No run twice, none lost.** The new host skips an occurrence the old host already started, and runs one it missed once.
- **Move to** on the card's ⇄ menu moves the routine with its state to a linked host: it is made there, in the project of the same name, and then removed here. A moved or taken-over routine runs with that host's own sign-ins and at most the access it allows this host's threads.

### Steps

A routine can do more than one thing per run. **Add step**, under the prompt in the editor on the desktop and the phone, adds up to ten steps, which run in order in the same thread after the prompt (step 1), each once the one before has finished:

- **Message** sends another message into the thread, as yours.
- **Check** runs a command, such as `pnpm test`, in the thread's folder, the way a goal's `verify:` command runs (ten-minute limit, the end of its output kept). If it fails, the agent gets the output to fix, then the check runs again. After two fixes that still fail, the run fails with the check's output as its error.
- **Approval** asks your question in the thread, with **Approve** and **Decline**, and the run waits as needs input, listed in **Needs you** and sent to your phone. Approving goes on to the next step, and declining ends the run as cancelled. Your answer goes to the run, not to the agent.

For example, "Triage new issues", then **Message** "Fix the easy ones", **Check** `pnpm test`, **Approval** "Open a pull request with the fixes?" and **Message** "Open the pull request". A failed step ends the run. A run keeps the steps it started with, so an edit applies from the next run. A restart doesn't lose its place: a check runs again, an approval keeps waiting, and a step whose turn had finished goes on to the next. The runs list shows the step a run is on, or stopped at, such as **Step 3 of 5: Check**. An agent can set steps too. A check command an agent adds asks you first, unless the thread has Full access.

Remove a step with its **×**. To reorder, remove a step and add it again.

### When a request arrives

A routine can start from a webhook instead of a clock. Choose **When a request arrives** as its frequency, then what starts it.

- **Presets:** GitHub (CI failed on a pull request, review comment on a pull request, issue labeled `ramu`), GitLab (pipeline failed), Sentry (new error), or any request. A preset fills in the filters, what the agent reads, how the sender signs requests, and a first prompt.
- **Address and secret:** the card's **Address and requests** shows where to send requests and the secret to paste into the sender. There is one address per address the host has: its [tunnel address](remote-hosts.md#your-own-tunnel) first, then each network address it listens on. **New address** replaces both. For a GitHub preset in a project with a GitHub repository, **Create on…** makes the repository webhook with the right address, secret and events, using the account Ramu already has for that repository. GitHub needs an HTTPS address it can reach from the internet, such as a tunnel address. The webhook is updated on **New address** and removed with the routine. Sentry gives you its own secret, so paste it on the card.
- **What runs:** a request must carry a valid signature and match every filter (a field such as `body.action` is, is not, starts with, is one of, or is present). The run's thread is titled after the request. Its prompt is the routine's prompt followed by the fields you chose, fenced as untrusted data the agent is told not to follow. A delivery the sender retries is ignored, and requests about the same subject (the same commit, pull request or issue) within two minutes join one waiting run. At most five runs wait behind a running one, and an address takes 30 requests a minute.
- **Requests:** each one is listed with its outcome: started, joined a run, filtered out (and which filter), repeat, bad signature or not run. **Replay** starts a run from one anyway, and **Send test** starts a run from a sample request shaped the way the preset expects.

On the phone, webhook routines can be renamed, edited, paused and run, and a webhook routine's page lists its requests with **Replay** and **Send test**. The trigger, address and secret are set up on a computer.

### When a new issue or pull request is opened

In a project with a repository on GitHub, a routine can start from new issues or pull requests without a webhook or an address GitHub can reach. Choose **When a new issue is opened** or **When a new pull request is opened** as its frequency on the desktop, or under **Or start from GitHub** on the phone. For a project without a GitHub repository the choices say they need one.

- **How it finds them:** the host looks at the project's GitHub repositories every minute or two, with the account Ramu already uses for each repository. Routines watching the same repository share one look.
- **What runs:** each item opened after the routine is saved starts one run. Items opened before it was saved, or while it was paused, never do. The host remembers how far it has read, so an item never starts a second run, also after a restart. A repository added to the project later starts from the moment it is first read.
- **Filters:** **Only with one of these labels** takes items carrying any of the labels when the host first sees them; a label added later does not count. **Skip issues I opened** (or pull requests) leaves out items opened by the account Ramu reads the repository with. **Skip draft pull requests** is on by default.
- **The run:** its thread is titled after the item, and its prompt is the routine's prompt followed by the item's repository, number, title, link, author, labels and the start of its description, fenced as untrusted data the agent is told not to follow. At most five runs wait behind a running one.

An agent can set one up with `routine_create`, using the rule `{ kind: 'forge', event: 'issue-opened' }` or `'pull-request-opened'`, with optional `labels`, `skipOwn` and `skipDrafts`.

### Triggers from connectors

**Start from a trigger** in the editor, on the desktop and the phone, sets up a routine from a ready-made trigger, filling its name and first prompt where you haven't written your own. A trigger whose connector isn't connected on the routine's host shows what it needs with **Set up**, which opens **Customize → Connectors**.

- **Issue assigned to me** (any tracker in **Issues**: Jira, Linear, GitHub, GitLab, or a plugin whose issue source lists your own issues) and **Review requested from me** (GitHub or GitLab signed in on the host): the host looks every minute or two with the saved sign-in and no model call, and starts one run for each issue or pull request that appears after the routine was saved or resumed. A tracker connected later is looked at once first, so the issues already assigned to you there don't all start runs. With more than one tracker connected, **Tracker** keeps an issue trigger to one of them. The run's prompt is the routine's prompt followed by the item's details, fenced as untrusted data. On GitLab, a review request is an open merge request that lists you as a reviewer, on every GitLab server the host signs in to with a token saved in **Settings → Git**, `glab` or `GITLAB_TOKEN`.
- **New mail matching…** (Gmail or Outlook, in the Google or Microsoft connector with mail on): the host reads the newest inbox mail of each signed-in mailbox every minute or two, with no model call, and starts one run for each new message whose sender or subject contains the text you typed. Leave it empty to take any mail. Mail already there at the first look, mail more than two days old, and mail in a mailbox connected later until the host has looked at it once don't start runs. The run gets the mailbox, sender, subject, date, preview and message id; the agent reads the whole message with the connector's mail tools.
- **Before a meeting** (Google Calendar or Outlook Calendar, in the same connectors with the calendar on): the host looks at your own calendar every minute or two and starts one run the chosen number of minutes before each meeting starts, with its title, time, attendees, meeting link and description. A meeting moved to another time starts one more run before its new time. All-day events don't start runs.
- **Nightly dependency check** runs at 02:00 to update outdated or vulnerable packages on a branch and open a pull request only when the checks pass.
- **New Sentry error** and **PagerDuty incident** start from the sender's webhook, set up as in [When a request arrives](#when-a-request-arrives). PagerDuty signs with its own secret, so paste it on the card.
- **Slack message reacted to with an emoji** (a Slack channel linked with you as its owner): when you give a message that reaction (`:robot_face:` unless you pick another), the routine starts once for that message, with its text, author and channel, and no model call until then. See [Channels](channels.md#reactions).

Mail and meeting routines start read-only, since what they read was written by other people.

An agent can set these up with `routine_create`, using the rule `{ kind: 'connector', event: 'issue-assigned' }` (add `tracker: 'jira'`, `'linear'`, `'github'`, `'gitlab'` or `'connector:<id>'` to keep it to one tracker), `'review-requested'`, `{ kind: 'connector', event: 'mail-received', match: 'bank' }` or `{ kind: 'connector', event: 'meeting-soon', minutesBefore: 15 }`.

## Reviews and undo

A changed-files summary opens the recorded diff. Checking **Viewed** on a file folds it and goes to the next one you haven't viewed. Add comments in **Changes** and send them with your next message. **Undo** (or **Edit → Preview restore** on a message) shows the reverse change before applying it. Conflicting files are skipped.
