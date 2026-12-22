# Security model

What Ramu can reach, and how it limits that. To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What Ramu can do

Agents run with your user permissions: they can read files, edit code and run commands. Providers receive the context you send them, including attached files and unsaved editor content. Background agents and routines keep running after the window closes; stop them in Ramu.

## Agent secrets

Anything an agent reads can carry a prompt injection: a repository file, pull request, issue, web page, mail, webhook or MCP result. Ramu adds no approval cards of its own for secrets. What an agent may read, run or send follows the thread's access mode and the provider's own approval flow (Claude Code's permission modes, Codex's approval policy and sandbox, and the others'). For work on untrusted input, pick **Ask before edits** or **Auto** instead of **Full access**.

- **Agents inherit your environment.** Provider CLIs, and every shell, hook, MCP server and background command they start, get the host's environment, plus the variables set in **Settings → Permissions** and keys saved for a login. Claude Code runs without `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, because that setting forces its default permission mode. A secret an agent asks you for reaches only the command that needs it: `request_secret` gives the agent an owner-only file to read inside it.
- **Known secret values are redacted** as `[redacted]`: saved API keys, credential-like values of variables set for agents in Ramu, and `request_secret` answers. Claude Code's tool output is redacted before its model reads it (a `PostToolUse` hook), and every provider's transcript is redacted. Redaction never asks. It lives in `apps/server/src/agent/secretGuard.ts`.
- **Pages put on the web are checked.** A page published or opened to anyone is refused while it holds a card number, ID number, password, token, private key or known secret value.
- **Project hooks and MCP servers** declared in a checkout (`.claude/settings.json`, `.codex/hooks.json`, `.mcp.json`, `.codex/config.toml` and others) start with the agent, as the provider runs them. Review them before working in a checkout you don't trust.
- **Network sandboxing.** Codex runs commands without network in **Ask before edits** and **Auto**, and Cursor uses its own sandbox outside Full access. Full access runs every provider unsandboxed.

**Gaps:** in Full access nothing stops an agent from reading `.env` or sending it out. Only Claude Code's output is redacted before the model reads it, and only values Ramu knows are redacted.

## Ramu account

The account at `account.akalstack.com` is optional and grants nothing on its own. Whoever signs in to it, and whoever runs or breaks into the service, still cannot reach a host: a person approves every device and every host that asks through it, on the host itself (the dialog, or `ramu pair --approve <code>` on a headless one) or on a device already paired with it that may manage devices, after comparing the six-digit number both sides show. A device let in by another device gets no more permissions than that device holds. Another host on the account links itself for its agents only as a [host pairing](#host-pairing), approved the same way. A listed host's answer must carry that host's id, so a listing cannot point a saved computer somewhere else.

- **Stored by the service:** name, email and avatar from GitHub or Google, linked sign-ins and passkeys, per-device sessions, sealed backups (ciphertext, size, time), the backup key sealed under the recovery code, pairing messages for at most ten minutes, and each listed host's name, id and last-seen time. Identity providers' access tokens aren't kept. **Delete account** removes everything.
- **Backups are sealed on the device** with XChaCha20-Poly1305 under a random 256-bit key kept in the host's credential store (the phone's secure store on a phone). The service never gets the key. A backup holds only the portable settings export; credentials never leave the host.
- **A new device gets the key** through an X25519 exchange: both sides derive a six-digit number and a sealing key, and the key is sent sealed only after the person approves. The recovery code is 160 random bits.
- **Your hosts' addresses** never reach the service. A relayed pairing seals them to the exchange, and the device checks the host's identity on each. The host refuses a relayed message from another account before any pairing rule applies. It holds at most two account requests at once, each for five minutes, and one declined holds off the next for a minute. Every new pairing, however it happened, is announced on the host and on paired phones, with **Remove**.
- **A compromised service** could withhold or delete backups, see sign-in metadata, backup sizes and host names, and delay or drop requests. It couldn't read settings, learn a host's address, open a backup, or pair a device without the person's approval. It could list a host of its own: a device then asks to pair with it and shows a number no real host of yours shows, so approve only a number you can read on your own screen.

## Remote access

A device paired with **full access** can read workspace data, run agents and terminals, edit files and use the host's provider credentials. Pair only devices you trust.

A **viewer** can read conversations and answer approvals and questions, which can authorize the agent to act, so share it with trusted reviewers only. The host enforces the role with a method allowlist (`viewerMayInvoke` in `packages/shared/src/viewerAccess.ts`); new methods are denied to viewers by default. Disabled controls in the apps are a convenience, not the boundary.

- **Pairing:** `ramu pair` makes a single-use full-access code; `ramu pair --role viewer` a viewer code. A device can't ask for more than its code grants. Failed attempts back off exponentially per peer, counted apart from failed sign-ins.
- **Device permissions:** a full-access device also needs a permission each for computer use, the browser, terminals, changing settings and agents. New devices get the set chosen when pairing (all but Agents by default); Agents goes to one computer at a time under **Linked hosts**. Viewers get none. A device can request a missing permission; only a person at the host can allow it (**Allow** or **Allow once**). **Deny** blocks the same request from that device for 30 minutes. The server refuses unpermitted calls whatever the client shows.
- **Pairing by request:** while the host is Discoverable or has a pairing offer open, a nearby device can ask instead of typing a code. It commits to an X25519 key before the host sends its own; both derive a six-digit number and the device token, so the token never crosses the network and a relay can't match the numbers except by a one-in-a-million chance that a person must still approve. Only a person can allow it, at the host or on a device allowed to manage devices. Requests through a tunnel are refused, limited to one per address and four in total, and expire after two minutes (five for one the account relays).
- **Devices:** `ramu devices` lists them; `ramu devices revoke <id>` (or `all`) or **Remove** in **Settings → Hosts and phones** revokes at once and closes open streams.
- **Managing devices from another device:** a full-access device with the settings permission may list, rename and remove devices, make pairing codes and answer nearby requests (`DEVICE_MANAGEMENT_METHODS` in `packages/shared/src/devicePermissions.ts`). It names devices by exact id, can't remove a linked host or the host's own desktop, and can't change permissions, lifetimes, defaults or how the host is reached. Each change is shown on the host under **Changes from other devices**. A stolen device with this permission could pair a new device, as it could with a terminal on the host; set its settings permission to **Ask first** or **Blocked** to prevent that.
- **Credentials:** a device token expires after 30 days unused (`RAMU_DEVICE_TOKEN_DAYS`, or `never`) and is renewed weekly with `POST /renew`. The desktop and phone bind their token to an Ed25519 key kept in the OS credential store; from then on every connection, renewal or request needs a fresh, single-use signed proof, so a copied token is useless alone. Host pairings for agents (`ramu hosts add`) are not key-bound.
- **Browsers:** cross-origin browser access is off. `RAMU_BROWSER_ORIGINS` takes a comma-separated list of exact trusted origins, in addition to bearer authentication.
- **Network:** expose the server only on a trusted LAN or VPN, or behind authenticated HTTPS such as your own tunnel. Plain HTTP sends tokens and data unencrypted. Devices prefer the host's direct LAN address, plain HTTP included, after the host proves its identity there, and never send a token to an unproven address; on a LAN you share with people you do not trust, pick Ramu Link or a VPN in the network menu. A device never moves on its own to plain HTTP over the internet, and a phone paired over HTTPS refuses such an address. A tunnel address must be `https://`; Ramu can start Cloudflare's quick tunnel, Tailscale Funnel or ngrok with your own tool and account. Behind a tunnel, a loopback request is limited by the visitor address the tunnel reports (`CF-Connecting-IP` behind Ramu Link or a quick tunnel, otherwise the last `X-Forwarded-For` entry); those headers are ignored from other addresses. The tunnel provider terminates HTTPS and can read whatever isn't [sealed](#sealed-connections). The mobile app doesn't pin certificates.
- **Dev servers on the phone:** **Open on this phone** asks the host for a forward, only from a full-access phone with the browser permission. The forward is a separate listener on a fresh port, accepting only that phone's address and a cookie set by a one-time address, and reaching only the requested http port on loopback (never Ramu's own). Phones connected through a tunnel get none. It closes with its viewer, after 30 minutes, or when the device is revoked or demoted; a phone holds at most three. It is plain HTTP, so use a trusted network.
- **Ramu Link:** a host's tunnel is bound to a secret only that host holds, so another sign-in to the same account cannot fetch the tunnel and receive its traffic. Such a sign-in can still release the address, which takes the link offline and gives it a new name. The relay's operator and Cloudflare can read what isn't [sealed](#sealed-connections), as with any tunnel.

