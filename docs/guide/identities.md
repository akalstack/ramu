# Identities and moving settings

## Identities

An **identity** groups accounts that belong together, such as Work and Personal: a Git author (name and email) and which of the host's accounts it uses. Ramu picks a repository's identity from its folder or remote, so you never switch by hand. With one account of each kind, nothing changes.

Manage them in **Settings → Identities** on the desktop or phone. One identity is the default for repositories no rule matches.

### Which identity a repository uses

- **Rules** match a folder (`~/work/**`) or a remote (`github.com/acme`, or `gitlab.acme.com/*`). The most specific rule wins.
- **Pinning** a repository (**Identity** in its menu) overrides the rules. **Follow its rules** clears the pin.
- Settings suggests rules for remote owners no rule matches yet.

With two or more identities, repositories and thread headers show a chip in the identity's color, and **Work** can filter by identity. An identity you have on several hosts is one choice there: the same name with the same Git email, or a copy made with **Copy settings from…**. Two that share only a name stay apart, with their emails beside them.

### Accounts

Every account is shared by all identities until you put it in one, using the identity chip where the account is connected (provider logins, GitHub, GitLab, Bitbucket and Azure DevOps accounts, MCP servers, connectors and browser profiles). An identity uses its own account of a kind when it has one, otherwise a shared one, never another identity's.

Some services need a separate sign-in per identity: **Add account** on an MCP server or a Jira or Linear key adds an identity's own account. Agents still see one server and never choose the account.

### What follows the repository's identity

- **Commits:** Ramu sets `GIT_AUTHOR_*` and `GIT_COMMITTER_*` to the identity's author. It never edits your Git config on its own; **Write to Git config** does that for commits made outside Ramu.
- **Provider logins:** threads start on, and fall back only to, logins the identity may use.
- **GitHub:** Ramu's calls, and agents' pushes through `GH_TOKEN`, use the identity's GitHub account unless the repository has its own.
- **GitLab, Bitbucket and Azure DevOps:** Ramu's calls for a repository use the identity's saved account of that service, or a shared one ([Several accounts](git-hosting.md#several-accounts-on-gitlab-bitbucket-or-azure-devops)).
- **MCP connectors** and **browser profiles** put in an identity reach only its repositories.

Before Ramu pushes, opens a pull request or merges, it checks the account against the repository's identity. On a mismatch it stops and asks: **Continue as ‹other›** once, or fix the account.

### Knowledge levels

With a second identity, what agents know has three levels: **Repository**, **Identity** (every repository of that identity) and **Everywhere**. Notes, skills and rules can be limited to an identity, and searching past threads stays within the thread's identity.

### Between hosts

Identities are one set per host, shared by all its repositories and projects and by every phone and desktop connected to it; no app keeps its own copy. Hosts do not sync them on their own: **Copy settings from…** with the identities group adds or updates them by id after a review that shows each difference. Otherwise they are compared across hosts by Git author email. **Continue on ‹host›** warns when the thread would run as a different author there, and asks you to confirm.

## Moving settings

**Copy settings from…** in **Settings → Ramu account** brings settings from a paired host. **Export settings** and **Import settings** use a file instead.

You choose the groups: appearance, models, agent defaults, Git and commit style, notifications, rules, identities, **Everywhere notes**, and skills and MCP servers. A review lists every change before **Copy** applies them.

Skills and MCP servers are not installed straight away: each waits under **From your other hosts** for its own review, where you add its key ([On your other hosts](connectors.md#on-your-other-hosts)). Executable paths, credentials, tokens, workspace state and device permissions never move.
