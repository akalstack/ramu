# GitHub, GitLab, Bitbucket and Azure DevOps

## GitHub

Ramu uses your existing [GitHub CLI](https://cli.github.com) sign-in (`gh auth login`), or a token saved in **Settings → Git → Hosting accounts**. **Create token on GitHub** opens GitHub's fine-grained token form with the permissions Ramu uses already chosen; you pick the repositories. Saved tokens stay in the host's OS credential store and go only to their own server.

- **Start a thread from an issue:** **New thread** on an issue in [Issues](needs-you.md#issues), or pick one on the new-thread screen. A pull request from that checkout closes it.
- **Commit on the default branch:** **Commit & Push** or **Commit & Sync** there asks first, offering **Create feature branch**. **Settings → Git → Commit from default branch** sets which comes first.
- **Open a pull request:** **Create pull request** in Source Control drafts the title and description from the branch's commits.
- **Follow it:** Source Control shows the pull request's checks, draft state and review decision. **Fix failing checks** and **Address review comments** send the details to a thread, which commits fixes but never pushes.
- **Watch in a thread:** a thread watches every pull request it opens until it is merged or closed. New failing checks and review comments come back to it as one round. On your own pull request it also hears when a merge conflict with the base appears (once per head commit, again after it clears) and when the pull request is taken out of a merge queue, with the service's reason (GitHub merge queues and GitLab merge trains). When the pull request is merged the thread is told once, so it can clean up or report, and the watch ends. Only comments from people with write access, requested reviewers, the author and bots wake the agent; others show as **From outside the project**.

### Keeping pull requests current

Ramu reads pull requests with your sign-in and shares each read across views for a few seconds. It reads again after a push or a `gh pr` command, when you return to the app, and every 30 seconds while an open one is on screen.

**Live pull request updates** (**Settings → Git**) makes reviews, checks and merges show at once. Each repository uses the best source available:

- **The Ramu GitHub App** ([Ramu by Akalstack](https://github.com/apps/ramu-by-akalstack)), installed on the repository or its organization. Events reach your computer through Ramu Link with a signed-in Ramu account, so it needs no admin rights or public address. Ramu Link passes on only which repository and pull request changed, never titles or comments, and only to computers whose GitHub account can read that repository.
- **A webhook** Ramu adds where the App isn't installed. It needs admin rights on the repository and a public address for the computer (**Anywhere** under **Reachable from** in **Hosts and phones**).

Settings lists each repository's source, or what is missing. Turning the setting off removes Ramu's webhooks.

### The Pull requests page

**Pull requests** (⌘3 on the desktop, a tab on the phone) lists the pull requests of every project's repositories across your hosts. A pull request several hosts have is listed once. With several hosts, each row names its host.

- **Tabs:** **Needs you**, **Yours**, **To review**, **All open** and **Closed**.
- **Rows:** state, project and repository, lines changed, labels, checks, stage, open review threads, author and the thread working on it.
- **Search** matches number, title, author, branches, project, repository, labels and reviewers. **Sort** by **Recently updated** or **Closest to merging**.
- **Saved views:** **Views** in the page header (in the header menu on the phone) saves what the list shows now (filter, repository, search, sort, grouping and whether drafts show) under a name. Pick a saved view to switch to it; while the list matches one, its name shows and you can rename or delete it. Views are kept on the host, so the desktop and phone signed in to it share them; the phone uses the views of the first host that is online.
- Pull requests that involve you in repositories no project holds are listed too, on every service you are signed in to: on GitHub and GitLab the ones you opened, are assigned or are asked to review; on Azure DevOps the ones you created or review in your organizations; on Bitbucket the ones you opened anywhere, and review requests in your 20 most recently changed repositories. You can review, comment and merge them; **Clone … as a project** or **Use existing clone in …** lets threads work on them. **Review with agent** does that in one step.
- Repositories that need a sign-in are named at the top, with the fix.

Opening a pull request shows three tabs, on the desktop and the phone:

- **Overview:** where it stands (checks, reviews, conflicts, unresolved conversations), the next step (such as **Merge…**, **Fix failing checks** or **Review with agent**), its description, a timeline and its review threads.
- **Files changed:** each file's diff with review comments on its lines. Choose **+** on a line (tap on the phone) to comment. Comments stay pending until **Finish review** submits them as a comment, approval or request for changes. The diff stays as it was read: when new commits are pushed while you review, **2 new commits · Load** appears in its toolbar (on the phone, above the files) and the diff changes only when you choose **Load**. An approval or request for changes waits until you have loaded them, and Ramu refuses one made on an older head, so you never approve code you didn't see. On GitHub, **Viewed** on a file is your own viewed mark there: ticking it in Ramu marks it on GitHub, ticks made on GitHub show in Ramu, and a file that changed since you marked it reads as not viewed again. The phone shows the same tick beside each file. Other services keep Viewed in Ramu, on that device.
- **Guide:** an optional review guide. **Write the guide** asks an agent (the thread's model, or the writing model in **Settings → Models**) for an ordered tour: what the pull request does, the files to read closely first and why, and the mechanical changes last. Each stop opens **Files changed** at its file and line (at its file on the phone). The guide is kept on the host for the commit it was written at; after new commits it says so, and **Write again for the latest commit** writes a new one.

On the desktop, clicking a pull request link anywhere in Ramu opens it on this page. **Settings → Browser → Pull request links** can open the service instead; right-click offers the other.

A thread is linked to the pull requests it works on. Right-click the thread and choose **Pull requests…** to link or remove one. Agents use `pull_request_link` and `pull_request_unlink`. A connected deploy platform such as Vercel or Netlify ([Deploying an app](deploy.md)) reports its preview as a check.

Each pull request has one stage, shown the same everywhere: **Replies ready**, **Agent working**, **Has conflicts**, **Checks failing**, **Changes requested**, **Draft**, **Checks running**, **Waiting on review**, **Ready to merge**, **Merged** or **Closed**. A pull request waiting on people says on whom, such as "needs 1 more approval from @payments-team" or "2 conversations to resolve", read from the service's own rules.

Actions on a pull request:

- **Open thread** goes to the thread working on it. **Open in thread** starts one on its branch in a worktree.
- **Review with agent** (someone else's pull request) checks it out and asks an agent to review it without changing files. The drafted review waits for you to edit and **Post review**; asking for changes or running it again updates the draft.
- **Ready for review**, **Close** and **Reopen** (Bitbucket can't reopen a declined pull request).
- **Update branch** merges the base in. With conflicts, **Resolve conflicts** merges in the thread working on it ([Conflicts](#conflicts)).
- **Revert** (merged pull requests) opens a pull request titled “Revert “*title*”” that links back, on a new branch from the base: GitLab reverts it itself; on GitHub, Bitbucket and Azure DevOps Ramu runs `git revert` (a merge commit against its first parent, the squashed commit, or a rebase merge's commits) in a temporary worktree and pushes. A revert that conflicts with later work starts a thread on that branch with the conflicted files to finish it; a permission your token lacks is named instead.
- **Stacks.** A pull request whose base branch is the head branch of another open pull request in the same repository is built on it. Its page shows the stack (“Stack · 2 of 4”) with each layer's number, title, state and checks, top layer first; select a layer to open it. The list marks each layer with its place (“2/4”). A fork's branch can't carry a layer, a merged layer stays at the bottom while open layers still sit on it, and a base branch with no pull request of its own is named. **Rebase stack** appears when a lower layer changed or merged: in a temporary worktree each open layer is rebased onto the one below (`git rebase --onto` with its old base) and force-pushed with a lease, and a layer on a merged one moves onto that one's base and is retargeted there. The first layer that conflicts starts a thread on its branch with the conflicted files. **Merge stack** merges bottom-up: after each merge the next layer is retargeted to the branch the stack lands on, waits for its checks (required checks and the merge queue included) and merges; it stops at the first failure and says where. Each layer shows its step as it goes.
- **Merge…** offers the methods the repository allows and says what still blocks the merge. **Merge when ready…**, a merge queue and **Merge automatically once required checks pass** are offered where the service supports them.
- **Comments**, **Reply**, **Reply and resolve**, **Resolve** and **Reopen**, reactions, and editing or deleting your own comments.
- **Reviewers**, **Assignees**, **Labels** and **Milestone**, each a searchable list read from the service.
- **More actions:** take back your approval or change request, **Re-run failed checks** and **Back to draft**, where the service has them ([What each service can do](#what-each-service-can-do)).

### Review replies

- **On your own pull request,** a thread addressing review comments records an outcome for each: **Fixed** (with the commit), **No change**, **Question** or **Skip**. The **Review replies** card shows each draft beside its comment. Edit, then **Push and reply**: it pushes, posts the replies and asks reviewers to look again. If the push fails, nothing is posted.
- **On someone else's pull request,** after your review goes out, the thread that wrote it follows the pull request. When the author answers or pushes, the agent checks each thread against the new code, records **Resolved**, **Follow up**, **Question** or **Skip**, and updates its verdict. Nothing is pushed to their branch.

On GitHub several replies go out as one review; other services post them one by one. A reply is never posted twice.

### Shipping a change

Ask a thread to ship ("ship it", "get this to review", "put it live") and it carries the change to the project's finish line: it works on a branch, reviews its own diff, pushes and opens the pull request. Failing checks come back to the agent to fix, and review comments come back as one round once the reviewer has been quiet for five minutes.

Choose the finish line with **Delivery…** in the project's menu or its [Live card](deploy.md#the-live-card) menu:

| Finish line | `ramu.json` | Stops when |
| --- | --- | --- |
| **Pull request (you merge)** | `pull-request` | The pull request is open, out of draft, with passing checks |
| **Approved pull request (you merge)** | `review` | It is approved; never merges |
| **Merge pull request after checks** | `merged` | It is approved and checks pass; asks you to merge, or merges with **Merge when approved** |
| **Land on main (no PR)** | `main` | The work lands on main through the lander ([Deliver](#deliver)) |
| **Merge and deploy a preview** | `preview` | A preview build is deployed and checked |
| **Live in production** | `live` | It is deployed to production and the live address answers |

Ramu marks one finish line **Suggested** based on the repository. An agent can ask for an earlier finish line, never a later one.

A project on no Git host yet, asked to go live, gets its first release: the agent publishes it to a private repository on your account (asking first outside Full access), deploys it and saves the [live address](deploy.md#live-address-and-uptime).

What Ship may do without stopping for you:

- **Ship when a thread finishes** (off): when a thread's [goal](goals.md) is verified and its branch has new work, Ramu ships it.
- **Push after merging** (**Land on main** only): pushes main after the work lands.
- **Archive when delivered:** archives the thread and removes its worktree and branch, unless it is pinned or holds work found nowhere else.
- **Send replies that report a fix** (on): posts replies that only say what was fixed. Replies that disagree or ask wait for you.
- **Merge when approved** (off): turns on the service's auto-merge.
- **Deploy to production without asking again** (on): only the first production deploy asks.

While a shipped pull request waits on reviewers, the thread spends no turns. Once per wait, it asks up to three likely reviewers when nobody was asked, offers to re-ask a reviewer whose approval no longer stands, and after a working day drafts a reminder for you to post.

Ship runs up to 3 rounds of fixing checks and 5 review rounds by default, then asks whether to continue. Approving always asks you. A team sets limits in `ramu.json` on the default branch ([Repository settings](configuration.md#repository-settings)); Ramu reads it from the Git host's copy, so an agent can't raise its own limit. What Ship did without asking is listed under **Done for you** with **Undo** ([Learned and Done for you](needs-you.md#learned-and-done-for-you)).

### Where each delivery setting comes from

**Delivery…** has two scopes, as an editor's settings do:

- **Just me** is your choice on this host.
- **Project (ramu.json)** is what the repository's `ramu.json` sets for the whole team.

For each setting, `ramu.json` on the default branch overrides your choice, your choice applies where `ramu.json` is silent, and otherwise Ramu's default applies. **Deliver**, `thread_deliver`, the lander, agents' instructions and Ship all follow that one value. Permissions only go one way: `ramu.json` can turn them off for everyone, never on.

**Just me** opens with **Deliver does**: what happens and where it comes from, such as **Approved pull request (you merge) · Set by you**. When `ramu.json` overrides your choice, a line under it says so: *You chose Approved pull request (you merge), but the project's ramu.json sets Land on main and push, which applies.* Each setting names its source (**Set by you**, **From ramu.json** or **Default**). Thread headers, the **Ready to deliver** footer and the phone show the same words.

| Setting | Just me | Project (`ramu.json`) | What applies |
| --- | --- | --- | --- |
| Delivery mode | Through **Finish line** and **Push after merging** | `deliver.mode` | `ramu.json`, else your finish line, else a pull request. |
| Finish line | **Finish line** | `ship.finishLine` | `ramu.json`, else your choice, else Ramu's suggestion. |
| **Ship when a thread finishes**, **Send replies**, **Merge when approved**, **Deploy to production without asking again**, **Push after merging**, **Archive when delivered** | Switches | `ship.autoShip`, `ship.sendReplies`, `ship.autoMerge`, `ship.autoDeploy`, `ship.push`, `ship.archive`: `false` only | Off when `ramu.json` says `false`, else your switch. `deliver.mode` `merge` or `pr` also keeps pushing with a person. |
| Where the full suite runs | **Full suite before main** | `deliver.fullSuite` | `ramu.json`, else your choice, else this host. |
| Fix a failed delivery automatically | none | `deliver.autoFix` | `ramu.json`, else off. |
| Rounds of fixing checks, review rounds | none | `ship.maxCiFixes`, `ship.maxReviewRounds` | `ramu.json` (lower only), else 3 and 5. |
| Pre-land review | Switch | none | Your switch, on this host. |
| Checks before landing | The first Deliver asks when there are none | `deliver.checks`, else `stack.test` and `stack.build` (shown, edit the file) | `ramu.json`. |
| Deploy stages after landing | none | `deliver.after` (shown, edit the file) | `ramu.json`; production asks first unless the stage says `"approve": false`. |
| Generated and keyed files | none | `deliver.generated`, `deliver.keyed` | `ramu.json`. |

`deliver.mode` decides how work is delivered and `ship.finishLine` where it stops. A finish line before **Land on main** delivers through a pull request whatever the mode, and `"push": false` lands without pushing.

| You chose | `ramu.json` says | Deliver does |
| --- | --- | --- |
| Nothing | Nothing | Pull request · Default |
| Anything | Nothing | Your choice · Set by you |
| Anything | `deliver.mode` `pr` | Pull request, to `ship.finishLine` or your pull request line · From ramu.json |
| Anything | `deliver.mode` `merge` or `push` | That mode · From ramu.json |
| Anything | `ship.finishLine` | That line · From ramu.json |

A project with several repositories takes the most careful of what they set (pull request, then `merge`, then `push`); a repository that sets nothing adds no limit. Picking the suggested finish line counts as your choice and follows the suggestion as it changes. Changing only a switch is not a choice of finish line.

**Deliver another way** in the Deliver menu is your own choice for that thread. It may go past your setting, but never less carefully than `ramu.json` sets. An agent's `thread_deliver` with a `mode` does not change what applies; its reply says what applied and why.

#### Changing the project's settings

In **Project (ramu.json)**, picking a value or **Remove from project** shows the exact change to the file and says it is shared with your team. **Cancel** leaves the file alone. On confirm, Ramu writes `ramu.json` (or `.ramu/config.json` when that is what the repository has) in the project's own checkout, keeping your other keys, formatting and uncommitted edits. A missing file is created. A file that isn't valid JSON is left as it is, with the error. Ramu never commits or pushes it: the setting shows **Not committed yet** and applies once the default branch Ramu reads (the Git host's copy where there is one) has it. In a project with several repositories you pick which one. View-only access can't change the file.

### Deliver

**Deliver** in a thread's header takes finished work the way the project delivers ([Where each delivery setting comes from](#where-each-delivery-setting-comes-from)):

- A pull request (the default): the agent takes it to the pull request finish line, such as an approved pull request.
- `merge`: lands it on main on this host.
- `push`: lands it and pushes.

Nothing is merged or pushed unless you choose **Deliver**, ask an agent (`thread_deliver`), or the project ships every finished thread. A thread started by another thread hands its work to the starter, which delivers it, combines parts into one branch or pull request (`branches_combine`), or leaves it for you.

Each repository has one lander. A ready thread runs only the project's quick check and its own tests, then joins the line. The lander merges every waiting branch onto main in its own worktree and runs the full suite **once** for the batch:

- **Passes:** main fast-forwards (and is pushed if the project says so). Each thread's delivery card reads **Landed on main as abc1234** and the thread moves to **Done** at once, without a turn of its own to repeat the card. A thread delivered by another thread with `thread_deliver` is reported to that thread once, as **Landed on main as abc1234**, so its agent never checks for itself.
- **Fails:** the lander bisects the batch to find the branch at fault. When only some test files failed, each bisect step reruns just those files rather than the whole suite. Branches before the one at fault land (after one more full run when the bisect ran only the failing files); that branch goes back to its thread with the end of the log; the rest are retried. Every card in the batch says which thread was blamed and which check fails with it.
- **Fails only in tests:** before anything goes back, Ramu reruns just the failing test files once, in their package with the package's own runner (vitest, jest or `node --test`, read from the output, including pnpm and turbo workspace prefixes). When the output names no file, it reruns the whole command once. The retry waits for the host's load to settle (up to five minutes) and runs in the host's line for heavy commands, so it doesn't retry into the same crowd. A pass lands the work, the card says **Passed on retry: 1 flaky test**, and the test joins the project's **Flaky tests** list in its delivery settings (how often, and when last). A type error, lint or build failure is never retried, and neither is a failure across more than ten test files.
- **Main moved meanwhile:** if the batch merges cleanly and the new commits touched none of its files, only the quick check reruns; otherwise the full suite does. If the Git host's main also moved, the lander merges it in first.
- **A real conflict** goes back to the owning thread with the files. The other threads land without it.

The card of each thread in a batch says **Landing with 2 other threads** and links them.

A thread working in the project's own checkout (not a worktree) shares it with you and other threads, so Ramu keeps the commits it makes in each of its turns, read from the checkout's history. Deliver lands those commits even when the thread committed on a branch and switched the checkout back to main: that branch goes through the lander like any other, and the checkout and what it holds uncommitted stay as they are. A thread that committed nothing reads **Nothing to land**; one whose commits are already on main says so with its own commit. When Ramu can't tell which commits are the thread's (they sit on several branches, or the thread ran before Ramu kept them), the delivery stops and says why instead of landing anything. The thread's report names its own last commit, not whatever the checkout has out.

The full suite is `deliver.checks`, or the stack's `test` and `build` when there are none. When a repository has neither, a Deliver that lands on main (yours or an agent's) asks first on its card:

- **Set up checks** reads the repository's build files on main (`package.json` with its lockfile, `go.mod`, `Cargo.toml`, `pyproject.toml`, `Makefile`, `Gemfile`, its scripts) and prefers what its CI already runs (`.github/workflows`, `.gitlab-ci.yml`, `bitbucket-pipelines.yml`). A short agent step is asked only when that leaves the commands unclear. Ramu tries each command once in a clean checkout of main, taking its turn with other heavy commands, and shows the ones that pass, the ones that failed, and the change to `ramu.json` (`deliver.checks`, plus `stack.test`, `stack.build` and `stack.quickCheck` where missing). **Use these checks** commits that change on the thread's branch, so it lands with this delivery, which runs them. **Edit** changes the list first; **Cancel** goes back to the choice.
- **Deliver without checks** lands it now and asks again next time, unless you tick **Don't ask again for this project**.

Files listed in `deliver.generated` are rebuilt by their command after every batch (such as `pnpm --filter @ramu/shared rpc-results`). Files in `deliver.keyed` (translation catalogs with one key per line) keep both sides' keys on a conflict, and a key both sides added is kept once, with main's value; the card says **Kept main's translation for N keys**. A thread handed work back rejoins the line once its fixing turn ends.

`deliver.after` adds deploy stages that run once the batch lands, such as a preview deploy and then production behind an approval button ([Deploy stages after Deliver](deploy.md#deploy-stages-after-deliver)).

**Full suite before main**, in the project's delivery settings, picks where the suite runs: **On this host**, **On CI** or **Automatic**. `deliver.fullSuite` in `ramu.json` sets the same; your choice wins. Here, each command of the suite waits for room in the host's line for heavy commands and holds the line for app and browser launches too, so no Electron, Playwright or perf run starts beside it. On CI the lander pushes a temporary `ramu-land/<commit>` branch and waits up to 90 minutes for its checks. CI only verifies; the lander still moves main.

**Automatic** is CI first when the repository's CI runs on pushes to main (a GitHub workflow with a `push` trigger that takes main, or a GitLab pipeline), the landing pushes, and the stack has a quick check. The lander then runs only the suite's install commands, the quick check and the tests related to what the batch changed (`vitest run --changed` or `jest --changedSince` in each changed package; `node --test` has no such filter and is left to CI), lands, and CI runs the full suite on main. Ramu follows that run on the card. If it fails, the failing checks go to the threads that landed, and **Revert** on the card takes the landing back. Without CI on main, or without a quick check, Automatic keeps the full suite: on CI while this host is busy, here otherwise. Bitbucket and Azure DevOps commit checks aren't read yet, so their repositories keep the full suite too.

**Review before landing**, in the project's delivery settings and on a delivery card, is off by default. When it is on, a model reads the exact change about to land (the batch merged onto main, without lockfiles, generated files and translation catalogs) for security problems, regressions and missing tests. It starts with the checks and is read once they pass, so it adds no wait when they are slower. Each finding is **blocking** or a **note**: a blocking one sends the thread that changed its file back like a failed check (the others in the batch are checked again without it), and notes show on the card. It uses the **Review model** in Settings, else a model from a second signed-in provider, else the thread's own. One review reads at most about 60,000 characters of diff, so its cost stays at a few cents, and the card shows what it cost. A review that can't run doesn't stop the landing, and the same change is never reviewed twice.

**Preview landing**, on the **Ready to deliver** card, a delivery card waiting in line, or a repository's line in the **Deliver queue**, shows exactly what would land now: the threads ahead in line and this one, merged onto current main in a temporary worktree, with the combined diff, the files and their line counts, and any thread that would conflict. Nothing changes, and asking again before anything moves answers at once.

**Delivery insights**, in the project's delivery settings, show for each repository over the last 7 or 30 days: how many deliveries landed, the median and 90th-percentile time in line and in checks, why work went back (conflict, check failed, flaky test, CI outage, blocked by the review), the slowest checks and the flaky tests. They're read from the threads' delivery cards.

A CI job the Git host never ran isn't a failure. That covers a job no runner picked up (GitHub's "The job was not acquired by Runner", GitLab's runner and scheduler failures), one still queued after 15 minutes, and one the host cancelled before it started. Ramu runs CI again by itself after 1, 2, then 4 minutes, and the card says **Waiting for GitHub runners** (or GitLab's) instead of Failed. After three retries the batch goes back in line and tries again later; no thread is blamed. This works on GitHub and GitLab; Ramu doesn't read whether Bitbucket and Azure DevOps jobs started.

**Merge queues.** When the project pushes (`push` mode) and the repository's main on GitHub takes changes only through a merge queue (a branch protection rule or ruleset that requires one), Deliver doesn't push main. Instead it runs only the quick check here, pushes the thread's branch, opens a pull request to main (or reuses the open one) and adds it to the queue. When the pull request's own required checks haven't passed yet, it's set to join the queue once they do. The queue's checks are the real gate, so the full suite doesn't run here. Ramu reads the rule from GitHub and checks it again every 10 minutes, or straight away when a push names the merge queue.

The card follows the pull request in the queue, with a **Pull request** link: **In merge queue · position 3** while it waits, its checks running there, then **Merged by the queue into main as abc1234**. The thread is delivered with the commit the queue put on main. Dropped from the queue for failing checks, it goes back to the thread like a failed check, with GitHub's reason and the queue's failing logs. Dropped for a conflict, it goes back like a conflict. If GitHub never runs the queue's CI jobs, Ramu runs them again, as above. **Stop** takes the pull request out of the queue. A thread that lands in several repositories at once, and GitLab merge trains, still land and push as before. When the account can't add to the queue, the card says so and names the access it needs: write access to the repository, and a token with `repo` scope, or **Pull requests** and **Contents** write.

The header shows **Running → Verified → Delivered** and one button for the next action. When a thread finishes with work to land, a **Ready to deliver** card at the end of the conversation sums it up (files changed, checks, where it goes) with **Deliver** too. Both Deliver buttons use the project's mode; their menu offers **Land on main**, **Land on main and push** and **Open pull request** for this one delivery.

The moment you press Deliver, the **Delivering** card appears where the Ready card was, and the header says where it stands (**Delivering · 2nd in line**, **Delivering · waiting for CI**); pressing it brings the card into view. Each step reads in plain words with how long it took ("Installed dependencies and ran checks · 1m"); open a step to see its command and full output. While it runs you can:

- **Stop** it before main moves. The branch and its commits stay as they were, and **Deliver again** picks it up later. Once it has landed, **Revert** makes one revert commit on main instead (pushed when the landing was), after you confirm; work that landed after it stays.
- **Land without waiting for CI** or **Land without checks**, after a confirm that names the risk. The card, the report and the merge commit record the skip. A thread that commits after a skip gets its checks again. Merging main and resolving conflicts can't be skipped.
- **Move to front** of the line, or open the **Deliver queue** (from the card, or **Pull requests** while threads wait) to reorder or remove threads per repository.
- Open the **CI run** while it waits for CI.

When a step fails, the card shows **Fix with agent**: the thread's agent gets the failed step's output, fixes it on the branch, commits, and the delivery rejoins the line in the same card. **Retry** tries again as it is, and a failed check also offers **Land without checks**. Threads Ramu delivers by itself (when the project ships every finished thread) still go back to their agent for fixes on their own; `deliver.autoFix` in `ramu.json` does that once for every delivery. Ramu sends a system notification when a delivery lands or fails while the app is in the background.

### Agents and pull requests

Ask in a thread ("approve #42 and say thanks", "reply to Ana that it's fixed", "merge it when checks pass") and the agent uses Ramu's pull request tools, the same on all four services: `pull_request_list`, `_view`, `_threads`, `_open`, `_comment`, `_reply`, `_review`, `_resolve`, `_edit_comment`, `_react`, `_reviewers`, `_update`, `_merge`, `_state`, `_revert`, `_stack`, `_stack_rebase`, `_stack_merge` and `_rerun_checks`. Reply rounds you check first use `review_reply`, `draft_review` and `review_drafts`. A pull request is named by its link, its number, or nothing for the one linked to the thread.

Everything the agent writes is public and in your name, so:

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

1. The account its project's [identity](identities.md) may use.
2. The account chosen with **Use by default** for that server or organization. The first account saved there starts as the default.
3. The only saved account.
4. The CLI sign-in or the token in the host's environment.

When several accounts could serve a repository and none is chosen, Ramu stops and asks you to put each in its identity or choose a default, instead of picking one.

## Set up CI

**Set up CI…** in a project's menu, or its [Live card](deploy.md#the-live-card) menu, starts a thread that writes `.github/workflows/ci.yml` or `.gitlab-ci.yml` for the repository's stack:

- It reads the manifests, lockfiles, `ramu.json` ([Configuration](configuration.md)) commands and any existing CI file.
- It uses the latest stable versions of actions, images and toolchains, honouring versions the repository pins.
- The workflow runs on pull requests and pushes to the default branch, caches dependencies and reads secrets only from repository secrets.
- It opens a pull request and fixes CI until checks pass, or reports what only you can add, such as a repository secret.

**Require CI to pass before merging** makes the `CI` check required on the default branch (on GitLab, **Pipelines must succeed**). It keeps existing rules and needs admin access. Agents can't change branch protection themselves.

After a thread pushes or merges into the default branch, Ramu follows CI on that commit and wakes the thread with any failing jobs ([After a push](deploy.md#after-a-push)).

Agents can call `ci_setup` to read the repository's CI setup or write the workflow file.

## Conflicts

When a merge, rebase or pull stops on conflicts, Source Control lists the files under **Conflicts**. Opening one shows **Current**, **Incoming** and the common ancestor side by side, each with **Accept**.

- **Accept current**, **Accept incoming** or **Accept both** on one conflict, a file, or every file.
- **Resolve with AI** hands the files to a thread that edits and stages them without committing.
- **Edit in the editor** for anything else, then **Stage resolved**.

The card at the top holds the next step (**Resolve with AI**, **Stage resolved**, then **Finish merge** or **Continue rebase**) beside **Abort**.

## Commits

Source Control's **Commits** lists the branch's history: unpushed commits have an up arrow, commits to pull a down arrow. **View full commit** opens its changed files, and **Compare with** the upstream shows what the branch adds. Tick **Viewed** on a file to fold it.

## Branches and worktrees

**Settings → Git → New threads & worktrees** sets whether new threads use the current checkout or a new worktree, and how branches are named. By default every thread gets its own worktree, so threads never mix uncommitted changes. A new worktree starts from the remote's freshly fetched default branch, or the checkout's branch when offline; `ramu.json` can change this ([Repository settings](configuration.md#repository-settings)). The thread header shows its branch, or **Shared checkout**.

The branch button switches branches. Branches checked out in another worktree are listed under **In other worktrees** and can't be chosen, since Git checks out a branch in one worktree at a time.