## Sealed connections

The desktop and phone apps encrypt their connection to the host's own key, inside whatever carries it (Ramu Link, another tunnel, your network). Whoever terminates HTTPS on the way sees only ciphertext: not the device token, the pairing code or the traffic, and a changed, replayed or reordered message ends the connection. Each connection uses fresh keys (X25519, HKDF, XChaCha20-Poly1305).

- A device gets the host's key from the pairing link or QR code, or from the answer to a request to pair, which the six-digit number covers. A device paired before this learns it the next time it reaches the host on your own network or VPN, never through a tunnel, and renews its token then. A code typed by hand over a tunnel gives no key: pair with the link, or connect once on your network.
- A device that holds a key never falls back to an unsealed connection, and never swaps the key it holds.
- **Require end-to-end encryption from outside** (under **Reachable from**, off by default) makes the host refuse unsealed pairing, renewal and connections that arrive through a tunnel. Turn it on once your apps are updated.
- **Not covered:** a browser, whose page arrives through the same tunnel; audio and video attachments and downloads of attachments, which load by URL; webhooks and OAuth callbacks from other services; and connections from the `ramu` command line or from another host.
- **Links into the apps** (`ramu://…` and web links) only open a screen or fill a form. Pairing needs a tap and says a link filled it in, a clone shows the address it would clone from, and nothing is sent to an agent on its own.
- **Live Activities through Ramu Link:** a host without its own Apple key (`RAMU_APNS_*`) hands Live Activity pushes to Ramu Link, which holds the app's key. The host signs in with its Ramu account, limited to 60 pushes a minute per account. A push carries the activity token, counts, state, language and times, never thread titles or text. Link builds every field Apple receives, so a host can only update or end Ramu's own activity. Tokens are kept in `mobile-live-activities.json`, readable only by the user, and dropped when the phone is revoked.
- **Webhook routines:** the address holds a random 24-byte token that only full-access devices can read. Requests must match the routine's signature (HMAC-SHA256, Vercel's HMAC-SHA1, Netlify's HS256 token or GitLab's token header, compared in constant time), are limited to 256 KB and 30 a minute per address, and are logged. The agent gets the prompt plus chosen fields, fenced as untrusted data. A `gh` call gets the secret through a private temporary file, never its arguments.

