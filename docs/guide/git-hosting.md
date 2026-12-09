# GitHub, GitLab, Bitbucket and Azure DevOps

## GitHub

Ramu uses the [GitHub CLI](https://cli.github.com) sign-ins you already have (`gh auth login`), or a token saved in **Settings → Git → Hosting accounts**, where **Create token on GitHub** opens GitHub's fine-grained token form named Ramu, expiring in 90 days, with the permissions Ramu uses already chosen (contents, pull requests, issues, checks, Actions, secrets, workflows and Pages). You pick the repositories. Saved tokens stay in the host's OS credential store and go only to their own server.

- **Start a thread from an issue:** choose **New thread** on an issue in [Issues](needs-you.md#issues), or pick one on the new-thread screen (on the phone, **Start from an issue** above the box, once a project with issues is chosen). Its text becomes the first message, and a pull request from that checkout closes it.
- **Commit on the default branch:** **Commit & Push** or **Commit & Sync** on the repository's default branch asks first, on the desktop and the phone (also the phone's one-tap **Commit & push**): **Create feature branch** names a branch from the changes and moves you onto it, or continue on the default branch. Settings → Git → **Commit from default branch** picks which comes first.
- **Open a pull request:** **Create pull request** in Source Control, on the desktop or the phone, drafts the title and description from the branch's commits.
- **Follow it:** Source Control shows the branch's pull request with its checks, draft state and review decision. **Fix failing checks** and **Address review comments** send the details to a thread, which commits fixes but never pushes.
- **Watch in a thread:** a thread can watch a pull request while Ramu runs in the background. New failing checks and new review comments return to it as one round, but only comments from people with write access, requested reviewers, the author and bots. Comments from anyone else show as **From outside the project** and never wake the agent. Every pull request a thread opens, from **Create pull request** or by its agent, is watched by that thread until it is merged or closed. Asked to monitor one it didn't open, the agent links it to the thread, which then watches it while its branch is checked out there.

### Keeping pull requests current

Ramu reads a branch's pull request straight from GitHub with your `gh` sign-in, and every view on a host shares one read for a few seconds, so an unchanged pull request costs no rate limit. It reads it again when the agent pushes or runs a `gh pr` command, after a push or a pull request action in Ramu, when you come back to the window or the app, and every 30 seconds while an open one is on screen. Merged and closed pull requests are not checked again on their own.

**Live pull request updates** (Settings → Git) makes the rest instant: GitHub tells the computer the moment a review, a check or a merge happens, desktops and phones show it at once, and a watching thread hears of a finished check without waiting for the next check. Each repository uses the best source it can have:

- **The Ramu GitHub App** ([Ramu by Akalstack](https://github.com/apps/ramu-by-akalstack) on GitHub), installed on the repository or its organization. Its events reach the computer through Ramu Link, so it needs no admin rights on the repository and no public address, only a signed-in Ramu account. Ramu Link passes on only which repository changed (with the pull request number and commit), never titles or comments, and only to computers whose GitHub account can read that repository.
- **A webhook** Ramu adds to the repository where the App is not installed. It needs admin rights there (GitHub lets only admins add webhooks) and a public address for the computer, from **Anywhere** under **Reachable from** in **Hosts and phones** (Ramu Link or another tunnel). Once the App covers a repository, Ramu removes its webhook again.

Settings lists each repository with where its updates come from, or what is missing, and offers installing the App for the rest. Turning the setting off removes Ramu's webhooks. Without either source, the regular checks above keep pull requests current.

### The Pull requests page

**Pull requests**, a place in the desktop's sidebar (⌘4) and **More → Pull requests** on the phone, lists the pull requests of every project's repositories in one place. On the desktop it covers the hosts **Work**'s host filter shows (as **Docs** does), and on the phone every paired host. A pull request whose repository several hosts have is listed once and opens where a thread already works on it, otherwise on the host on screen. With several hosts, each row names its host, and the **On …** picker moves the open pull request to another connected host with a checkout. The list and the pull requests you opened reopen on what this device last showed, after a restart too, and refresh from the host at once. A host that is offline says so above the list.

Its tabs are **Needs you** (reviews asked of you, and your own pull requests that are ready to merge, have replies drafted, or are blocked on conflicts, failing checks or requested changes), **Yours**, **To review**, **All open** and **Closed** (merged and closed). The **Pull requests** tab shows how many need you, on the desktop and the phone. Each row has its state icon (open, draft, merged, closed), project and repository, lines added and removed, labels (on GitHub), checks, stage, open review threads, author and the thread working on it. Search matches number, title, author, either branch, project, repository, labels and the reviewers asked, a repository picker narrows the list, and **Sort** orders it by **Recently updated** or **Closest to merging**. The up and down arrow keys move through the list.

Open pull requests on GitHub that involve you in repositories no project holds (yours, or a review asked of you) are listed too. They open in full on the desktop and the phone, read and acted on as the GitHub account that found them: review, comment, update the branch, merge, close and reopen work, while threads and agent reviews wait until the repository is in a project. **Clone … as a project** clones and adds it. Already cloned on that host? **Use existing clone in …** connects a clone Ramu finds beside your projects, in their folders or where new projects go, and **Choose its folder…** takes one kept elsewhere. Ramu checks that the clone pushes to that repository, then uses the project that already has it, adds it to the project whose folder holds it, or makes it a project, and the same pull request stays open, ready to work on. **Review with agent** does it in one step: it says which clone it will use or where it will clone the repository, adds it as a project once you agree, and starts the review at **Allow edits** whatever your default, since the code is new to the host. On the phone, **Open on GitHub** is in a row's long-press menu.

Repositories that need a sign-in are named at the top of the list, one line per host and service (such as "Bitbucket is not connected" with the repositories it affects). The line opens to the fix and an access check per repository, and can be hidden on this device. Hidden ones fold into one line that shows them again.

Choosing a pull request opens it in full beside the list on the desktop, in two tabs as on the services:

- **Overview** leads with where it stands (checks, reviews, conflicts and unresolved conversations) and the one thing to do next (such as **Merge…**, **Fix failing checks** or **Review with agent**). Then come its description, a timeline of commits, reviews, comments and state changes, and its review threads with filters and an order.
- **Files changed** shows each file's diff with line numbers and the review comments on its lines. Hover a line of the new version and choose **+** to comment on it. Comments wait as pending until **Finish review** submits them as a comment, an approval or a request for changes (only a comment on your own pull request).

The phone has the same two tabs, the Overview's summary, next step, filters and order included. Tap a line to comment on it, or long-press the first line and tap the last for a block of lines. Tap a pending comment to edit or remove it. Files changed draws each diff like a thread's changes, with syntax colours, expands or collapses every file and wraps long lines (remembered on the phone). A change past 25 files or 2,500 lines shows one file at a time, with **Jump to file** to pick one, and **Show all files** lists them all folded. Links in a description or comment open in the app where they can: this pull request's files, another listed pull request, or a file or folder of the repository's checkout. Descriptions and comments render as on the service, with their Markdown, the HTML GitHub allows, folded `<details>` and suggested changes. Your own comments can be edited and deleted where the service allows it. Every comment on the pull request itself has **Reply** on the phone. GitLab, Bitbucket and Azure DevOps keep those comments as threads, so the reply lands under the comment; GitHub has no replies there, so the reply posts a new comment that quotes the comment's first line and mentions its author (never a bot). Under its title the pull request names its hosting service and, with more than one host paired, the host it is read from and worked on.

GitLab, Bitbucket and Azure DevOps list changed files with their diffs and line counts too. Azure DevOps returns no diff text, so Ramu reads each file at the merge base and the latest push and diffs them on the host, leaving a binary file or one over 1 MB without a patch. Every service has the timeline, from its own history: GitLab's notes, Bitbucket's activity and Azure DevOps's threads (votes, reviewers, pushes and status). Force-pushes show on GitHub only, and marking a draft ready on GitHub and GitLab only.

On the desktop, clicking a pull request link anywhere in Ramu (a thread's reply, a card, a description) opens it on this page when the host lists that pull request, open or closed. A pull request Ramu doesn't list opens as any other link does. **Settings → Browser → Pull request links** switches this device to **On the service**, which always opens GitHub, GitLab, Bitbucket or Azure DevOps. Either way, right-clicking the link offers the other one: **Open pull request in Ramu** or **Open in system browser**.

A thread's Source Control shows the checked-out branch's pull request, and **All pull requests in …** opens this page narrowed to that repository.

A thread is linked to the pull requests it works on: the one it created, watches or opened from Ramu, and the one on its branch. To manage them, right-click the thread and choose **Pull requests…** (on the phone, **Pull requests…** in the thread's actions). It lists every linked pull request with its stage; enter a link or number from any of the thread's repositories to link another, whatever branch is checked out, or remove one. A removed pull request stays off even while its branch is checked out, and the thread stops watching it; linking it again brings it back. Agents do the same with `pull_request_link` (which also lists the links) and `pull_request_unlink`. A platform connected to the repository, such as Vercel or Netlify ([Deploying an app](deploy.md)), reports its preview deployment as one of the pull request's checks.

Each pull request has one stage, shown in the same words on rows, in the thread list, in **Needs you** and on the phone: **Replies ready**, **Agent working**, **Has conflicts**, **Checks failing**, **Changes requested**, **Draft**, **Checks running**, **Waiting on review**, **Ready to merge**, **Merged** or **Closed**. Thread rows show the pull request icon with a dot when it needs attention. **Needs you** lists the pull requests whose next step is yours: replies to send, ready to merge, conflicts, or waiting on review with nobody asked, where **Request review** opens its reviewers. A pull request that waits on people says on whom and for what in place of **Waiting on review** or **Changes requested**, in a thread's pull request line, tooltip and hover card and on its card in Source Control, and beside the stage on the Pull requests page and in a pull request's header, on the desktop and the phone: "needs 1 more approval from @payments-team", "needs a code owner's approval", "changes requested by @bo" or "2 conversations to resolve". When a reviewer who had approved no longer counts as approving, as after a push on a repository that asks for a fresh approval, a thread's pull request adds "@ana's approval no longer stands" until they answer again. Ramu reads this from the service's own rules and keeps none of its own: GitHub's rulesets for the branch (a repository on classic branch protection, or an account that cannot read its rules, names who was asked instead of a count), GitLab's approval rules and merge status, Azure DevOps's required reviewers, and on Bitbucket the reviewers who have not approved.

Opening a pull request shows it in full, with these actions:

- **Open thread** goes to the thread already working on it. **Open in thread** makes a worktree on its branch and starts a thread that catches up on it: what it does, what is left, and the next step.
- **Review with agent** (someone else's pull request) checks it out in a worktree and asks an agent to review it without changing files. Its drafted review (verdict, summary and line comments) waits for you to edit and **Post review**. The review is about the change only: what the agent could not check in its own checkout it tells you in the thread. The thread keeps a **Drafted a review of #N** card that opens the pull request, on the desktop and the phone. Until you post it the draft stays, with your edits: asking the agent for changes, or running **Review with agent** again, updates its comments, adds new ones and removes those that no longer apply, rather than starting over. Pull requests from forks can be reviewed on GitHub and GitLab, but not pushed to. On GitHub, once you have reviewed the latest commit, the pull request reads **You reviewed** until someone pushes again. A review sent as a comment is not an approval, so it can still need one.
- **Ready for review**, **Close** and **Reopen**. Bitbucket cannot reopen a declined pull request.
- **Update branch** (when it is behind) merges its base in. GitHub and GitLab do it themselves. For Bitbucket and Azure DevOps, and for any pull request with conflicts (**Resolve conflicts**), Ramu merges the base into the branch in the thread working on it: a clean merge is pushed, and conflicts stay there for [Conflicts](#conflicts).
- **Merge…** shows when the service says the pull request can merge, and offers the methods the repository allows, the last one you used first. While a rule still holds it (a missing approval, a conversation to resolve, a branch behind its base), the button reads **Merge when ready…** on services that merge on their own and is absent on the others; a draft or a pull request with conflicts offers neither. The dialog says what still blocks the merge. On a GitHub branch with a merge queue the button in the dialog reads **Add to merge queue**: the queue picks the method and merges the pull request in its turn, and **Merge when approved** goes through it too. It can delete the branch and mark the thread done. **Merge automatically once required checks pass** sets it to merge itself later (GitHub, GitLab and Azure DevOps).
- **Comments** lists the comments on the pull request itself and has a box to add one. Your own comments can be edited and deleted, and any comment can get a reaction the service offers.
- **Reply** under each review thread, in the Overview's threads and under its line in Files changed, on the desktop and the phone; a reply posts at once, outside any pending review, and **Reply and resolve** closes the thread with it. **Resolve** and **Reopen** sit beside **Reply** on each thread you can resolve.
- **Reviewers**, **Assignees**, **Labels** and **Milestone** sit under the summary, each with its choices as removable chips. Changing one opens a list read from the service (people who can review, with the service's suggestions first, labels in their colours, open milestones) that narrows with every word you type. Typing two letters of a reviewer or assignee also searches everyone who can be asked, as the service's own page does: GitHub's assignable people, GitLab's project members, every member of the Bitbucket workspace, and the Azure DevOps organization's directory. A check marks each choice, and a login or label the list does not hold can still be typed and added. A change shows at once and is put back, with the reason, if the service refuses it. On the phone each field opens a searchable sheet. **Create pull request** offers the same fields, set once the pull request is open; anything the service refuses is named and the pull request stays open.
- **More actions** (desktop) and the menu (phone): **Reviewers…**, **Labels…**, **Assignees…** and **Milestone…** open those lists, **Re-run failed checks** when checks fail, and **Back to draft**. Only what the service has is shown; see [What each service can do](#what-each-service-can-do).

### Review replies

Reply rounds work from both sides of a pull request. Ramu tells them apart by the account the repository uses: a pull request that account opened is yours, any other is someone else's that you review.

- **On your own pull request,** when a thread addresses review comments, the agent records an outcome for each thread: **Fixed** (with the commit), **No change** (why the code stays), **Question** (one specific question for the reviewer) or **Skip**. The pull request's **Review replies** card shows each comment beside its draft, and the thread keeps a **Drafted replies on #N** card that opens it. Edit any reply or outcome, then **Push and reply**: it pushes first, posts the replies (a Fixed reply names its commit), and asks the reviewers to review again. **Resolve fixed threads** is off by default. If the push fails, nothing is posted. The reviewer's answer comes back to the same thread as the next round.
- **On someone else's pull request,** after your review goes out (from **Post review** or an agent's card), the thread that wrote it follows the pull request while its branch is checked out there. When the author answers a thread you or Ramu started, or pushes new commits while those threads are still open, the round comes back to that thread: **Replies to your review on …** or **New commits after your review of …**. The agent pulls the branch, checks each thread against the new code and records **Resolved** (it is addressed; the thread is resolved, with a thanks or no words), **Follow up** (what is still missing; a thread the author resolved is reopened), **Question** or **Skip**, and updates its drafted verdict, such as approving once everything is addressed. The **Answers to the author** card has no push and no request for review; **Resolve settled threads** is on. Nothing is committed or pushed to someone else's branch, and a shipping thread never sends these replies by itself.

Several replies go out as one review on GitHub, so people are told once; the other services post them one by one. A reply that fails stays in the card with its error, and a reply that already reached the thread is never posted twice. Comments show **You** for your own words and **Ramu for you** for what Ramu posted as you.

### Shipping a change

Ask a thread's agent to ship ("ship it", "get this to review", "put it live") and it carries the change to the project's finish line without you pressing each step. It works on a branch, reviews its own diff, pushes and opens the pull request, and Ramu watches it: failing checks come back to the agent, which fixes and pushes them, and review comments come back as rounds, once the reviewer has left no new comment for five minutes, so the agent answers the whole review at once. Ramu tells the agent when the pull request is approved, merged or at the finish line, and the agent says so in one line.

Choose the finish line with **Delivery…** in the project's menu, on the desktop or the phone, or in its [Live card](deploy.md#the-live-card) menu. Settings search and the command menu find it as **Delivery** too:

- **Pull request (you merge)** (`pull-request`): stops once the pull request is open, out of draft, and its checks pass.
- **Approved pull request (you merge)** (`review`): handles fix and reply rounds until the pull request is approved, and never merges.
- **Merge pull request after checks** (`merged`): asks you to merge, or merges it with **Merge when approved** on, once it is approved and its checks pass.
- **Land on main (no PR)** (`main`): Ramu lands the work itself, with no pull request: the repository's lander commits what each waiting thread left on its branch, merges the branches onto main together, settles conflicts in generated and translation files it is told about ([Deliver](#deliver)), runs the project's full suite once for the batch (its `deliver.checks`, else the test and build commands from `ramu.json`, as committed on the default branch), then fast-forwards main. A conflict or the branch that fails the suite goes back to its thread to fix, and Ramu tries again when that turn ends, up to the check-fixing rounds below. The agent never merges or pushes main itself.
- **Merge and deploy a preview** (`preview`): after the merge, deploys a preview or staging build and checks it.
- **Live in production** (`live`): after the merge, deploys to production and checks the live address.

### Deliver

**Deliver** in a thread's header takes its finished work along the project's `deliver.mode` in `ramu.json` ([Configuration](configuration.md)): `pr` (the default) gives the agent the steps to a pull request, `merge` lands it on main here, and `push` lands it and pushes. Nothing is merged or pushed unless you choose **Deliver**, ask an agent to (`thread_deliver`), or the project ships every finished thread. A repository whose committed `ship` limit rules out **Land on main** gets a pull request instead.

Each repository has one lander, so threads in different repositories land at once. A thread whose work is ready runs only the project's quick check and its own tests, then joins its repository's line; it does not rebase in a loop or run the full suite itself. The lander takes every thread waiting in the line together, merges their branches in order onto main in a worktree of its own (kept between batches, so installs stay warm), and runs the full suite **once** for the batch:

- **Passes:** main fast-forwards to the batch (and is pushed when the project says so). Every thread's report says it landed, with the commit.
- **Fails:** the lander bisects the batch, running the suite on the first half and so on, to find the branch at fault. The branches before it land, the branch at fault goes back to its thread with the end of the log (secrets Ramu knows are redacted, and the agent is told to treat it as external output), and the branches after it are tried again as a new batch.
- **Main moved under a verified batch** (someone pushed meanwhile): when the batch merges onto the new main without a conflict and the incoming commits touched none of its files, only the quick check runs again; otherwise the full suite does. When main keeps moving, the threads stay in line and the lander tries again shortly; nothing goes back to them.
- **Main here and on the Git host both moved on** (work landed here but was never pushed, while someone pushed there): both are landed work, so the lander merges the Git host's main into this one itself, settling generated files and catalogs as below, and lands the batch on top. When the two mains conflict in other files, the threads stay in line with a note that main itself needs attention, and the lander tries again, less often the longer it lasts, until someone merges them.
- **A real conflict** goes back to the owning thread with the files and, when Ramu knows it, the thread whose landed work is on the other side. The other threads land without it.

Files `deliver.generated` lists are rebuilt by that entry's command after every batch, so they follow the merged sources (such as `pnpm --filter @ramu/shared rpc-results` for `rpcResults.generated.ts`); on a conflict they take main's copy first. A conflict in files `deliver.keyed` lists (translation catalogs with one `key: value,` per line) keeps both sides' keys. A thread handed something back rejoins the line by itself once its fixing turn ends. The lander's full suite takes its turn in the host's line for heavy commands, like an agent's builds and test suites.

**Full suite before main**, in the project's delivery settings on the desktop and the phone, says where that suite runs: **On this host**, **On CI** or **Automatic** (on CI while this host is busy, here otherwise). The repository can set the same with `deliver.fullSuite` in `ramu.json`; your choice here wins. On CI the lander pushes the batch to a temporary branch named `ramu-land/<commit>`, waits for the checks the Git host reports on that commit (up to 90 minutes), and deletes the branch. It needs a CI the repository runs on pushes (GitHub Actions, GitLab CI, Azure Pipelines or Bitbucket Pipelines) and a project that pushes after merging; without them, or when CI reports no checks within five minutes, the suite runs here. CI only verifies: the lander still decides and moves main, and nothing merges outside it.

The header shows where the thread is, **Running → Verified → Delivered** with the current step bold, and one button for the next action: **Answer**, **Review changes**, **Deliver**, **Open PR** or **Archive**. While it waits, its place (**In line to deliver · 2nd**, or the step under way, such as **Delivering · regenerating files**) opens the line with every thread in it and its step. A delivery that went back shows a notice above the message box with the files and **Open thread** for the other side. On the phone the same progress line, next action, line and notice are in the thread's details. The report then reads **Landed on main as abc1234**, and so does `thread_status`.

Ramu marks one finish line **Suggested** in the list: **Approved pull request** for a repository that belongs to an organization or someone else, **Live in production** for your own with a live address (**Merge pull request after checks** without one), and **Pull request** without a Git host. Picking it follows the suggestion as the repository changes. The text under the finish line says what Ramu does when a thread finishes and what is left for you, and changes as you pick. An agent can ask for an earlier finish line, never a later one.

A project that is on no Git host yet has no pull request to stop at. Asked to put it live, the agent ships its first release instead: it commits on the default branch, publishes the project to a private repository on your account (outside Full access you allow that on a card), picks a deploy platform, deploys to production and gives Ramu the address. Ramu saves it as the project's [live address](deploy.md#live-address-and-uptime), checks that it answers and keeps watching it. This happens only when you ask for live and neither you nor the repository's `ramu.json` set an earlier finish line. Later changes go through pull requests as above, and after each production deploy the agent reports the address the same way, so a deploy that does not answer is known at once.

Under the finish line, the sheet shows what Ship may do without stopping for you, only for the steps that finish line reaches:

- **Ship when a thread finishes** (off until you choose): when a thread's [goal](goals.md) is verified and its branch has work main lacks, Ramu ships it without you asking, and its instructions say so, so you never have to say "commit". Off, threads report back and wait as before.
- **Push after merging** (**Land on main** only): pushes main to the Git host after the work lands. When the host's main moved meanwhile, the lander merges the batch onto it again and reruns the quick check, or the full suite when the incoming commits touched the batch's files.
- **Archive when delivered** (**Merge pull request after checks**, **Land on main** and **Live in production**): once the work is delivered and the thread has said so, Ramu archives it and removes its worktree and branch. A pinned thread, a worktree with changes, or a branch with commits nowhere else stays.
- **Send replies that report a fix** (on): after a review round, Ramu pushes the branch and posts the replies that only say what was fixed, and asks the reviewers again once nothing is left to send. A reply that disagrees with the reviewer or asks a question still waits for you in the **Review replies** card.
- **Merge when approved** (off): the agent turns on the Git host's own auto-merge, so the pull request merges when its checks pass and branch protection allows. A plain merge still asks you.
- **Deploy to production without asking again** (on): a project's first production deploy asks. After you allow it, later ones from a thread shipping to **Live in production** run on their own, migrations first, and check the live address.

While a shipped pull request waits on reviewers, the thread does nothing and spends no turns; a review, an approval or new comments wake it. Each of these happens once per wait:

- **Nobody was asked:** the agent finds who should review, from `CODEOWNERS` or the people who last changed those files, and asks up to three of them in one request that waits for you in its card.
- **An approval no longer stands:** the agent says so and offers to ask that reviewer again, which you confirm.
- **Still waiting after a working day** (weekends don't count): Ramu drafts a short reminder to the people asked. It waits in the thread's card for you to post or dismiss, in every access mode, and is never sent for you.

When several threads of one project finish together, they land on main one at a time, in the order they finished. Each merges the newly updated main in and runs the checks again before it lands. The thread's row and header show **In line to merge: 2**, then **Landing on main**.

A choice the repository's `ramu.json` keeps with a person is off and says so. Approving always asks you, as it does anywhere else. Ship runs up to 3 rounds of fixing checks and 5 review rounds by default; when one runs out, the agent asks whether to run more rounds or stop, and the question waits in **Needs you**. **Fix failing checks** and **Address review comments** still work by hand and don't count as rounds.

Prepared work waits in **Needs you** with the answer first, such as "#42 · 3 replies drafted" or "Review drafted", and **Review and send** opens the pull request where you check and send it. Each check fix Ship pushed and each set of replies it posted without asking is listed under **Done for you** in **Needs you**, with **Undo** (a revert commit for a fix, deleting the replies for replies) ([Learned and Done for you](needs-you.md#learned-and-done-for-you)).

A team sets the limit in `ramu.json` on the default branch ([Repository settings](configuration.md#repository-settings)). Ramu reads it from the Git host's copy of that branch, not from the thread's checkout, so an agent can't raise its own limit.

### Agents and pull requests

Ask in a thread ("approve #42 and say thanks", "reply to Ana that it's fixed and resolve her thread", "comment with the test results", "ask Bob to look again", "merge it when checks pass") and the agent uses Ramu's pull request tools, the same on all four services: it reads with `pull_request_list`, `pull_request_view` and `pull_request_threads`, opens one with `pull_request_open` (as **Open pull request** does: on the base branch its commits move to a new branch first, the branch is pushed and the pull request is linked to the thread; outside Full access you approve it first), and writes with `pull_request_comment` (on the pull request, or on a line with a suggested change), `_reply` (one reply, or several sent together), `_review` (a comment, approval, change request, or withdrawing your own), `_resolve` (resolve or reopen), `_edit_comment` (edit, or delete), `_react`, `_reviewers`, `_update`, `_merge`, `_state` and `_rerun_checks`. Reply rounds you check before they go out use `review_reply` and `draft_review`, which `review_drafts` reads back.

Every tool names a pull request the same way: its link, its number when the thread has one repository, or nothing for the one pull request linked to the thread. A thread is named by its id from `pull_request_threads` or by any comment's id in it. `pull_request_threads` says for each comment whether it is yours, Ramu's for you or someone else's, which threads wait on an answer from you, and for an outdated thread the line it was written on and where that code is now, when Ramu can find it (on GitHub and GitLab, from a checkout that has both commits). Long reviews come 30 threads a page. Each result says whether you are the pull request's author or its reviewer, and the tools refuse what does not fit that side: you cannot approve or request changes on your own pull request, and on someone else's the agent reviews and replies but does not push fixes. Asking for the same write again soon returns the earlier one instead of posting it twice.

Everything the agent writes is public and in your name, so:

- **A card shows exactly what goes out:** each write appears in a card in the thread with the text as the service will render it, the file and line, and the account it posts as. Writes from one turn share one card with **Post all**; each has **Post**, **Edit** (for text) and **Dismiss**. A write that fails stays in the card with its error, and one that reached the service is never posted twice.
- **Full access posts conversation writes at once on your own pull request:** comments, replies, line comments, resolving, reactions, reviewers, edits and labels go out when the agent asks, and the card shows them with **Undo** where the service can take them back (deleting the comment, reopening the thread, removing the reaction or reviewer). In the other modes they wait for **Post**.
- **Words on someone else's pull request always wait for you,** in every mode: comments, replies, line comments and reviews there are messages to other people. Resolving and reopening threads and reactions there follow your access mode.
- **Decisions always wait for you,** in every mode: approving, requesting changes, withdrawing a review, merging (and merging automatically), closing, deleting a branch or a comment, and changing the base branch.
- **What leaves is checked:** a comment, reply or review that carries a card number, an ID number, a credential or a saved secret waits for you on its card, in every mode.
- **The identity check runs before every post:** when the repository's account belongs to another [identity](identities.md), the card posts nothing until you choose.
- **No posting from the shell:** `gh pr comment`, `gh pr review`, `gh pr merge` and the other `gh pr` and `glab mr` writes stop for your approval even in Full access, naming the tool to use instead.

A service that cannot do something says so in words the agent repeats, such as "Bitbucket has no labels.", and nothing is posted. From a paired phone, the card's buttons follow the device's own access, as the Pull requests page does.

### What each service can do

| Action | GitHub | GitLab | Bitbucket Cloud | Azure DevOps |
| --- | --- | --- | --- | --- |
| Comment, reply, line comment | ✓ | ✓ | ✓ | ✓ |
| Several replies sent as one review | ✓ | one by one | one by one | one by one |
| Suggested change, in line comments and replies | ✓ | ✓ | – | ✓ |
| Outdated thread found in today's file | ✓ | ✓ | – (shown as outdated) | – (shown as outdated) |
| Approve | ✓ | ✓ | ✓ | ✓ |
| Request changes | ✓ | – | ✓ | ✓ |
| Withdraw your own review | ✓ (dismisses it; needs write access) | ✓ | ✓ | ✓ |
| Resolve and reopen threads | ✓ | ✓ | ✓ | ✓, with won't fix, by design and closed |
| Edit and delete your comments | ✓ | ✓ | ✓ | ✓ |
| Reactions | ✓ | ✓ | – | likes only |
| Reviewers | ✓ | ✓ | ✓ | ✓ |
| Labels | ✓ | ✓ | – | ✓ (tags) |
| Assignees | ✓ | ✓ | – | – |
| Milestone | ✓ | ✓ (the project's and its groups') | – | – |
| Reviewer list to pick from | People who can be assigned, suggested reviewers first | Project members | Default reviewers first, then people who took part and the workspace's members | The pull request's reviewers and the project's default team |
| Draft and ready | ✓ | ✓ | ✓ | ✓ |
| Merge when checks pass | ✓ (if the repository allows it) | ✓ | – | ✓ (auto-complete) |
| Re-run failed checks | ✓ (GitHub Actions) | ✓ (retries the pipeline) | ✓ (starts a new pipeline) | ✓ (re-queues build policies) |

- **Your name on the work:** **Remove agent credits** (Settings → Git, on by default) keeps agents' `Co-authored-by` trailers and "Generated with" lines out of commits and pull requests. Claude Code's attribution is switched off, every other agent is asked to leave them out, and Ramu removes any that remain in the commits and pull requests it makes. Trailers for people and anything inside code blocks stay.

## GitLab

Repositories on gitlab.com, or a server your `glab` is signed in to, get merge requests, pipeline jobs, approvals and issues the same way. **Settings → Git** shows who each sign-in is and can start `glab auth login` for you. Without `glab`, **Connect** saves a personal access token (`api` scope) for one server in the host's OS credential store, after checking it. **Create token on GitLab** opens GitLab's form. Ramu uses a saved token for that server before a `glab` sign-in. `GITLAB_TOKEN` on the host works too.

## Bitbucket Cloud

Bitbucket has no official CLI. Connect it in **Settings → Git** with an Atlassian API token that has Bitbucket scopes and your account email, or with a workspace or repository access token (leave the email empty). Ramu checks the credential before saving it in the host's OS credential store, and agents never see it. `BITBUCKET_EMAIL` with `BITBUCKET_API_TOKEN`, or `BITBUCKET_ACCESS_TOKEN`, on the host works too. Pull requests, the pull request list (with build statuses and open comments for the newest 20), merging, reviewers, review replies and issues work as on GitHub; **Fix failing checks** includes the end of each failed Bitbucket Pipelines step's log. Git itself still pushes with the host's own Git credentials.

## Azure DevOps

Azure Repos remotes (`dev.azure.com`, `*.visualstudio.com` and their SSH forms) connect in **Settings → Git** with a personal access token and its organization. Give the token Code (read and write), Build (read) and Work Items (read). Ramu checks it before saving it in the host's OS credential store, and sends it only to dev.azure.com. `AZURE_DEVOPS_EXT_PAT` on the host (the Azure CLI's) works too.

- **Pull requests:** create them, and follow votes, required reviewers, statuses and build validation policies in Source Control.
- **Fix failing checks** includes the end of each failed pipeline step's log; **Address review comments** sends the active threads.
- **Work items** from Azure Boards stand in for issues on the new-thread screen.

## Set up CI

**Set up CI…** in a project's menu, or in its [Live card](deploy.md#the-live-card) menu, adds a CI workflow to a GitHub or GitLab repository: `.github/workflows/ci.yml` (GitHub Actions) or `.gitlab-ci.yml` (GitLab CI). The sheet first says what it will do, read from the default branch:

- **Install** with the package manager the lockfile names (npm, pnpm, Yarn, Bun, uv, pip, Bundler or Go modules), cached between runs.
- **Then** the lint, typecheck, test and build steps the project has: its `package.json` scripts, the Python tools it declares (Ruff, mypy, pytest, or Django's tests), RuboCop and Rails or RSpec tests, or `go vet`, `go test` and `go build`. The build and test commands in `ramu.json` ([Configuration](configuration.md)) take the place of the detected ones.
- **When:** on every pull request and on pushes to the default branch. GitHub actions are pinned to a major version, and the job can only read the repository.

The file arrives as a pull request from a new `ramu/set-up-ci` branch, made from the default branch on the server, so your checkout, branch and uncommitted work stay as they are. CI runs on that pull request, so you see it pass before merging. A default branch that already has the file is left alone. Pushing a workflow file to GitHub needs the `workflow` permission on the host's Git sign-in; when it is missing, Ramu says how to add it.

**Require CI to pass before merging** makes the CI check required on the default branch through the repository's GitHub account, once the pull request is open; on GitLab it turns on the project's **Pipelines must succeed** merge setting and changes nothing else. It is checked by default for repositories Ramu published and unchecked for others. Existing rules are kept: a branch with required checks gets CI added, and a branch protected without required checks is left alone with a note. Changing protection needs admin access (Maintainer on GitLab), and GitHub allows it on private repositories only on paid plans; when GitHub refuses, the sheet says why and the pull request stays open. Agents cannot change branch protection.

**Keeping the default branch green:** after a thread pushes, or merges a pull request into the default branch, Ramu follows CI on that commit and wakes the thread with the failing jobs and their logs, asking for a fix on a new branch ([After a push](deploy.md#after-a-push)). A sync that only pulls follows nothing. This works on GitHub and GitLab.

A step that needs a secret reads it from the repository's GitHub Actions secrets, which you add on GitHub.

Agents use `ci_setup`: it writes the same file into the thread's checkout (or returns the one already there) for the agent to adjust (monorepo filters, a database service for tests) before it commits on a branch and opens a pull request.

## Conflicts

When a merge, rebase or pull stops on conflicts, Source Control lists the files under **Conflicts**, each with its file icon and folder, and a card at the top says what is left and offers the next step. Opening one shows each conflict as an editor would: **Current** (the branch you are on), **Incoming** (what is being merged in) and the common ancestor when Git recorded it, with a few lines above for context. The sides sit next to each other when the view has room and under each other when it is narrow, each with its own **Accept** button, and a long side scrolls in place.

- **Accept current**, **Accept incoming** or **Accept both** on one conflict, on the whole file, or on every conflicted file at once (after a confirmation). Changes Git merged cleanly stay as they are.
- A file with no markers (binary, or deleted on one side) takes one side as a whole.
- **Resolve with AI** hands every conflicted file, or only the one you choose, to an agent thread that edits and stages them without committing.
- **Edit in the editor** for anything else. A file whose markers are all gone, edited by you or by an agent, shows a check; **+** on it, or **Stage resolved** for all of them, marks it resolved.

A file is staged once none of its conflicts are left, and the view moves on to the next conflicted file. While a merge or rebase runs, its card holds the one next step (**Resolve with AI**, then **Stage resolved**, then **Finish merge** or **Continue rebase**) beside **Abort**; the commit box and pull request steps come back once it is finished. The desktop and the phone work the same way.

## Commits

Source Control's **Commits** lists the branch's history. A commit not pushed yet has an up arrow. Commits the upstream has and this checkout does not, as of the last fetch, come first with a down arrow (on the phone, **not pulled**).

**View full commit** (or a double-click) opens the commit as changed files under its message, and **Compare with** the upstream opens what the branch adds since the two parted, or what a pull would bring when the branch is only behind. Both show each file's diff as a pull request's **Files changed** does. Tick **Viewed** on a file to fold it and keep count of what you have read; the ticks stay on this device, and a file that changes afterwards is unticked. A pull request's **Files changed** has the same tick. A change of more than 25 files or 3,000 lines opens with its files folded. **Open on the hosting service** shows a pushed commit on GitHub, GitLab or Bitbucket.

## Branches and worktrees

**Settings → Git → New threads & worktrees** sets whether new threads use the current checkout or a new worktree, and how branches are named. New threads get their own worktree by default, including threads that agents and Ramu's chat start, so threads working at the same time never mix uncommitted changes. A new worktree starts from the remote's default branch, fetched as the thread starts, so it builds on what is shipped rather than on whatever your checkout has out; offline, or without a remote, it starts from your checkout's branch; a project's `ramu.json` can set its own default (see [Repository settings](configuration.md#repository-settings)), and a read-only thread still reads its starting thread's checkout in place. The thread header shows where a thread works, on the desktop and the phone: its branch for its own worktree, or **Shared checkout**. Branch names are a fixed prefix (`ramu/<title>`), a short name from your first message, or your own instructions.

The branch button in the status bar and in Source Control switches the checkout to another branch. Its list, which you can search by any part of a name, has three parts:

- The branch checked out here, first.
- **Branches**: the ones you can switch to.
- **In other worktrees**: branches another worktree of the repository has checked out. Git checks out a branch in one worktree at a time, so these can't be chosen here. Each row names that worktree's folder, and its tooltip gives the full path. Open that worktree, or a thread that uses it, to work on the branch.

A long branch name keeps its start and end with "…" between them, and the tooltip shows it in full. The phone's **Switch branch** sheet lists them the same way, with the checked-out branch at the top of **Branches**.
