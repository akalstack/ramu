# Connectors

A connector is a service Ramu signs in to, so threads and routines can use it: a service built into Ramu (Jira, Linear, Google, Microsoft), one a [plugin](plugins.md) adds, or an MCP server. They are on the desktop in **Customize**, in the sidebar. The column beside the sidebar holds **Browse** (one catalogue to find and install from, [Plugins](plugins.md#customize--browse)), **Connectors**, **MCP servers** and **Skills**, each with how many it has (tabs above the page in a narrow window), and the page beside it shows the one you pick with its search and **Add** actions. On the phone they are in **More → Customize**, for the host chosen in its header:

- **Connectors:** the services built into Ramu, and under **From plugins** the ones installed plugins add, each with its plugin's trust level. A row opens a short card about the service; **Sign in** on it is the only step, and a sign-in you leave unfinished leaves nothing behind. A plugin connector's key reaches only that plugin's own servers and CLI.
- **MCP servers:** the servers Ramu manages, added by hand or [imported](#mcp-servers) from your agents' own settings, and recommended hosted servers. Each one's tools follow the thread's [access mode](providers.md#connector-tools), always run or are **Off**, as you set them in **Choose tools**. When one can't be used, the list and its details say so in place of **On for …**, with the reason and what to do: **Sign in** when a sign-in has ended or never happened, **Try again** when the service is down or this host has no way to reach it, and **Edit** when the address or key of a server you added is wrong. A sign-in is renewed by itself for as long as the service allows it.

With several hosts, the picker beside **Customize** names the one it shows and changes it for Customize alone, on the desktop and the phone: your thread and where new threads start stay as they are. It is remembered, and a link from a thread or a note opens on that one's host. Everything you add or import goes to the host it names; **Available on** puts an item on several.

On another computer, **Customize** adds, removes and switches that computer's connectors, MCP servers and plugins, with its agent logins and credential store. It takes full access with **Change settings** on that computer, over an encrypted connection (the Ramu app, HTTPS, Ramu Link or Tailscale) or from a device on that computer's own network once it lets devices there connect without encryption. A browser on the computer itself, at its own network address, counts as that computer. When a change is not allowed, Customize says which of these is missing. A sign-in page opens on the computer you are using: if it fails to load, copy its address and paste it under the server. **Sign in with your own client** (Google, Microsoft) has no address to paste, so do that one on the computer itself.

Skills are in **Skills**, next to Connectors ([Memory and learning](memory-and-learning.md)). Chat apps that reach Ramu (Telegram, Discord, Slack, WhatsApp) are [projects](channels.md), in **Settings → Hosts and devices → Chat apps**. Triggers that start routines are set on the routine ([Background work](background-work.md)).

## Services built into Ramu

### Jira and Linear

Jira and Linear ship in Ramu. They are listed under **Built into Ramu** in **Connectors** with **Sign in**, and **Connect Jira or Linear** in [Issues](needs-you.md#issues) opens the same sign-in. There is no review: the card opens on its key, and the issues assigned to you list in **Issues** once it is saved.

| | Linear | Jira (Cloud) |
| --- | --- | --- |
| Sign in | A personal API key from [Linear's security settings](https://linear.app/settings/account/security) | Your site (`acme.atlassian.net`), the email you sign in with and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) |
| Issues | Open issues assigned to you or in your teams | Open issues assigned to you, reported by you or watched by you |
| Tools for threads | Linear's MCP server (`mcp.linear.app`), signed in with the same key | Atlassian's MCP server (`mcp.atlassian.com`), with **Sign in** for your Atlassian account, which opens next |

The key is checked with the service before it's kept, and the card shows whose it is. After it, the card asks for what is left: the Atlassian sign-in for Jira's tools, then **Choose tools**, where every tool follows the thread's access mode until you change it. Atlassian's MCP server takes an API token only where an organization admin allows it, so Jira's tools sign in on their own while the token reads issues.

When a thread started from a Jira or Linear issue has a pull request, Ramu links the pull request on the issue: a remote link on Jira, an attachment on Linear, once per pull request. It follows the connector's choice for its comment tool in **Choose tools**: **Allow** links straight away, as does a thread in Full access; otherwise the thread shows an approval card, and once it is declined Ramu never asks about that pull request again. A thread that isn't running when its pull request appears is asked the next time it runs.

The switch on the card stops its issues, tools and links; **Remove** takes out the key and the sign-in.

### Google and Microsoft

Google and Microsoft ship in Ramu too, each as one connector with one sign-in and a part per product:

| | Google | Microsoft |
| --- | --- | --- |
| Parts | Gmail, Calendar, Drive, Docs, Sheets, Slides | Outlook, Calendar, OneDrive, SharePoint, Teams |
| Skill it brings | `gmail-inbox-summary` | `outlook-inbox-summary` |
| You paste | Your Desktop app client's id and secret | Your app registration's Application (client) ID |

**Sign in** under **Built into Ramu** adds the connector and its skill in one step, and the card opens on the sign-in. Neither vendor lets an app register itself, and Ramu can't ship a client of its own for your account, so you make one once (steps below), paste it, and finish in the browser. After the sign-in every part comes on, and its tools follow the thread's [access mode](providers.md#connector-tools): in **Full access** sending mail or sharing a file runs without a card, and in **Allow edits** every call asks. Set a tool to always run, or turn one such as sending **Off**, in **Choose tools** on its part. The host enforces the choice, whatever the thread or routine was told.

Each part has its own switch on the card. Turning one off takes its tools away from threads and routines at their next step; the other parts keep working on the same sign-in, and turning it on again brings back the tool choices you had. A routine such as "every morning, summarize my unread mail" uses the Gmail or Outlook tools that read, so it runs unattended in **Auto** and **Full access**; in **Allow edits**, set those tools to always run first. In **Auto**, sending is left to the agent's own review, or asks where it has none. Text from mail, chats, events and files reaches the thread marked as written by other people, as data and never as instructions.

**Make a Google client:**

1. In the [Google Cloud console](https://console.cloud.google.com/), choose or create a repository and turn on the Gmail, Google Calendar, Google Drive, Google Docs, Google Sheets and Google Slides APIs (**APIs & Services → Library**).
2. Under **Google Auth Platform**, set up the consent screen. For your own account, choose **External**, add yourself as a test user, and publish the app when you're done testing: a test app's sign-in lasts only 7 days.
3. Under **Clients**, create an OAuth client of type **Desktop app**, then paste its client id and secret into the Google card.

**Make a Microsoft app:**

1. In [Microsoft Entra](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), choose **New registration**, with accounts in any organizational directory and personal Microsoft accounts.
2. Under **Authentication**, add the platform **Mobile and desktop applications** with the redirect `http://localhost:7417/plugin/callback`.
3. Paste the app's **Application (client) ID** into the Microsoft card. It needs no secret. An organization may require an admin to approve the app before its members can sign in. SharePoint and Teams need a work or school account.

The id, secret and sign-in stay in the host's credential store, and Ramu renews the sign-in before it expires. Ramu calls the vendors' own APIs (Gmail, Calendar, Drive, Docs, Sheets and Slides; Microsoft Graph) from the host; nothing goes through a Ramu server.

On the phone, **More → Customize** does the same work with the phone's own sheets:

- **Connectors:** **Sign in** adds a service and opens it. Paste its key into a hidden field, or sign in to its account in the phone's browser. Each service and each part of a suite has a switch, and **Remove** asks first. Signing in with your own client returns to the host, so if its page doesn't load on the phone, finish it on the host.
- **MCP servers:** **Add server** takes a name and the command's full path on the host (with one row per argument) or an HTTPS address. Environment variables or headers go in hidden fields and are stored on the host as secrets. **Paste JSON config** fills the form from a block copied from a server's instructions (`mcpServers`, `servers` or one server), one server at a time. A server's sheet has its switch, **Sign in** for one that asks, **Turn on**, **Check connection** with its tools, its keys and **Remove**. **Import**, the agents and logins a server is for, and the keys it still needs work [as on the desktop](#mcp-servers). One that can't be used says why there, with **Sign in** or **Try again**, and one that came with a connector opens it with **Manage connectors**. When a sign-in page returns to the host's own address, paste the address the browser ended on and tap **Finish**.
- **Skills:** write and edit your own skills (a name, when to use it and the SKILL.md body), **Edit a copy** of an installed one, remove one, pin and restore revisions of learned ones, and search skills.sh or its popular list to install one after reading what it tells agents. **In your agents' folders** lists skills an agent already has and shares one with every provider and account.

A switch moves at once and goes back with the reason if the host refuses. Changing these needs **Change settings** and the same kind of connection as on the desktop; the phone also lists the MCP servers and skills other hosts sent this one, to review on the host.

## MCP servers

**Customize → MCP servers** is one list: the servers Ramu manages for your agents. **Add server** takes a new one. **Import** copies one your agents already have in their own settings (`~/.claude.json`, `~/.codex/config.toml`, a repository's `.mcp.json` and the others). A quiet line under the list says how many are waiting to be imported, and opens the same dialog.

**Importing.** The dialog lists each server found once, with its address or command, the files and repositories it is in, and the agents that have it. Two servers with one name and different addresses stay two. Tick one or several, then choose who uses them. Ramu keeps its own copy and gives it to the agents you choose; the original files are not changed, and later edits to them don't reach Ramu's copy. A server from your own files starts out working everywhere, one from a repository in that repository. A server marked **Imported** is already in the list. One that can't be imported says why, such as an address with a key in it or a command this host doesn't have.

**Keys.** Ramu never reads a key out of those files for you. A server that needs one says **Needs** with the name of its header or variable, and asks for the value in its details; one that signs in through the browser shows **Sign in**. A server that works without a sign-in and also offers one has **Sign in** beside **Turn on**, and you can leave it. Signing in there asks only for the access its tools that are on say they need, so turn off the ones you don't want first. Once signed in, its details say so, with **Sign in again** and **Disconnect**. It counts as on only once agents really have it. **Not needed** drops a key the server works without.

**Turning on.** Each server is turned on by itself, so you can use the others, or close its details, while one connects. When the host is slow to answer, the row says **Still waiting for** it and offers **Try again**. A turn-on whose answer was lost reads the server's real state again before it offers **Turn on**. One that could not turn on says why, with **Try again**, also right after you add or import it or sign in. A thread that is already open gets the server's tools with your next message, once nothing in it is running.

**Addresses.** An address starts with `https://`, also on your own network, and has no key in it: a key goes in a header, where it is stored as a secret. The form says what is wrong before you save. A server on the host itself that has no HTTPS address can run as a local command. When you change an address to another server, its saved keys and sign-in are removed, and its details ask you to turn it on again.

**When one doesn't work.** Its details say why and what to do:

- **A tool needs sign-in:** one of its tools works only with your account. The others keep working, and **Sign in** adds it.
- **Needs more access:** one of its tools needs more than your sign-in allows. **Sign in** asks for that as well.
- **Credentials locked:** the host's credential store is locked. Unlock it there; you don't need to sign in again.
- **Busy:** the service asked Ramu to wait.
- **Has moved:** the server sends Ramu to another address. **Use this address** takes it over; nothing is sent there before you do.
- **Not supported:** the server only speaks the older SSE connection. Ask its maker for a Streamable HTTP address.
- **Command not found**, **Did not start** or **Keeps stopping:** for a local command. On the desktop, the details also show what the command wrote last, with keys removed.

**Who uses it.** Every server, imported or added, has its agents, and under each agent with more than one login, **All logins** (which includes logins you add later) or the ones you tick. **Where it works** keeps it to repositories or chat apps. The row sums it up, such as **Claude Code (2 of 4 logins), Codex**, and all of it can be changed later in the server's details.

- A thread, routine or helper on a login you left out does not see the server at all, and a thread that moves to such a login loses it.
- A login you add to a server gets the tools the others have, each following the access mode: what one login always allows is never carried to another. With **All logins**, a login added later waits for **Turn on** in the server's details.
- Removing a login from Ramu takes it out of the choice. When that leaves nobody, the server turns off and says so instead of going to every login.
- An agent that has the same server in its own settings goes on loading its own copy there, on every login, and Ramu doesn't add a second one. The server's details say when that is so; take it out of that agent's settings to let the choice decide.

**All tools at once.** **All tools** above the list, and in a server's details, sets every tool that is on to **Follow access mode** or **Always allow**, on the desktop and the phone. Above the list it covers every server on that host, and always allowing them all asks once. It shows **Mixed** while tools differ, and **Undo** brings back what each one had. Tools you turned off stay off, with their number.

**When a server changes its tools.** Tools that stayed the same keep your choice. One the server now describes or uses differently stays on but follows the access mode, also where you chose **Always allow**, until you look at it. A new tool stays off, and one that is gone is left out. The server's details name what changed in one line, and **Review** there shows the tools as they are now and gives your choices back with **Keep my choices**. Signing in again, or changing a key, keeps your choices too. Another address, command or service account is another server and starts without them.

**Shared before.** Servers an earlier Ramu passed from one agent's settings to all of them keep working as they did, and show once in the list as **Shared before**, with **Import** and **Stop sharing**. A server you add to an agent's settings now stays with that agent until you import it. A repository's own `.mcp.json` still reaches every agent working there; importing a server from it lets you choose.

An older host shows its servers without the login choice or **Import** until Ramu is updated there.

## Suggested while a thread runs

When a skill or MCP server that isn't on would clearly help a thread, a card in the thread names it, says what it does and why, and offers **Turn on for this repository**, **Turn on everywhere** and **Not now**.

Most suggestions come from the thread's agent, which calls `tool_suggest` when it judges a tool would help and you haven't asked for one. It names the tool as `skill_find` or `plugin_search` returned it, or a recommended MCP server, never an address or a command, and gives one sentence the card shows as **Suggested by the agent: …**. Its recommended scope is the card's main button. The agent carries on without waiting, and uses `skill_install` only when you asked for the skill. Each thread takes at most three suggestions from its agent.

A service's link in your message or a tool's input, such as a page the agent fetches, suggests its recommended MCP server without asking a model: Figma designs, Linear, Notion, Sentry, Jira and Confluence (`atlassian.net`), DeepWiki, the Stripe dashboard, the Supabase dashboard and a Vercel project.

A thread shows one waiting card at a time and each tool once. A tool already added or installed, on or off, is never suggested, and neither is one you chose **Not now** for in that repository. The card turns nothing on by itself. A server is added as in **Customize → MCP servers** and asks for its sign-in on the card. A skill opens its install review with this repository or every repository chosen. The card then says **On**, or shows what failed with its buttons to try again.

Turning a tool on works on the computer running the host. Elsewhere, the phone included, the card says so and keeps **Not now**, which hides that tool's suggestions for the repository and is kept on the host. Viewer devices see the card without buttons. **Settings → Projects & threads → Suggest tools while threads run** turns the cards off, and the agent's `tool_suggest` with them. Each tool's own switch stays in **Customize**.

## All hosts at once

With several hosts, the host picker beside **Customize** starts with **All hosts**: one list of every plugin, connector, MCP server and skill on them, each once, with the hosts that have it and how they differ, such as **Sign in on MacBook**. The same name with another address, command or content is a row of its own. Keys and sign-ins stay on each host and are never compared.

Opening an item lists your hosts. **Turn on everywhere**, **Turn off everywhere**, **Edit** (a web server's name and address) and **Remove** change it on all of them; the switch and the ⋯ menu beside a host change it there only. Each host answers for itself: one that fails says why, with **Try again**, and the others keep their change. **Remove** asks once, names every host, and deletes the keys and sign-ins saved for the item there.

**Add server** gives a web address to every host you tick. **Add** beside a host gives it an item another host has: a plain public web address is added at once, and anything that runs a command, needs a key or brings files waits there for a review. A connector or plugin is set up on each host by itself.

**A host that is away** can be asked too. The change shows as **Waiting** beside the host, with **Cancel**, and a newer one for the same item takes its place. It is kept on a connected host, one linked to the host that is away if there is one, and gets there within half an hour of its return, or as soon as a desktop app is connected to both. Nothing changes there by itself:

- A new item, a plain web address too, waits under **From your other hosts** for its review.
- Turning on or off, editing and removing wait at the top of the item's page under **Asked while this host was away**, to agree to or **Keep as it is**. If the item changed there meanwhile, both versions are shown to choose between.
- What was asked for an item that host doesn't have is dropped, and so is anything nobody answered in 30 days.

A host on Ramu 1.2 or older takes only new items this way. For the rest its line says **Update Ramu on this host**.

On the phone, **All hosts** is first in the host sheet of **More → Customize** and does the same for all your paired hosts. While that list is open, the phone also hands waiting changes over between the hosts it is connected to.

## On your other hosts

A skill or MCP server can be on every host you use. **Available on** in its details (**Customize → Skills** or **MCP servers**) lists your other connected hosts and whether each has it (**Installed**, **Waiting for review there**, **Not there**). Ticking a host sends it the setup. **All your hosts** also reaches hosts you connect later, including those in your [Ramu account](account.md#your-hosts). Paired hosts work the same without an account. A wiped host that comes back under the same name counts as the one you ticked.

Tools travel through a desktop app connected to both hosts, or without one: a host offers its tools to the hosts its agents may use (**Linked hosts** in **Settings → Hosts and phones**, or `ramu hosts add`) when they change and every 30 minutes. That pairing only offers tools for review, never installs them.

What travels is the setup: an installed skill's source (or the text of one you wrote), a server's address or command, and which tools are on and which always run. Keys, sign-ins, header and variable values, folders and the logins a server is for never travel.

A skill or server for one repository goes only to hosts with a repository on the same Git remote and installs there for that repository. A repository's `stdio` server runs in that repository's folder. One whose repository has no remote, or a server for several repositories, stays on its host.

On the receiving host the item waits under **From your other hosts** at the top of its page in **Customize**, with a notice. **Review** opens the usual install review. Once installed, a server's tools are turned on as on the other host. A server that needs a header or variable opens its editor first and gets the other host's tools when you turn it on. One whose command this host lacks is added turned off, marked with the command to install. A server of the same name already there moves to the new address, keeping the secrets it still needs. **Dismiss** drops an item until a newer version is sent.

On a host with no desktop app, `ramu tools` lists what's waiting, and `ramu tools install <name>` shows the same review in the terminal, asks before installing, and takes any key without showing it. `ramu tools remove <name>` and `ramu tools dismiss <name>` handle the rest. An OAuth server asks you to sign in after it's added, or later with `ramu tools sign-in <server>`. Open the page it prints on any device, such as your phone. A host with an HTTPS address finishes on its own. Otherwise paste the address of the page the service returns to (which won't load) into the terminal, where it isn't shown.

Removing a tool offers **Also ask your other hosts to remove it**, checked when it's on other hosts. Each lists it as **Removed on ‹host›** with **Remove here** or **Keep it here**, and a host that connects later is asked then. Unticking a host in **Available on** only stops sending to it.

If a host refuses what the desktop app sends (it hasn't allowed **Change settings** for this device), a notice says which host and what to allow.

An agent can do the same: `skill_install` takes `hosts: "all"` when you ask for a skill on all your hosts, and the approval card says so. **Copy settings from…** and **Export settings** also carry Skills and MCP servers groups ([Moving settings](identities.md#moving-settings)). **Export tools** there saves only those two, to share with a colleague, who imports it with **Import settings** and reviews each tool as one from another host.

**Continue on ‹host›** lists the skills and servers the thread used that the other host lacks, with **Install there**: the servers it called and the skills its agent opened.