See [Headless server](guide/remote-hosts.md) for running a host.

**Continue on another host** is a person's action from an owner device; viewers, paired hosts and agents can't call it, for a thread or a chat. The redacted conversation leaves the host and can quote code; the checkout's files don't. The target host uses its own default model and access when it lacks the chosen ones.

Any process running as your OS user can reach the host's local socket with owner access. `ramu thread` commands are trusted like you: labelled with `--as` and defaulting to **Allow edits**, but not a security boundary. `ramu -p`, `ramu mcp serve` and `ramu acp` use the same socket and default to Allow edits.

### Host pairing

A person can let host A's agents use host B: the switch for that direction under **Linked hosts** in **Settings → Hosts and phones**, on A or on a full-access device A allows **settings changes** (agents and linked hosts can't), `ramu hosts add <address> <code>` with a code from `ramu pair` on B, or through a shared Ramu account. B must grant **Agents** first, or let the device doing it manage B's devices. Each direction is linked on its own, and how much access A's threads get on B is set only on B. A pairs as a `host` device that B limits to `hostThreads.start`, `status`, `message`, `stop`, `projects`, `models`, `resources`, `part`, `compare`, `comment`, `checkpoint` and `hostTools.offer`, over calls-only sockets. It holds no device permissions and gets no events, so it can't read files, paths, Git, terminals, settings, the browser or other threads. A person at A approves each start outside Full access; nobody at B does, so:

