# GitHub, GitLab, Bitbucket and Azure DevOps

Ramu reads a repository's service from its remote. An SSH remote that uses a name from `~/.ssh/config`, such as `git@bitbucket.org-work:team/app.git`, counts as the server its `HostName` gives. A server Ramu does not know is taken for GitHub Enterprise, and is asked only when the GitHub CLI or a saved token is signed in to it.

## GitHub

Ramu uses your existing [GitHub CLI](https://cli.github.com) sign-in (`gh auth login`), or a token saved in **Settings → Git → Hosting accounts**. **Create token on GitHub** opens GitHub's fine-grained token form with the permissions Ramu uses already chosen; you pick the repositories. Saved tokens stay in the host's OS credential store and go only to their own server.

- **Start a thread from an issue:** **Start thread** (**New thread** on the phone) on an issue in [Issues](needs-you.md#issues), or pick one on the new-thread screen. A pull request from that checkout closes it.
- **Commit on the default branch:** **Commit & Push** or **Commit & Sync** there asks first, offering **Create feature branch**. **Settings → Git → Commit from default branch** sets which comes first.
- **Open a pull request:** **Create pull request** drafts the title and description from the branch's commits, and pushes the branch first. A thread whose branch has commits that its base lacks and no merged pull request took offers it beside its title, above its message box, in its opened row in the thread that started it and in the command palette, on desktop and phone; **Changes** has it too. Once the branch has an open pull request, **Open PR** takes its place. After a merge, squash and rebase included, the offer returns only for commits made since, and counts only those. On Bitbucket and Azure DevOps, a branch updated elsewhere before its merge may not be told apart until the base is fetched.
- **While it is created:** the dialog closes as soon as you press **Create pull request**, and the host publishes the branch (with your Git hooks) and opens it by itself, even if you close the window or the phone loses its connection. The [row above the message box](needs-you.md#where-a-thread-stands) and **Changes** show where it is, then the pull request. What goes in is what the dialog showed: commits made after it opened stay local until the next push. If it fails, the same place says why, and **Try again** opens the dialog with everything you typed, also after a restart. Pressing twice, or from two devices, makes one pull request; a branch that already has an open one gets that one back.
- **Follow it:** **Changes** shows the pull request's checks, draft state and review decision. **Fix failing checks** and **Address review comments** send the details to a thread. A watched pull request's thread follows [the watch's switches](#the-pull-request-watch); a thread that isn't watching commits fixes but doesn't push.
- **Watch in a thread:** a thread watches every pull request it opens until it is merged or closed. See [The pull request watch](#the-pull-request-watch).

### The pull request watch

The watch is what notices failing checks, new review comments, conflicts and merges. Start, move or stop it with **Watch in thread** on the pull request in **Changes** (on the phone, on the thread's pull request card). Two switches decide what the thread does with what the watch sees. Both are on by default, in **Settings → Git → Pull request watch** for every pull request and under **Watch in thread** for one.

- **Fix checks until green:** on your own pull request, the thread fixes the failing checks, commits and pushes to the pull request's branch, never force-pushing or pushing to the base. It gets two fixes for the same check and five in all; then it stops and tells you what still fails. Checks that all finish green start the count again, and so does **Fix failing checks**. Your thread's access mode still applies to the push. While replies to reviewers wait for you to send, the fix is committed but not pushed.
- **Address review comments:** the thread gets new comments as one round once the reviewer has been quiet for five minutes, changes and commits code, and drafts replies for you to send ([Review replies](#review-replies)). It is told not to push or post them. Ten rounds a day is the limit per pull request; **Address review comments** continues past it. A comment you already answered, in Ramu or on the service, starts no round.

Each switch shows where it stands: watching, fixing, waiting for green checks, or gave up. With a switch off, the watch still follows the pull request and shows its state but wakes no thread for that event. Conflicts, merge queue removals and the merge are still told, and you still get the **Checks failed** alert on your own pull request.

Comments and check logs are other people's text. Only comments from people with write access, requested reviewers, the author and bots wake the agent (others show as **From outside the repository**; on Azure DevOps everyone who can comment counts as inside). Nothing in them counts as your approval or changes what the thread's access allows.

The watch hears of a merge conflict with the base once per head commit (again after it clears) and of removal from a merge queue with the service's reason (GitHub merge queues and GitLab merge trains). When a conflict puts a merge queued here on hold, the watching thread gets the conflict to resolve once, also when the branch is out in another folder. When the pull request is merged the thread is told once and the watch ends. A pull request whose branch is not checked out, such as another layer of a stack, waits until it is. Feedback already in the thread's queue still goes out: in the thread's own worktree, once nothing is uncommitted and no turn is running there, the agent is asked to switch to that branch and back afterwards; in your repository's folder it waits for the branch or for **Send now**. A row that cannot go out says why. Feedback Ramu queued by itself leaves the queue when its pull request merges or closes, its checks pass or its conflict is gone; what you sent or wrote stays. With more than 20 watched pull requests, they are read in turns.

### Keeping pull requests current

Ramu reads pull requests with your sign-in and shares each read across views for a few seconds. It reads again after a push or a `gh pr` command, when you return to the app, and every 30 seconds while an open one is on screen.

A list or pull request you opened before opens at once on what this device last read, then updates in place. Each repository fills in as its service answers, and the page names the ones still being read, so a slow or failing one never holds up the others. Comments, replies, resolved threads and other small changes show at once; if the service refuses one, it goes away again with the reason, and your words are back in the box. A merge shows only once the service confirms it, and whether merging is allowed is always asked afresh. A pull request the list lacks, such as one just opened, merged a while ago or beyond the list's end, is read by its link. **Pull request not found** means the service has none with that number; a sign-in, a missing permission or a lost connection each says so instead, and what is already shown stays.

**Live pull request updates** (**Settings → Git**) makes reviews, checks and merges show at once. Each repository uses the best source available:

- **The Ramu GitHub App** ([Ramu by Akalstack](https://github.com/apps/ramu-by-akalstack)), installed on the repository or its organization. Events reach your computer through Ramu Link with a signed-in Ramu account, so it needs no admin rights or public address. Ramu Link passes on only which repository and pull request changed, never titles or comments, and only to computers whose GitHub account can read that repository.
- **A webhook** Ramu adds where the App isn't installed. It needs admin rights on the repository and a public address for the computer (**Anywhere** under **Reachable from** in **Hosts and phones**).

Settings lists each repository's source, or what is missing. Turning the setting off removes Ramu's webhooks.

### The Pull requests page

**Pull requests** (in the sidebar on the desktop, a tab on the phone) lists the pull requests of every repository across your hosts. A pull request several hosts have is listed once. When the list spans several hosts, each row names its host.

- **Tabs:** **All open**, **Yours**, **To review** and **Closed**; on the phone, the choices of the filter chip.
- **Groups:** **Needs you** comes first, with every pull request whose next step is yours: a review asked of you, replies to send, or one of your own that is ready to merge, has conflicts or failed checks, or was asked for changes. The rest follow by whose they are: **Yours**, **To review** (someone asked for your review) and **Others**. Each open pull request is in exactly one group, with drafts last, in the sort you chose. While a thread works on a pull request's conflicts or failed checks, or has them queued, it stays in its own group; it moves back to **Needs you** when the thread stops, gives up or asks you something. A check the service cancelled reads **Checks cancelled**, not failed, where the service says so (GitHub).
- **Numbers:** **All open** shows how many are open. The number on **Pull requests** in the sidebar (on the phone, its tab) is how many need you, the same as the **Needs you** group with no filter. Its tooltip says how many of them your **Needs you** page lists too. **Customize** can also group by repository or not at all.
- **Rows:** the title first, then the repository, number, author and age. A row shows its [status](#pull-request-status), plus its reviewers, open conversations, lines changed and the thread working on it where there is room.
- **Search** matches number, title, author, branches, repository, repository, labels and reviewers. **Sort** by **Recently updated** or **Closest to merging**. **Clear filters** (⌥⌘F, or Ctrl+Alt+F) clears the search and every filter.
- **Saved views:** **Views** in the page header (in the header menu on the phone) saves what the list shows now (filter, repository, search, sort, grouping and whether drafts show) under a name. Pick a saved view to switch to it; while the list matches one, its name shows and you can rename or delete it. Views are kept on the host, so the desktop and phone signed in to it share them; the phone uses the views of the first host that is online.
- Pull requests that involve you in repositories no repository holds are listed too, on every service you are signed in to: on GitHub and GitLab the ones you opened, are assigned or are asked to review; on Azure DevOps the ones you created or review in your organizations; on Bitbucket the ones you opened anywhere, and review requests in your 20 most recently changed repositories. You can review, comment and merge them; **Clone …** or **Use existing clone in …** lets threads work on them. **Review with agent** does that in one step.
- A pull request in a repository whose own account can't read it at the moment, but which another signed-in account finds, is listed as **Shown through another account** and names its repository here: check that account to work on it in a thread.
- What a pull request's own page reads shows in the list, its groups and its count at once, also after somebody is asked for a review or taken off.
- Repositories that need a sign-in are named at the top, with the fix.

Opening a pull request shows its title, its [status](#pull-request-status), author and branches. On the desktop a details block follows, with **Reviewers**, **Assignees**, **Labels** and **Milestone** in one list, each added to or changed the same way; empty ones are hidden when you can't edit them. Below are three tabs, on the desktop and the phone:

- **Overview:** what still holds the pull request (checks, reviews, conflicts, unresolved conversations), with everything already settled on one line, the next step (such as **Merge…**, **Fix failing checks** or **Review with agent**), its description, a timeline and its review threads.
- **Files changed:** each file's diff with review comments on its lines. Markdown and plain text start with long lines wrapped and code keeps its lines, until you choose with **Wrap long lines**; unwrapped, line numbers stay in view while you scroll sideways. Choose **+** on a line (tap on the phone) to comment. Comments stay pending until **Finish review** submits them as a comment, approval or request for changes. The diff stays as it was read: when new commits are pushed while you review, **2 new commits · Load** appears in its toolbar (on the phone, above the files) and the diff changes only when you choose **Load**. After a force push, or where the service gives no count, it says **Changed since you opened it** instead. Comments you haven't submitted follow their lines into the new diff; one whose lines changed goes in the review's summary with the code it was about. If loading fails, the diff you were reading stays and you can try again. An approval or request for changes waits until you have loaded them, and Ramu refuses one made on an older head, so you never approve code you didn't see. On GitHub, **Viewed** on a file is your own viewed mark there: ticking it in Ramu marks it on GitHub, ticks made on GitHub show in Ramu, and a file that changed since you marked it reads as not viewed again. Other services keep Viewed in Ramu, on the pull request's host, so every device shows the same ticks. Ticking a file moves on to the next unviewed one; on the phone each file opens full screen with previous, next and **Viewed**.
- **Guide:** an optional review guide. **Write the guide** asks an agent (the thread's model, or the writing model in **Settings → Models**) for an ordered tour: what the pull request does, the files to read closely first and why, and the mechanical changes last. Each stop opens **Files changed** at its file and line (at its file on the phone). The guide is kept on the host for the commit it was written at; after new commits it says so, and **Write again for the latest commit** writes a new one.

On the desktop, clicking a pull request link anywhere in Ramu opens it on this page, and tapping one in a thread on the phone opens its pull request view. **Settings → Browser → Pull request links** can open the service instead; right-click offers the other.

A thread's own pull request opens beside its conversation instead, as a tab of the thread's panel: from its row in the thread's details, **Open PR** in the header, a link or chip to it in the thread, a review drafted on it, the row shown after creating it, and **Pull requests…** in its menu. Pressing it again goes to the same tab. **More actions → Open in Pull requests** in the tab shows it on the page. One whose repository the thread doesn't have opens on the page straight away.

A thread is linked to the pull requests it works on. The link is made by itself when a thread starts on a pull request, pushes to its branch (whatever the local branch is called) or does an author's work on it, such as replying to a review, editing it or asking for reviewers. Reading a pull request or only commenting on it links nothing. The linked thread hears about new comments and check results; when another thread at work already has the pull request, that thread keeps getting them. Right-click the thread and choose **Pull requests…** to link or remove one; a pull request you removed stays removed. Agents use `pull_request_link` and `pull_request_unlink`. A connected deploy platform such as Vercel or Netlify ([Deploying an app](deploy.md)) reports its preview as a check.

#### Pull request status

Each pull request has one status, the same in the list, on its page and on the phone. When several things hold it, the status is the one to act on first and the page lists the rest. Its colour says who moves next:

| Colour | Statuses |
| --- | --- |
| Red: something is broken | **Has conflicts**, **Checks failed** |
| Amber: a person needs to act | **Review requested**, **Re-review requested**, **New commits**, new replies, **Replies ready**, **Changes requested**, conversations to resolve, **Behind its base branch** |
| Green | **Ready to merge** |
| Violet | **Merged** |
| Grey: nothing for you to do | **Waiting on review**, **Replied · waiting on** a reviewer, **Waiting on author**, **Waiting on stack**, **Checks running**, **Agent working**, **In the merge queue**, **Blocked**, **Auto-merge on**, **Draft**, **Closed** |

An approved pull request of yours with conversations you haven't answered needs you and isn't **Ready to merge** yet; someone else's waits on its author. A pull request waiting on people says on whom, such as "needs 1 more approval from @payments-team" or "2 conversations to resolve", read from the service's own rules.

A review comment needs you until you have the last word in its conversation or it is resolved; what you wrote doesn't matter. Once every comment is answered, the pull request says **Replied · waiting on ana** and no longer needs you, and its page still says when the requested changes hold the merge. It needs you again when a reviewer comments or asks for changes after that. A comment without a conversation of its own, such as a review's text on GitHub or a single comment on GitLab, is answered by anything you write on the pull request afterwards. A bot's comment counts only when it is on a line of code.

**Address review comments** is offered while a comment needs you, and hands over only those left. For another round on answered comments, choose **More actions → Address review comments again**. On GitHub and Azure DevOps, **Ask to review again** then asks the reviewers you answered; GitLab and Bitbucket have no way to ask twice.

Replies sent from Ramu count at once. Replies written on the service show with the next look at the pull request; on GitHub, when you open it or while a thread watches it.

Actions on a pull request:

- **Open thread** goes to the thread working on it. **Open in thread** starts one on its branch in a worktree.
- **Review with agent** (someone else's pull request) checks it out and asks an agent to review it without changing files. The drafted review waits for you to edit and **Post review**; asking for changes or running it again updates the draft.
- **Ready for review**, **Close** and **Reopen** (Bitbucket can't reopen a declined pull request).
- **Update branch** merges the base in. **Resolve conflicts**, also on the row above a thread's message box, does it with Git when the service can't: in the folder that has the branch when nobody is at work there, otherwise in a worktree of its own, and pushes when everything merges. It never switches a folder's branch and never force-pushes. Files that really conflict go to an agent: the thread on the pull request gets the folder and the file names, also while it works, and without one a new thread starts on the branch. The button then says **Resolving in** that thread, with **Open**, and pressing again starts nothing twice. A pull request from someone else's fork is left to its author.
- **Revert** (merged pull requests) opens a pull request titled “Revert “*title*”” that links back, on a new branch from the base: GitLab reverts it itself; on GitHub, Bitbucket and Azure DevOps Ramu runs `git revert` (a merge commit against its first parent, the squashed commit, or a rebase merge's commits) in a temporary worktree and pushes. A revert that conflicts with later work starts a thread on that branch with the conflicted files to finish it; a permission your token lacks is named instead.
- **An optional review.** Once somebody was asked to review, a pull request reads **Waiting on review** until they answer, also where no rule wants it. Where the service says so, the page adds **Review is optional**. With nobody asked and nothing required it is **Ready to merge**.
- **Stacks.** A pull request whose base branch is the head branch of another open pull request in the same repository is built on it. Its page shows the stack (“Stack · 2 of 4”) with each layer's number, title, state and checks, top layer first; select a layer to open it. The list marks each layer with its place (“2/4”). A fork's branch can't carry a layer, a merged layer stays at the bottom while open layers still sit on it, and a base branch with no pull request of its own is named. **Rebase stack** appears when a lower layer changed or merged: in a temporary worktree each open layer is rebased onto the one below (`git rebase --onto` with its old base) and force-pushed with a lease, and a layer on a merged one moves onto that one's base and is retargeted there. The first layer that conflicts starts a thread on its branch with the conflicted files. **Merge stack** merges bottom-up: after each merge the next layer is retargeted to the branch the stack lands on, waits for its checks (required checks and the merge queue included) and merges; it stops at the first failure and says where. Each layer shows its step as it goes.
- **Merge…** offers the methods the repository allows and says what still blocks the merge. Merging once the checks pass (**Merge once checks pass**, offered while they run or have not started), once a review is in (**Merge once it is reviewed**) and a merge queue are offered where the service supports them.

  Where the service cannot hold the merge (GitHub with auto-merge off, and Bitbucket), Ramu holds it on the host, also after a restart, until it merges, you press **Cancel merge**, the pull request closes or 7 days pass.

  **Merge without review.** When a missing review is all that holds the merge, the card says whom it waits for (**Waiting for a review from Noah**), or **The branch's rules require a review** where the service says so. Beside **Cancel merge**, and as the button of **Merge…** where nobody has to give the review, it offers **Merge without review**. It asks once, naming who has not reviewed and the base branch, then merges the commit you were looking at; if new commits arrived, it says so and merges nothing. Failing, cancelled or unfinished checks, conflicts, a draft, a branch behind its base and requested changes are never skipped this way, and in a stack it merges that one pull request only.

  It works the same on GitHub, GitLab, Bitbucket and Azure DevOps. Where a reviewer was asked but nothing requires them, anyone who may merge gets the button, and **Merge when ready** then waits for that reviewer instead of merging at once. If you asked for the merge before the checks passed, the service merges it once they do, without waiting for a reviewer it does not require; Bitbucket has no such setting, so there Ramu waits. A merge an agent asks for always waits for the reviewer.

  Where the branch's rules enforce the review, the button shows only when the service says your account may merge past them: on GitHub, when it reports that you can bypass branch protection; on Azure DevOps, with the permission **Bypass policies when completing pull requests**. Azure DevOps records **Merged without review from Ramu** as the reason. Bitbucket has no way past a required approval, and GitLab only on its own page where a security policy allows it, so the card says that instead. Ramu never changes the rules or approves for you, and shows the service's own reason if it refuses.

  When something comes in the way, the merge is **on hold**, not over: once a new commit or another run makes every check pass, it merges by itself, with no second press. The card keeps its place and names what is in the way, with the failed check linked to its log: **Merge on hold · Tests (ubuntu-24.04) failed**. While a thread works on it, the card says which one, with **Open thread**. Otherwise it offers the one step that fits: **Fix in thread** sends the failed checks and their logs to the pull request's thread, or to a new one, with **Re-run failed checks** beside it; **Resolve conflicts**; **Update branch**; **Mark ready**; or the setting to open when the account changed or may not merge. New commits on someone else's pull request are never merged unseen: they need **Merge the new commits too**. Needs you lists it only when no thread is on it. The same holds for merges GitHub's own auto-merge, GitLab or Azure DevOps hold: Ramu shows them on hold too, and asks the service again when it let go of the merge.

  A check that never gave a verdict is not a failure: on GitHub, one the service cancelled or never found a machine for, and on Bitbucket, a stopped build. The merge stays on hold and says which check (**Merge on hold · GitHub cancelled Check (macos-15)**); run it again and Ramu merges once every check passes. After half an hour without a new result it says it is still waiting, and it stays until you cancel it. Ramu reads GitHub's job steps and notes to tell the two apart, and counts anything unclear as a failure: a job over its time limit, one with a failed step, or a cancelled check from another CI service. It does not run checks again by itself; with **Fix checks until green** on, the agent is asked to and is told the merge is on hold and need not be asked for again. The branch rules of each service always apply.
- **Comments**, **Reply**, **Reply and resolve**, **Resolve** and **Reopen**, reactions, and editing or deleting your own comments.
- **Reviewers**, **Assignees**, **Labels** and **Milestone**, each a searchable list read from the service.
- **More actions:** take back your approval or change request, **Re-run failed checks** and **Back to draft**, where the service has them ([What each service can do](#what-each-service-can-do)). GitHub re-runs a run only once all of it has finished: when a job failed but its run is still going, Ramu re-runs the failed jobs when it ends, until you cancel, new commits arrive or the pull request closes. Checks from other services are re-run on their own page, which Ramu links.

### Review replies

- **On your own pull request,** a thread addressing review comments records an outcome for each: **Fixed** (with the commit), **No change**, **Question** or **Skip**. The **Review replies** card shows each draft beside its comment. Edit, then **Push and reply**: it pushes, posts the replies and asks reviewers to look again. If the push fails, nothing is posted.
- **On someone else's pull request,** after your review goes out, the thread that wrote it follows the pull request. When the author answers or pushes, the agent checks each thread against the new code, records **Resolved**, **Follow up**, **Question** or **Skip**, and updates its verdict. Nothing is pushed to their branch.

On GitHub several replies go out as one review; other services post them one by one. A reply is never posted twice.

### Finished work

Agents commit, merge, push and open pull requests themselves, with `git`, the service's CLI, Ramu's [pull request tools](#agents-and-pull-requests) and your plugins. An agent commits its finished work on the thread's branch. It pushes or opens a pull request only when you asked for that or approved it, and the thread's access mode and [permission rules](../security-model.md) still apply.

A thread that another thread started reports back with its branch, its commit and whether it is pushed. The starting thread merges the branch, combines several parts into one branch or pull request (`branches_combine`), or leaves it for you. Once it has reported, a thread moves to **Done** by itself when its work is pushed or on the main branch, or it changed nothing ([details](working-with-agents.md)); you or the agent that started it can also mark it done.

Once a branch has a pull request, Ramu [follows its checks and reviews](#github) and wakes the thread that opened it.

### Agents and pull requests

Ask in a thread ("approve #42 and say thanks", "reply to Ana that it's fixed", "merge it when checks pass") and the agent uses Ramu's pull request tools, the same on all four services: `pull_request_list`, `_view`, `_threads`, `_open`, `_comment`, `_reply`, `_review`, `_resolve`, `_edit_comment`, `_react`, `_reviewers`, `_update`, `_merge`, `_state`, `_revert`, `_stack`, `_stack_rebase`, `_stack_merge` and `_rerun_checks`. Reply rounds you check first use `review_reply`, `draft_review` and `review_drafts`. A pull request is named by its link, its number, or nothing for the one linked to the thread.

Everything the agent writes is public and in your name, so:

- **A missing review is not skipped:** `pull_request_merge` refuses to merge past one, and says whose it is, unless you asked for that pull request to merge without a review.
- **A card shows exactly what goes out,** with **Post**, **Edit** and **Dismiss**, and **Post all** for one turn's writes.
- **Full access posts every write at once,** on your pull request or someone else's, decisions included (approving, requesting changes, merging, closing, deleting a branch or comment, and changing the base branch), with **Undo** where the service allows. Other modes wait for **Post**.
- **Identity check:** when the repository's account belongs to another [identity](identities.md), nothing posts until you choose.

### What each service can do

| Action | GitHub | GitLab | Bitbucket Cloud | Azure DevOps |
| --- | --- | --- | --- | --- |
| Comment, reply, line comment | ✓ | ✓ | ✓ | ✓ |
| Several replies sent as one review | ✓ | one by one | one by one | one by one |
| Suggested change | ✓ | ✓ | – | ✓ |
| Outdated thread found in today's file | ✓ | ✓ | – | – |
| Approve | ✓ | ✓ | ✓ | ✓ |
| Request changes | ✓ | ✓ | ✓ | ✓ (**Wait for author**) |
| Approve with suggestions, Reject | – | – | – | ✓ (votes) |
| Withdraw your own review | ✓ (needs write access) | ✓ | ✓ | ✓ |
| Resolve and reopen threads | ✓ | ✓ | ✓ | ✓, with won't fix, by design and closed |
| Edit and delete your comments | ✓ | ✓ | ✓ | ✓ |
| Reactions | ✓ | ✓ | – | likes only |
| Reviewers | ✓ | ✓ | ✓ | ✓ |
| Labels | ✓ | ✓ | – | ✓ (tags) |
| Assignees | ✓ | ✓ | – | – |
| Milestone | ✓ | ✓ | – | – |
| Draft and ready | ✓ | ✓ | ✓ | ✓ |
| Merge when checks pass | ✓ (if allowed) | ✓ | – | ✓ (auto-complete) |
| Re-run failed checks | ✓ (Actions) | ✓ | ✓ | ✓ |

**Remove agent credits** (**Settings → Git**, on by default) keeps agents' `Co-authored-by` trailers and "Generated with" lines out of commits and pull requests. Trailers for people stay.

## GitLab

Works with gitlab.com or any server your `glab` is signed in to: merge requests, pipelines, approvals and issues. **Settings → Git** shows each sign-in and can start `glab auth login`. **Connect** saves a personal access token (`api` scope) for a server; **Add account** saves another, such as a work account beside a personal one on the same server. A server with saved tokens uses them before `glab`. `GITLAB_TOKEN` on the host works too.

## Bitbucket Cloud

Connect in **Settings → Git** with an Atlassian API token with Bitbucket scopes plus your account email, or with a workspace or repository access token (no email). **Add account** saves another. `BITBUCKET_EMAIL` with `BITBUCKET_API_TOKEN`, or `BITBUCKET_ACCESS_TOKEN`, on the host works too. Agents never see the credential. Git still pushes with the host's own Git credentials.

## Azure DevOps

Azure Repos remotes connect in **Settings → Git** with a personal access token and its organization. Give the token Code (read and write), Build (read) and Work Items (read). It is sent only to dev.azure.com. **Add account** saves another, for another organization or another person in the same one. A repository uses the tokens saved for its organization, or any saved token when none is. `AZURE_DEVOPS_EXT_PAT` on the host works too. Work items from Azure Boards stand in for issues.

### Several accounts on GitLab, Bitbucket or Azure DevOps

**Details** on a service lists its saved accounts, each with **Replace credential**, **Disconnect** and an identity chip. A repository's calls use, in order:

1. The account its repository's [identity](identities.md) may use.
2. The account chosen with **Use by default** for that server or organization. The first account saved there starts as the default.
3. The only saved account.
4. The CLI sign-in or the token in the host's environment.

When several accounts could serve a repository and none is chosen, Ramu stops and asks you to put each in its identity or choose a default, instead of picking one.

## Conflicts

When a merge, rebase or pull stops on conflicts, **Changes** lists the files under **Conflicts**. Opening one shows **Current**, **Incoming** and the common ancestor side by side, each with **Accept**.

- **Accept current**, **Accept incoming** or **Accept both** on one conflict, a file, or every file.
- **Ask the agent to resolve** hands the files to a thread that edits and stages them without committing.
- **Edit in the editor** for anything else, then **Stage resolved**.

The card at the top holds the next step (**Ask the agent to resolve**, **Stage resolved**, then **Finish merge** or **Continue rebase**) beside **Abort**.

## Commits

**Changes → Commits** lists the branch's history: unpushed commits have an up arrow, commits to pull a down arrow. **Load more commits** goes on to the branch's first commit. Picking a commit shows its changed files, and the **Branch** scope shows what the branch adds to a base you choose. Tick **Viewed** on a file to fold it and go to the next one.

## Branches and worktrees

**Settings → Git → New threads & worktrees** sets whether new threads use the current checkout or a new worktree, and how branches are named. By default a new thread works in the repository's current checkout, on the branch it has out, and shares it with the other threads there. Choose **Separate worktree** to give every thread its own branch and files, so threads never mix uncommitted changes, or pick it for one thread in its message box. Changing the default leaves existing threads where they are. A new worktree starts from the remote's freshly fetched default branch, or the checkout's branch when offline; `ramu.json` can change this ([Repository settings](configuration.md#repository-settings)). The row under a thread's message box shows the folder and branch it uses.

New branches are named in one of three ways. A new install starts with **By type of work**; one from before that was the default keeps **Fixed prefix** until you change it.

- **Fixed prefix** (`ramu/` unless you change it; empty for none) before the thread's title.
- **By type of work** picks one of your prefixes, such as `feat/`, `bugfix/` or `docs/`, together with a name from the opening message. When the repository's `AGENTS.md`, `CLAUDE.md` or `CONTRIBUTING.md` says how branches are named, Ramu follows that instead. When the type is unclear or naming fails, the fixed prefix is used.
- **Your own rule** follows what you write.

For one thread, open the new worktree's details in the message box: pick another kind of branch, or type the whole name. A typed name that is already taken is refused, and a generated one gets a number. Agents that start threads can choose the same.

**Switch branch…** in the **Git** menu of **Changes** switches branches, and so does a click on the branch's name while **Branch** compares it. Branches checked out in another worktree are listed under **In other worktrees** and can't be chosen, since Git checks out a branch in one worktree at a time.
