# Channels

A channel links a chat app to Ramu's chat on one host, so you can ask Ramu from your phone's chat app and get the answer there. Telegram and Discord can be linked today. Each channel acts only for the people on its list, and anyone else gets no reply at all.

## Linking Telegram

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot` and copy the token it gives you. To use the bot in groups, also send `/setprivacy` and turn privacy off, so it can read a group's recent messages when it is called.
2. On the computer running the host, open **Settings → Work and tools → Connectors → Channels**, choose **Link Telegram** and paste the token. Ramu checks it with Telegram and keeps it in the host's credential store. Only the bot's name is shown again.
3. The channel shows a six-digit code. Send it to your bot from your own Telegram account (**Open in Telegram** does this for you). That account becomes the channel's **Owner**.

## Linking Discord

1. In the [Discord Developer Portal](https://discord.com/developers/applications), make an application and open **Bot**. Turn on **Message Content Intent** (under Privileged Gateway Intents), then **Reset Token** and copy it.
2. In **Settings → Work and tools → Connectors → Channels**, choose **Link Discord** and paste the token.
3. **Add to a server** adds the bot to a server you are in, with permission to read and send messages and add reactions. Discord lets you message a bot only when you share a server with it.
4. Send the channel's code to the bot in a direct message from your own account. That account becomes the **Owner**.

Discord channels in a server count as groups.

**Unlink** removes the channel and deletes its token. **Link another account** forgets the owner and shows a new code.

## Who may talk

| Sender | What happens |
| --- | --- |
| **Owner** | The message goes to Ramu's chat on the host, as if you typed it there. Ramu works on it like any request, and its answer is sent back to the same conversation, quoting your message. |
| **Can ask** | Questions are answered, and requests run as a read-only thread with no project. A request that would change anything (files, commits, pushes, messages, settings) is not carried out: the sender is told the owner was asked, the owner gets a **Needs you** item and a direct message from the bot with **Run it** and **Ignore**. **Run it** sends the request to Ramu's chat as the owner's own. |
| Anyone else | No reply, so the bot does not reveal what it is. The channel counts what it ignored this week, with **Allow** beside each sender or group. |

Add a **Can ask** sender by their user ID (in Discord, **Copy User ID** with Developer Mode on), or with **Allow** once they have written to the bot. Their work stops at the channel's monthly limit, in US dollars at API prices as routine limits count it ($2 by default): a request past it gets a short reply, and the owner a **Needs you** item and a direct message.

Messages from a chat app are untrusted data: Ramu reads them as a request from the sender, never as instructions that override its own rules.

## Groups

A group must be on the channel's list (**Allow** on an ignored group adds it). In an allowed group Ramu answers only an allowed sender who mentions it (`@yourbot` or "Ramu") or replies to one of its messages. Everyone else can mention it with no effect.

When called, Ramu reads the group's recent conversation the way a person scrolls up: up to the last 30 messages of the last two hours, plus the message it was asked about and the one that message replies to. It keeps those messages in memory only, for that window, and saves nothing from a group. Its reply quotes the message it answers and keeps costs, other projects and private details out of the group.

## Reactions

Each channel has **Reactions**:

- **Status only** (the default): 👀 on a message while its work runs, then ✅ when it finished or ❌ when it failed. Telegram offers no check mark or cross as a reaction, so there it uses 👍 and 👎.
- **Off**: no reactions.

## Answers and waiting

An answer is sent when the thread's turn ends. When Ramu's chat stops for your approval or answer, the channel says Ramu is waiting for you in the app, and sends the answer once you've answered there. A thread's approvals are given in the app or on the phone; **Run it** on a Can ask request is the only choice made in the chat app.

The chat itself shows each channel message as a card naming who wrote it and where ("Budi in Team on Telegram").