- **Access ceiling.** Threads a pairing starts default to **Allow edits**, and never more than the asking thread on A. Raising it warns that a compromised host could run commands here.
- **`projects`** returns each project's id, name, aliases, description and Git author email, plus this host's platform and architecture; never folders, hostnames or hardware.
- **`resources`** returns this host's memory, CPU and room for agents, naming only threads that pairing started.
- **`models`** returns each provider's models and efforts, never accounts or errors. B resolves the model itself and falls back to its default.
- **`status`** returns the latest reply, tool call count and latest tool summary (redacted, 200 characters) of threads that pairing started, never tool input or output. `stop` interrupts only those threads. Reports reach A labelled as not from the person.
- **`checkpoint`** sends a thread's redacted conversation and private ref to linked hosts. A host keeps it only for a project with the same remote, and uses it only when the person chooses **Continue on**.
- **`part`**, **`compare`** and **`comment`** work only on threads that pairing started: branch, commit, check state, a diff of named shared files (at most 30,000 characters), which files two threads can't merge (`git merge-tree`, no checkout touched), and one pull request comment, which waits for a person here unless the thread has Full access.
- **Limits.** Four levels of agent-started threads, and a loop guard per pairing: more than 32 threads or 40 messages in 10 minutes, or the same brief or message a third time within an hour, is refused. It resets when the host restarts.
- **Labels.** A thread shows this host's name for the pairing; the other host's own names are context only.
- **Revocation** stops new calls at once. Threads already started keep running until stopped here.
- **Tokens** are in the OS credential store on A and hashed on B. Plain HTTP needs `--private-network`. Without an unlocked credential store, `ramu hosts add` fails instead of storing plain text.
- **`hostTools.offer`** carries the setup of A's shared tools (sources, commits, server addresses), never keys. B keeps them as items to review; nothing installs until a person here does it. Refused when **Agents** is off.
- **Agents permission.** A device granted **Agents** may pair its computer here with a one-time, one-minute code that only becomes a host pairing, ending with the grant.
- **Through the Ramu account.** With **Let hosts on my Ramu account ask to link** on (default, changed only here), a host on the same account may ask; a person approves it here or on a paired device, after comparing the code, and it gets **Allow edits** with every limit above. It uses the same key exchange, bound to the host kind, so the service can't turn it into a device pairing. With the setting off it is refused. Turning it off keeps existing links.

**Test devices** give agents fixed operations, not a shell: fixed programs with checked arguments, app files inside the thread's workspace, logs filtered to the app with secrets removed, and one thread per device.

## Autonomy policy

One table in `packages/shared/src/autonomy.ts` decides, for every Ramu tool, whether a call runs by itself, runs with **Undo**, or waits for the person. Every provider's approval gate (`apps/server/src/agent/toolApprovals.ts`) and **Settings → Permissions → What agents do by themselves** read it. A tool not in the table asks.

