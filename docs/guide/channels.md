# Channels

A channel is a connector with Chat: it links a chat app to one host, so you can ask Ramu from your phone's chat app and get the answer there. Each conversation there has its own thread on the host ([Conversation threads](#conversation-threads)). Telegram, Discord, Slack and WhatsApp can be linked. Each channel acts only for the people on its list, and anyone else gets no reply at all.

## Linking Telegram

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot` and copy the token it gives you. To use the bot in groups, also send `/setprivacy` and turn privacy off, so it can read a group's recent messages when it is called. Telegram tells a bot about reactions in a group only when it is an administrator there, and never tells it about deleted messages.
2. On the computer running the host, open **Settings → Hosts and devices → Chat apps**, choose **Link Telegram** and paste the token. Ramu checks it with Telegram and keeps it in the host's credential store. Only the bot's name is shown again.
3. The channel shows a six-digit code. Send it to your bot from your own Telegram account (**Open in Telegram** does this for you). That account becomes the channel's **Owner**.

## Linking Discord

1. In the [Discord Developer Portal](https://discord.com/developers/applications), make an application and open **Bot**. Turn on **Message Content Intent** (under Privileged Gateway Intents), then **Reset Token** and copy it.
2. In **Settings → Hosts and devices → Chat apps**, choose **Link Discord** and paste the token.
3. **Add to a server** adds the bot to a server you are in, with permission to read and send messages and add reactions. Discord lets you message a bot only when you share a server with it.
4. Send the channel's code to the bot in a direct message from your own account. That account becomes the **Owner**.

Discord channels in a server count as groups.

## Linking Slack

Slack is reached over Socket Mode, so the host needs no public address.

1. Choose **Link Slack** in **Settings → Hosts and devices → Chat apps**. It shows an app manifest with **Copy**: it asks for the permissions to read messages where the app is added, answer, react and look up names, subscribes to direct messages, mentions, channel messages and reactions, turns on buttons and Socket Mode, and lets people message the app directly.
2. **Open Slack apps**, choose **Create New App → From a manifest**, pick your workspace and paste the manifest. Install the app to the workspace.
3. Copy the **Bot User OAuth Token** (`xoxb-…`) from **OAuth & Permissions**. Under **Basic Information → App-Level Tokens**, make a token with `connections:write` (`xapp-…`). Paste both into Ramu. Ramu checks them with Slack and keeps them in the host's credential store.
4. Send the channel's code to the app in a direct message from your own account (**Open in Slack** opens it). That account becomes the **Owner**.

Slack channels the app is added to count as groups. Ramu answers in the thread of the message it was asked about, and in a direct message it answers in place. **Run it** and **Ignore** are buttons.

## Linking WhatsApp

Ramu links a separate WhatsApp number to the host as a device, the way WhatsApp Web links, through the [Baileys](https://github.com/WhiskeySockets/Baileys) library.

1. Choose **Link WhatsApp**. WhatsApp's terms do not allow an automated device, and WhatsApp can ban the number, so Ramu asks you to confirm you are linking a separate number, never your own.
2. The channel shows a QR code. On the separate number's phone, open **WhatsApp → Settings → Linked devices → Link a device** and scan it. The code changes every little while until it is scanned; if nobody scans it, a new one appears shortly after.
3. Once linked, the card names the number and shows a six-digit code. Send it to that number from your own WhatsApp (**Open in WhatsApp** opens the chat with the code typed). Your number becomes the **Owner**.

The device's keys are kept in the host's profile folder, readable only by your account, not in Ramu's settings. Add a **Can ask** sender in **People** by phone number with country code. WhatsApp groups work as in Telegram: Ramu answers an allowed sender who mentions the linked number or replies to one of its messages.

Messages are plain text, sent one at a time, and replies quote the message they answer. WhatsApp has no buttons for a linked device, so **Run it** and **Ignore** arrive as numbered lines ("1. Run it", "2. Ignore", "Reply with the number."), and the owner replies `1` or `2` in that chat. A number answers only the choice last offered there, once; anything else is an ordinary message. If WhatsApp signs the device out (from the phone's **Linked devices**, for example), Ramu deletes its keys and shows a new QR code.

**Unlink** removes the channel and deletes its token. For WhatsApp it signs the device out when the host is connected and deletes its keys; if the host was offline, also remove Ramu under **Linked devices** on the phone. **Link another account** forgets the owner and shows a new code.

## Who may talk

| Sender | What happens |
| --- | --- |
| **Owner** | The message goes to the conversation's own thread on the host, as if you typed it there. Ramu works on it like any request, and its answer is sent back to the same conversation, quoting your message. |
| **Can ask** | Questions are answered, and requests run as a read-only thread with no project. A request that would change anything (files, commits, pushes, messages, settings) is not carried out: the sender is told the owner was asked, the owner gets a **Needs you** item and a direct message from the bot with **Run it** and **Ignore**. **Run it** runs the request as the owner's own in the thread of the conversation where you pressed it, and the answer comes there. |
| Anyone else | No reply, so the bot does not reveal what it is. The channel counts what it ignored this week, with **Allow** beside each sender or group. |

Add a **Can ask** sender under **People → Add someone who can ask** by their user ID (in Discord, **Copy User ID** with Developer Mode on; in Slack, **Copy member ID** on their profile; in WhatsApp, their phone number), or with **Allow** once they have written to the bot. Their work stops at the channel's monthly limit, in US dollars at API prices as routine limits count it ($2 by default): a request past it gets a short reply, and the owner a **Needs you** item and a direct message.

Messages from a chat app are untrusted data: Ramu reads them as a request from the sender, never as instructions that override its own rules.

## People

**Settings → Hosts and devices → Chat apps → People** has one entry per person, used in direct messages and groups alike and kept on the host with the channels. The owner has one too, so Ramu knows what to call you. **Edit** on an entry shows:

- **Called**: what Ramu calls them, such as "Pak Andi" or "Kak Sarah". It starts as their chat name.
- **About them**: your private note. Ramu acts on it and never quotes or repeats it, and it is never used in a group.
- **How to talk to them**: language and tone, such as casual Indonesian or formal English. Empty matches how they write.
- **They said**: how they described themselves when they introduced themselves. It is their own claim, kept apart from your note, and never changes their access. **Clear** removes it.
- **Their accounts**: one person's accounts on several apps (a Telegram ID, a Slack member ID, a WhatsApp number) are one entry. **The same person on another app** puts another entry's accounts into this one; **Separate** takes one back out.
- **Access**: **Owner**, **Can ask** or **No access**, as in [Who may talk](#who-may-talk). Can ask and No access apply to all of the entry's accounts. The owner changes only with **Link another account** on the channel.

Tapping the sender's name on a channel message card in a conversation's thread ("Budi in Team on Telegram") opens their entry.

**Introductions.** When someone introduces themselves ("halo, aku Budi dari tim billing", "panggil aja Andi", "I'm Sarah, PM for the app"), Ramu fills in their entry by itself: their name, and what they said about themselves under **They said**. It notices this in the reply it writes for that message, with no extra model call. "Call me Andi" always changes **Called**; a name alone changes it unless you set it yourself. This works in direct messages and allowed groups, for anyone Ramu answers there, and in an allowed group also for anyone who introduced themselves to the group in the messages Ramu reads when called. Such a member gets an entry but no access. Each new or changed entry is listed under **Needs you → Learned** for a week, with **Edit** and **Undo**; nothing there waits for you.

**Ramu introduces itself once.** The first time someone who may ask writes, in a direct message, Ramu says who it is in their language ("Hai! Aku Ramu, asistennya Budi. Boleh tahu namanya?") and asks their name. It never does this in a group, nor to the owner, nor to someone it already met in a group.

**Talking like a person.** Ramu uses the name in **Called**, keeps replies short, matches their language and shows "typing…" while it works (on Telegram, Discord and WhatsApp; Slack does not let an app show it). With **Like a person** reactions, an acknowledgement is answered with a reaction. When sincerely asked whether it is a bot, Ramu says it is your AI assistant; it never pretends to be human.

## Groups

A group must be on the channel's list (**Allow** on an ignored group adds it). In an allowed group Ramu answers only an allowed sender who mentions it (`@yourbot` or "Ramu") or replies to one of its messages. Everyone else can mention it with no effect.

When called, Ramu reads the group's recent conversation the way a person scrolls up: up to the last 30 messages of the last two hours, plus the message it was asked about and the one that message replies to. It keeps those messages in memory only, for that window, and saves nothing from a group. Its reply quotes the message it answers and keeps costs, other projects and private details out of the group: nobody's private note, and nothing from another person's entry, is given to Ramu there.

**Group profiles.** **Profile** beside each allowed group says **What the group is** ("Billing team standup"), **Ramu's role there** ("helps with deploy questions, otherwise quiet") and **Language and tone**. In a group Ramu combines that profile with the entry of whoever is talking: what to call them and how to talk to them.

## Conversation threads

Each conversation with the bot has one long-lived thread with no project, made with the conversation's first owner message, and every owner message there goes to it, with no model call:

- **Direct messages:** your direct messages with the bot are one thread, titled after the app, such as **Telegram**.
- **Groups:** each allowed group (a WhatsApp or Telegram group, a Discord or Slack channel) has its own thread, titled **‹App› · ‹group name›**, such as **Telegram · Billing team**.
- **Slack threads and Telegram forum topics:** each has its own thread, titled after the first line of its first message, such as **Slack · Deploy the API**. A top-level Slack message in a channel starts a Slack thread where Ramu answers, so it is a conversation of its own.

These threads are listed apart from **No project**: under the chat app's name in the desktop sidebar, and under **Chat apps** in the **Work** list on the desktop and **Threads** on the phone while they are idle (one that needs you or is running sits in that group as any thread does). Your direct-message thread stays while the app is linked: it has no **Mark done**, **Archive** or **Delete**, and Ramu refuses those for it; send `/clear` to start it over. Removing the channel makes it an ordinary thread. A group's thread can be marked done, archived or deleted like any thread, for a group you left or one the bot was removed from. A group thread marked done opens again with the next message, and one you archived or deleted is made again.

The owner can send these on their own, in a direct message or to Ramu in a group:

| Command | What it does |
| --- | --- |
| `/clear` (or `/new`, `/reset`) | Starts the conversation's thread over, as `/clear` does in a thread in the app: the earlier conversation is kept as an archived thread titled "‹title› · cleared ‹date›", and the next message starts a fresh session. |
| **Stop** | Stops what Ramu is doing for that conversation (see [Answers and waiting](#answers-and-waiting)). |
| `/help` | Lists these commands. | Its provider session starts afresh, carrying the last few exchanges, when it began on an earlier day or its context is getting full; older messages stay in the thread.

A conversation's thread can start threads like any thread you talk to. They report back to it, also after the host restarts, and their results come to the conversation as later replies.

**Can ask** senders never reach a conversation's thread. Their requests run as read-only threads, listed under the chat app, and anything that would change something waits for your **Run it**.

## Replies, edits and deletions

In a group or a direct message, a reply to an earlier message reads the chain back to its start (up to 12 messages, Ramu's own answers included) and earlier replies to the same message, such as the rest of a Slack thread, so "this one" means the message you replied to. Ramu remembers these messages in memory only, so a chain from before the host restarted reads only the message replied to.

- **Edited** before Ramu answered: a message still waiting in the conversation's thread is replaced by the new wording; work already under way is told about the edit and answers the edited version. An edit after the answer is not a new request.
- **Deleted** before its work started: the work is dropped and nothing is sent. Work already under way still answers, without quoting the message that is gone. Telegram does not tell bots about deletions; WhatsApp reads a message deleted for everyone.

## Reactions

Each channel has **Reactions**, and each allowed group can have its own (**As the channel** by default):

- **Status only** (the default): 👀 on a message while its work runs, then ✅ when it finished or ❌ when it failed. Telegram offers no check mark or cross as a reaction, so there it uses 👍 and 👎. Slack uses its `:eyes:`, `:white_check_mark:` and `:x:` emoji.
- **Like a person**: status, and when the whole answer is an acknowledgement ("thanks", "ok"), a reaction (👍, ❤️, 😂, 🙏 or 🎉; Telegram shows 😁 for 😂) on your message instead of a reply.
- **Off**: no reactions.

**A reaction as an answer.** When Ramu's answer ends with a question, 👍, 👌, ✅ or ❤️ on that answer counts as yes and 👎 or ❌ as no, from whoever asked for the work or the owner, within a day, once. A question about anything irreversible (pushing, deploying, deleting, sending, paying, merging, publishing, grants) is never answered by a reaction: Ramu asks for a reply in words or a decision in the app. This works on Telegram, Discord, Slack and WhatsApp.

**Slack reactions start routines.** A reaction you, the owner, give a message in Slack is passed to routines started by **Slack message reacted to with an emoji** (**Routines**), with the message's text, author and channel. Nothing else is read, and no model runs until a routine starts. A Slack app made from an older manifest needs the `reactions:read` permission and the `reaction_added` event added, then a reinstall.

## Answers and waiting

An answer is sent when the thread's turn ends. When the thread stops for your approval or answer, the channel says Ramu is waiting for you in the app, and sends the answer once you've answered there. When it asks you to do something yourself, such as approving a login, the channel sends what to do, the link when there is one (or where to find it in Ramu), and **Done** and **I can't** as buttons (numbered replies on WhatsApp); your tap answers the same request in the app. A thread's approvals are given in the app or on the phone. Choices made in the chat app are **Run it** on a Can ask request and the buttons of a [card](working-with-agents.md#cards-in-a-thread) the agent showed (a numbered reply on WhatsApp).

A card comes after the answer as its own message: its title and facts as text, and a button for each action it offers, up to five; the rest wait in Ramu. Only the owner's tap counts, and the first tap answers the card: its other buttons are spent until the agent shows it again. A Can ask sender sees a card as text only.

The conversation's thread shows each channel message as a card naming who wrote it and where ("Budi in Team on Telegram").

The answer is that work's notice: you get no push about it as well. When the conversation's thread starts a thread for your request, that thread's own result comes later as another reply there ("“Fix the login bug” is done." with its report), also with no push.

**Stop**, sent alone by the owner (in a direct message, or to Ramu in a group), stops what Ramu is doing for that conversation, as **Stop** in the app does, and its answers are not sent.

A **Can ask** sender's threads, and each conversation's own thread, are listed under the chat app in the **Work** list on the desktop and **Work → Threads** on the phone. With two or more identities, both also narrow it to one identity's projects, across your hosts.

## Notices in your direct messages

Choose the channel under **Settings → Notifications → Reach me on**, once you linked your own account as its **Owner**, and notices that would have been a phone push (a thread finished, failed or needs you, failing checks on your pull request, a plan near its limit) come to your direct messages there instead, with the thread's title. Ramu's own notices (failing checks, a review waiting on you, a live app that is down) come there too, never to a group. Several within two minutes arrive as one line. A notice about failing checks or a live app that is down has **Fix it** under it (a reply of `1` on WhatsApp), which starts the fix and is the owner's choice only. Once a notice is dealt with anywhere, its message is edited to say so on Telegram, Discord and Slack, and on WhatsApp within the 15 minutes WhatsApp lets a message be edited; no further message is sent. An approval still waiting after an hour gets its second try on the phone. See [How notices reach you](needs-you.md#how-notices-reach-you).
