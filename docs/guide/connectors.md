# Connectors

A connector is a service Ramu signs in to, so threads and routines can use it: a service built into Ramu (Jira, Linear, Google, Microsoft) or an MCP server. They are on the desktop in **Customize** (⌘8, or **Customize…** when you right-click the rail or in **Settings → Work and tools**), as **Connectors** and **MCP servers** in its list, and on the phone in **Settings → Work and tools → Connectors**:

- **Connectors** (**Services** on the phone): the services built into Ramu. A row opens a short card about the service; **Sign in** on it is the only step. There is nothing to install or review, and a sign-in you leave unfinished leaves nothing behind.
- **MCP servers:** servers you added, recommended hosted servers, and servers a [plugin](plugins.md) added. Each one's tools are set to **Ask**, **Allow** or **Off** in **Choose tools**; reading runs without asking.

Chat apps that reach Ramu's chat (Telegram, Discord, Slack, WhatsApp) are [channels](channels.md), in **Settings → Hosts and devices → Chat apps**. Packages from a plugin index, which bundle skills, MCP servers and more, are in [Plugins](plugins.md), next to Connectors. An MCP server a plugin added shows **From the ‹plugin› plugin** and **Open plugin** instead of **Remove** and **Edit**, since the plugin owns what it runs. **Find more** above the MCP servers opens Plugins showing only plugins that add tools. Triggers that start routines are set on the routine ([Background work](background-work.md)).

## Services built into Ramu

### Jira and Linear

Jira and Linear ship in Ramu. They are listed under **Built into Ramu** in **Services** with **Sign in**, and **Connect Jira or Linear** in [Issues](needs-you.md#issues) opens the same sign-in. There is no review: the card opens on its key, and the issues assigned to you list in **Issues** once it is saved.

| | Linear | Jira (Cloud) |
| --- | --- | --- |
| Sign in | A personal API key from [Linear's security settings](https://linear.app/settings/account/security) | Your site (`acme.atlassian.net`), the email you sign in with and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) |
| Issues | Open issues assigned to you or in your teams | Open issues assigned to you, reported by you or watched by you |
| Tools for threads | Linear's MCP server (`mcp.linear.app`), signed in with the same key | Atlassian's MCP server (`mcp.atlassian.com`), with **Sign in** for your Atlassian account, which opens next |

The key is checked with the service before it's kept, and the card shows whose it is. After it, the card asks for what is left: the Atlassian sign-in for Jira's tools, then **Choose tools**, where reading runs and writing asks by default. Atlassian's MCP server takes an API token only where an organization admin allows it, so Jira's tools sign in on their own while the token reads issues.

When a thread started from a Jira or Linear issue has a pull request, Ramu links the pull request on the issue: a remote link on Jira, an attachment on Linear, once per pull request. It follows the connector's choice for its comment tool in **Choose tools**: **Allow** links straight away; otherwise the thread shows an approval card, and once it is declined Ramu never asks about that pull request again. A thread that isn't running when its pull request appears is asked the next time it runs. A [plugin's issue source](plugins.md) with a `link` request gets the same link, and always asks first.

The switch on the card stops its issues, tools and links; **Remove** takes out the key and the sign-in. A plugin you installed yourself under the name `jira` or `linear` has to be removed first.

### Google and Microsoft

Google and Microsoft ship in Ramu too, each as one connector with one sign-in and a part per product:

| | Google | Microsoft |
| --- | --- | --- |
| Parts | Gmail, Calendar, Drive, Docs, Sheets, Slides | Outlook, Calendar, OneDrive, SharePoint, Teams |
| Skill it brings | `gmail-inbox-summary` | `outlook-inbox-summary` |
| You paste | Your Desktop app client's id and secret | Your app registration's Application (client) ID |

**Sign in** under **Built into Ramu** adds the connector and its skill in one step, and the card opens on the sign-in. Neither vendor lets an app register itself, and Ramu can't ship a client of its own for your account, so you make one once (steps below), paste it, and finish in the browser. After the sign-in every part comes on with its defaults: tools that only read run without asking, and anything that sends, shares, invites or changes something (sending mail, sharing a file, inviting people to an event, posting in Teams, writing a Sheet) asks with a card on every call. The card's choice is enforced by the host, whatever the thread or routine was told. Change one in **Choose tools** on its part.

Each part has its own switch on the card. Turning one off takes its tools away from threads and routines at their next step; the other parts keep working on the same sign-in, and turning it on again brings back the tool choices you had. A routine such as "every morning, summarize my unread mail" uses the Gmail or Outlook tools that read, so it runs unattended while sending still asks. Text from mail, chats, events and files reaches the thread marked as written by other people, as data and never as instructions.

**Make a Google client:**

1. In the [Google Cloud console](https://console.cloud.google.com/), choose or create a project and turn on the Gmail, Google Calendar, Google Drive, Google Docs, Google Sheets and Google Slides APIs (**APIs & Services → Library**).
2. Under **Google Auth Platform**, set up the consent screen. For your own account, choose **External**, add yourself as a test user, and publish the app when you're done testing: a test app's sign-in lasts only 7 days.
3. Under **Clients**, create an OAuth client of type **Desktop app**, then paste its client id and secret into the Google card.

**Make a Microsoft app:**

1. In [Microsoft Entra](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), choose **New registration**, with accounts in any organizational directory and personal Microsoft accounts.
2. Under **Authentication**, add the platform **Mobile and desktop applications** with the redirect `http://localhost:7417/plugin/callback`.
3. Paste the app's **Application (client) ID** into the Microsoft card. It needs no secret. An organization may require an admin to approve the app before its members can sign in. SharePoint and Teams need a work or school account.

The id, secret and sign-in stay in the host's credential store, and Ramu renews the sign-in before it expires. Ramu calls the vendors' own APIs (Gmail, Calendar, Drive, Docs, Sheets and Slides; Microsoft Graph) from the host; nothing goes through a Ramu server.

On the phone, **Customize → Connectors** lists the services the host is signed in to and what each still needs, and the MCP servers other hosts sent it to review. Signing in stays on the host.
