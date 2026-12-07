# Identities and moving settings

## Identities

An **identity** groups the accounts that belong together, such as Work and Personal: a Git author (name and email), and which of this host's connected accounts it uses. Ramu picks a project's identity from its folder or remote, so you never switch by hand. With one account of each kind, nothing changes.

**Settings → Identities** lists each identity with its name, color, Git author and rules, and which identity each project uses. You put an account in an identity where that account is connected (below). **Add identity** starts one. One identity is the default for projects no rule matches. The phone's **Settings → Identities** does the same for the selected host: it edits each identity, adds the rules Ramu suggests, makes one the default, removes one (choosing where its projects go), assigns accounts and projects, and writes a project's author to its Git config.

### Which identity a project uses

- **Rules** pick it: a folder (`~/work/**`) or a remote (`github.com/acme`, or `gitlab.acme.com/*` for a whole server). The more specific rule wins: a remote owner over a whole server, a remote over a folder, and a deeper folder over a shallower one.
- **Pinning** a project from its menu (**Identity** on the desktop, **Use ‹identity› for this project** in its actions on the phone, or **Projects** in **Settings → Identities**) overrides the rules. **Follow its rules** clears the pin.
- When a project's remote owner matches no rule yet, Settings offers it as a rule under **Suggested:** beside each identity's rules.

The identity is looked up when an action runs, never stored on a thread, routine or artifact, so pinning a project takes effect everywhere at once. With two or more identities, a project's row and its threads' headers show a small chip in the identity's color, on the desktop and the phone, and the **Work** list (**Work → Threads** on the phone) can narrow it to one identity's projects across your hosts (**Identity** on the desktop, **Only ‹identity›** on the phone, where **By identity** also orders projects by identity).

### Accounts: shared unless split

Every account is for all identities until you put it in one. With two or more identities, each account shows a small identity chip where it is connected: provider logins in **Settings → Accounts and providers**, GitHub tokens and `gh` sign-ins under **Details** in **Settings → Git**, media keys under **Media** in **Settings → Accounts and providers**, MCP connectors in **Settings → Connectors and skills → MCP servers**, connectors in **Settings → Connectors and skills → Connectors**, and host browser profiles in **Settings → Browser**. The chip shows the identity's color and name, or **All**. Choosing another identity takes effect on **Save changes**. Adding another account of a kind (**Add account** for a provider, a second GitHub token, a browser profile) offers **For**, preset to the identity that has no account of that kind yet. The first account of a kind is for all identities.

An identity uses its own account of a kind when it has one, otherwise one that is for all identities, and never one put in another identity. A person with one Claude login and two identities uses it in both. Putting a second Claude login in Personal changes Claude only.

### One service, an account per identity

Some services need a separate sign-in per identity under one setup:

- **MCP connectors:** **Add account** on a server's card under **Settings → Connectors and skills → MCP servers → Advanced** adds an identity's own account on the same server, shown with that identity's chip. It gets its own sign-in or secrets, and its tools are checked and approved separately, since a work workspace can offer tools a personal one doesn't. A project of that identity uses it in place of the original. Its agent still sees one `linear` server and never chooses the account. Removing the server removes its accounts too.
- **Plugin credentials:** **Add account** beside a saved token, or **For** in the token form, keeps a value for one identity and splits the slot. That identity's projects use their own value (in the plugin's CLI, data sources and MCP servers, which get an account for that identity). The others keep the shared one.

### What follows the project's identity

- **Commits:** agents, terminals and Ramu's own Git calls in the project run with `GIT_AUTHOR_*` and `GIT_COMMITTER_*` set to the identity's Git author. Ramu never edits your Git config on its own. **Write to Git config** on a project in **Settings → Identities** sets `user.name` and `user.email` in its repositories for commits made outside Ramu.
- **Provider logins:** a new thread starts on the identity's own login, or one for every identity, and a thread at its limit moves only to another login its identity may use, never to another identity's login. A provider with no login for the identity says so when the thread starts. Abilities a thread calls on another provider use that provider's login for the same identity.
- **GitHub:** Ramu's own GitHub calls for a repository use the account put in its project's identity, unless you chose an account for that repository. Agents and terminals in the project get that account's token as `GH_TOKEN` and as Git's credential for `github.com`, so a push the agent runs itself goes out as the identity too.
- **MCP connectors and plugins** put in one identity reach only that identity's projects.
- **Browser:** an agent browsing in a project opens the browser profile put in its identity.
- **Knowledge,** below.

### The guardrail

Before Ramu pushes, opens a pull request or merges, it compares the account it is about to use (the repository's GitHub account, the thread's provider login) with the project's identity. If the account belongs to another identity, the action stops and a card opens on the desktop and the phone naming both. **Continue as ‹other›** lets the action run once within ten minutes. **Use ‹project's identity›** opens the Settings page where that kind of account is connected, so you can put the right account in place.

### Knowledge: three levels

Once a second identity exists, what agents know has a middle level:

- **Project:** that project only.
- **Identity:** every project under that identity, such as "Acme's tickets are in Linear".
- **Everywhere:** every project under every identity, such as "prefer pnpm".

Memory notes take the level the agent picks. Without one, user and feedback notes go everywhere, and reference notes saved in a project go to its identity. An identity's notes are stored in `identities/<id>/MEMORY.md` beside the project files. A skill learned from a project's thread starts at its identity's level. `session_search` across projects searches only the projects of the thread's identity. A rule can be limited to an identity: it reaches only that identity's projects, and Claude path rules are written into each of those projects' repositories instead of Claude's home folder.

### Between hosts

Identities belong to each host and reference that host's accounts. A thread runs under the identity of the host it is on. Hosts are compared by Git author email, which is the same everywhere (a host with no identities uses its Git config's `user.email`). **Continue on ‹host›** shows "This thread is you@acme.com. On home-server it would run as you@gmail.com." when they differ, and the host is used only after **Continue anyway**. When an agent starts threads on another host, the approval card carries the same warning.

## Moving settings

**Copy settings from…** in **Settings → Accounts and providers** brings settings from a paired host. **Export settings** writes them to a file and **Import settings** reads one, for a new machine with no paired host. The groups are appearance, models and abilities, agent defaults, Git and commit style, notifications, rules (those for every project, or limited to an identity), identities (their Git author, rules and which accounts they hold, matched on this host by sign-in email), **Everywhere notes** (user and feedback notes), which starts unchecked, and **Plugins**, **Skills** and **MCP servers** as their setup. Identities start unchecked when the source has only its default.

Before anything changes, a review lists every value that would change, and accounts an identity names that this host has not connected are listed as **Connect on this host**. **Copy** applies them as one batch, and a setting changed since the review stops it. **Copy** doesn't install plugins, skills or MCP servers: each waits under **From your other hosts** in **Settings → Connectors and skills → Connectors** or **Skills** for its own review on this host, where its key is added ([On your other hosts](plugins.md#on-your-other-hosts)). Executable paths, credentials, account tokens, workspace state and device permissions never move. Copying again updates identities in place, since each keeps its id.