| Tier | What it covers |
| --- | --- |
| **By itself** | Questions, goals and the advisor; starting, messaging and finishing threads; the project's own dev, test and build commands in the thread's checkout in Auto and Full access; the thread's test device; localhost and public browsing; artifacts; memory; `files_backup` and `files_trash`; writing in the thread's own [scratchpad](guide/working-with-agents.md#scratchpad) and `scratchpad_list`; `storage_status`, and `storage_free` for safe items of the thread's own or followed threads; rerunning checks; `routine_run_now`; lookups. |
| **By itself, with Undo** | Creating and changing routines (one Ramu noticed itself starts paused); settings other than access, security and accounts; catalog skill installs; `project_create` and `project_add`. |
| **Ask** | Messages and comments to people, including reviewers and every write on someone else's pull request; merges; public publishing; deleting remote or lasting data (`routine_delete`, `skill_remove`, comment deletes); computer use of the person's apps (outside Full access, and always for helper threads); sign-ins, `sudo`, secrets; any call with `force`. |

- **Handlers still check.** A tier only decides whether the provider's card is needed. `storage_free` removes only measured items inside Ramu's folders and asks before touching unsaved work; production deploys and background commands ask outside Full access; the browser asks before sign-ins and downloads; skill installs show their files first.
- **Only Ramu's own server gets this.** The table, and Auto's trust in Ramu's tools, apply to the servers Ramu registered for the thread (`ramu`, and `shared_mcp` for connectors), never to a name (`apps/server/src/agent/ownServers.ts`). Claude Code reports which server serves a tool and where it was defined; Codex names the server exactly. OpenCode and Antigravity give only a tool name, so a call asks when another loaded server's name also fits it. Cursor has no approvals to answer. Ramu never adds a configured server called `ramu`, `shared_mcp` or either followed by `_` to a thread, and **Customize** says why; a provider may still load one from its own configuration, where it asks like any other server. Claude's `built_in` mark on a server grants nothing in Ramu.
- **Per project,** a group can be set to ask, or lose its Undo. What always asks can't be loosened (`cleanOverrides`), and only the person can change it.
- **Undo activity** is kept on the host (200 entries) under **Done by agents lately**.
- **Orchestrators** never answer the **Ask** tier for the person.
- **Loop guard:** threads can start threads four levels deep. `apps/server/src/background/loopGuard.ts` refuses only a runaway: more than 32 starts or 40 messages from one thread or paired host in 10 minutes, or the same brief or message a third time within an hour.

## MCP servers

- **Importing copies names and addresses, never values.** `connectors/mcp/declared.ts` reads the servers in agents' own files, masks anything that could be a key before it leaves the host, and names the headers and variables a server needs. An address or command that seems to hold a key can't be imported. The person enters the values, which go to the credential store and are never shown again. The original files are only read.
- **The host enforces who uses a server.** `connectors/mcp/policy.ts` checks the agent, the login and the place each time a session's servers are built and again on every tool call, for threads, routines and helpers of every provider. A login that wasn't chosen doesn't see the server. Removing a login never widens the choice: a server left with nobody turns off.
- **Approvals don't spread.** Importing a server approves nothing. A login added to one gets its tools on **Ask**, whatever another login may run without asking.
- **Not covered:** a server in an agent's own settings is loaded by that agent, outside Ramu's choice and approval cards, and a repository's `.mcp.json` reaches every agent working there until it is imported. The server's details name the agents this is true for.

## Outward actions

Sending mail or messages, commenting, pushing, publishing, paying and deleting reach others and often can't be undone. Their approval card shows what it does, where it goes, every recipient and the exact content, with **Full request** for the raw call (content past 20,000 characters is marked clipped on the card only). Ramu reads the action with fixed rules (`packages/shared/src/outwardActions.ts`) from MCP connector calls, any tool call Claude asks about, and `git push`, `gh pr`/`gh issue comment`, `gh release create`, `npm publish` and `rm -r` in commands.

- **The action check** compares the action with the thread, without a model: a recipient, channel or place the person never named, a payment amount they never gave, a delete target outside the thread's folder or never named, a push to a default branch they never asked for, or more than 20 recipients. Each finding shows on the card in words. It reads only the person's own messages, so text a prompt injection planted can't vouch for itself. It flags; it doesn't prove an action safe.
- **Pull request writes know whose pull request it is** (`apps/server/src/background/pullRequestWrites.ts`, `packages/shared/src/pullRequestRoles.ts`). Outside Full access every write waits for the person; in Full access it posts at once, on anyone's pull request. Approving your own pull request, or pushing to someone else's through a reply round, is refused. A repeated write within 30 minutes is reported instead of posted twice.
- **The outgoing data check** scans every string a call sends for card numbers (Luhn-valid), government ID numbers (NIK, NPWP, US SSN, passport, KTP), passwords, tokens, API keys and private keys. Values are masked on the card and in records. When such a call asks, **Allow once** needs **I checked it and want to send this data** ticked, and no lasting choice is offered.
- **Always allow this destination** saves the exact kind, place and recipients for every provider on this host. A different destination asks again, and a call carrying sensitive data is never allowed by it. Saved approvals are listed in Settings with **Remove**.
- **Keep working while waiting:** with **Keep working while asking questions** on, an MCP call needing approval returns to the agent saying nothing was sent; it runs only after the person allows it, through the same checks. Stopping the thread cancels it.

## Chat apps

- **Who may talk:** a channel acts only for its **Owner**, linked with a one-time code, and for **Can ask** senders, whose requests run as read-only threads within the channel's monthly limit. Anyone else gets no reply. Channels and people change only on the host. Bot tokens are in the credential store; WhatsApp's keys in a user-only folder.
- **Messages are data:** everything from a chat app reaches the agent marked as untrusted data from that sender.
- **Introductions grant nothing:** what someone says about themselves is stored as **They said**, apart from the owner's note, and changes only how Ramu addresses them. Access changes only in Settings. Each such change is listed under **Needs you → Learned** with **Undo**.
- **Private notes stay private:** the owner's note on a person is given to the agent only in that person's direct messages, never repeated. Group prompts contain no one's notes.
- **Honesty:** Ramu never denies being an AI when sincerely asked; it says it is the owner's assistant.

## Deploys

- **Identities and moving settings:** an identity holds only references to accounts already on its host. Paired devices edit identities only with the settings permission. **Copy**, **Export** and **Import settings** carry only portable settings, never executable paths, credentials, tokens, workspace state or device permissions.
- **Connector sign-ins:** Jira, Linear, Google and Microsoft credentials are entered only on the host, kept in its credential store and checked before saving. Google and Microsoft use OAuth with PKCE through your own client, returning to a loopback listener on port 7417 opened just for that sign-in.
- **Production deploys** ask outside Full access, with **Allow production deploys in this thread** as the widest choice.

## CI

- **Push watches** hand a failing check's redacted log tail to the thread as external feedback, with an instruction not to follow commands in it.

## Isolated content

- **Theme preview** runs bundled Monaco on its own `ramu-theme:` origin. It can't read workspace files, call the native bridge or reach the parent window.
- **Artifacts** (Pages and Docs) run on a separate `ramu-content:` origin with a restrictive content policy and no host API. See [Artifacts](guide/artifacts.md).
- **Artifact capabilities:** a page reaches records, AI, photos, notifications, a project folder or a thread only through messages the host checks: the page declared the capability, the person allowed it, and it is within limits (10,000 records and 20 MB per page, daily model and notification budgets, bounded runs). Pages never receive credentials or other pages' data. Model inputs from records and tools are passed as data. Deleting records needs **Allow** in Ramu's own toolbar, and a run's record changes can be undone together. A folder grant is read-only and confined after resolving links. Readable Ramu data is limited to token totals, thread titles and states and pull request summaries, each allowed separately. Photos are stored without location metadata.
- **Mail and calendar in pages** go through the Google and Microsoft connectors' read-only tools, only for pages that declared them and only for accounts the person allowed. A search returns at most 50 headers and 300-character snippets; full text (up to 20,000 characters) only for one message by id. Pages can't send, change or delete mail or events. These reads are refused through share links and public pages, and such a page can't be published. Ramu caches neither.
- **Page refresh** runs at most once a minute, only while on screen, and refuses model calls.
- **Docs** are drawn on the host into HTML with no script, network or capability, and exported by the host's offline preview browser. `artifact_show` reads only `.html` or `.md` files inside the thread's folder.
- **Share links** are unguessable tokens for devices already paired with the host. Viewers may open them and, if allowed, add records or edit that one artifact. Links expire after 30 days unless renewed and can be revoked.
- **Pages open to anyone** run on their own loopback listener and tunnel, sharing no origin, port or cookie with Ramu. It answers only `GET /` and `HEAD` with the exported page under a strict policy (`sandbox allow-scripts`, `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, `no-store`). Only pages declaring no capability can be opened. Tailscale Funnel and fixed ngrok domains are refused.
- **Publishing:** pages with records or AI can't be published. A static deploy sends only the exported HTML to the person's chosen platform.
- **Artifact runs:** web search sends only the query, to DuckDuckGo. MCP connectors are offered only when the person allowed that server for that page, and each call is confirmed in Ramu's toolbar unless the person let that server's read-only tools run without asking. Unattended runs load the page offline on the host, reading only its own records.
