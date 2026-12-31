# Architecture

Ramu is a pnpm workspace. The desktop app is a thin Electron shell around a workspace **server** that owns every agent, terminal, Git operation and database. The same server runs headless (see [headless server](../guide/remote-hosts.md)).

```
apps/web (React UI) ──► apps/desktop (Electron main + preload) ──► @ramu/client-runtime ──► apps/server
                                                                   (Unix socket, or WebSocket + bearer token)
```

The UI never touches the filesystem, Git or providers directly. It calls named methods and the server runs them.

Two words mean something else in code than in what a person reads. A **project** in the app is a long conversation with Ramu that starts threads; code calls it a chat (`isInAppChat`, `chats.*`). A **repository** in the app is a code folder on a host; code, stored data, API methods, `ramu.json` and link parameters (`project=`) call it a project. Those names stay, so older apps, hosts and scripts keep working. New copy uses the app's words, and so do the agents' tools (`repository_list`, `thread_start`'s `repository`, `project_start` for a conversation). Their old names, inputs and scope values (`project_list`, `project`) still work when called but are not listed: `packages/shared/src/toolNames.ts` maps them before a call is checked, asked about or run, and never gives an old name a new meaning.

In product copy, a conversation and its work is a **thread**, whoever started it: a person, Ramu itself, a routine or another agent. In code a thread is a `Task` (`tasks.*` and `threads.*` methods) and the agent conversation in it is a session (`agent.*`, `sessionId`). The phone's thread routes say `chat` (`/chat/[id]`).

## Packages

| Package | Role |
| --- | --- |
| `apps/server` | Workspace service and `ramu` CLI. Agents, providers, files, Git, terminals, routines, SQLite. Must not import Electron or `apps/desktop`. |
| `apps/desktop` | Electron windows, menus, native dialogs, the preload bridge, update checks, packaging. Reaches the server through `@ramu/client-runtime`. |
| `apps/web` | React workspace UI and Monaco editor, rendered in the desktop app. |
| `apps/mobile` | Expo phone app that pairs with a server over the network ([README](../../apps/mobile/README.md)). Its web build is [Ramu in a browser](../security-model.md#ramu-in-a-browser), static files at an address of their own; files ending in `.web.ts` hold what a browser does differently. |
| `apps/link` | Ramu Link relay, a Cloudflare Worker that gives signed-in hosts a tunnel address ([README](../../apps/link/README.md)). |
| `apps/site` | The getramu.dev website (Astro). |
| `packages/shared` | Domain types, the API method table, and pure helpers used by every app, some grouped into folders such as `chat/`, `review/`, `search/`, `workspace/` and `providers/` (import as `@ramu/shared/<module>` or `@ramu/shared/<folder>/<module>`). |
| `packages/contracts` | Wire protocol: versions, capabilities, request encoding. |
| `packages/client-runtime` | Node client for a server: Unix socket or authenticated WebSocket, reconnects, limits. |
| `scripts/smoke/` | The desktop startup smoke test, the check of Ramu in a browser against a real host (`pnpm test:browser-page`), and the install smokes for the Linux `.deb` and the Windows setup program. |
| `scripts/release/` | Packaging and release tooling. |

The optional Ramu account is a separate service (`account.akalstack.com`, not in this repository). Clients reach it through the shapes in `packages/shared/src/account.ts`.

## Calling the server

Every call is a method in the table in `packages/shared/src/api.ts`, for example `'providers.signIn'(provider, accountId?)`.

1. **Declare** the method and its types in `packages/shared/src/api.ts` (types live in `packages/shared/src/types/` by domain).
2. **Implement** it in a handler group under `apps/server/src/ipc/handlers/` (`agent`, `git`, `files`, `reviews`, `terminals`, `memory`, `settings`, `providers`, and so on). Handlers receive a shared `HandlerContext` (`ipc/types.ts`) instead of reaching for globals.
3. **Register:** `ipc/registry.ts` merges the groups. A duplicate method name throws at startup.
4. **Dispatch:** `ipc/dispatcher.ts` validates input, runs the handler, and notifies the workspace of changes.
5. **Call it** from the UI through `apps/web/src/ipc.ts`.
6. **Results are checked.** `packages/shared/src/rpcResults.generated.ts` holds the shape of every method's declared result, made from `RamuMethods`. It is not committed: install, typecheck, test, build and Metro write it, and `pnpm --filter @ramu/shared rpc-results` writes it on demand, such as after changing a result type while a dev server runs. Every client checks a host's answer against it in `RuntimeSocket.invoke`, so a host that answers in a shape the app does not know fails with the method and the field named. Extra fields a newer host adds pass. Under tests the dispatcher checks every handler's answer the same way. A test whose stub returns partial objects sets `RAMU_RESULT_CHECKS=0`.

Use the keyed locks in `ipc/helpers.ts` (`lockSession`, `gitExclusive`, `lockCheckouts`) when a handler must not interleave with another on the same thread or repository.

## Transport

A paired host is reached over one authenticated WebSocket per host (`RuntimeSocket`, pooled in `hostSocket.ts` for the Node client and `socketTransport.ts` on the phone). It carries every call and event; the local service speaks the same protocol over its Unix socket. HTTP remains only for `POST /pair`, `POST /renew`, `GET /health` and `GET /session`, which happen before a socket can authenticate. `packages/contracts` defines the frames: `invoke` (with an optional `operationKey`), `subscribe`, `ack` and `ping`, answered by `ready`, `result`, `error` and `event`.

- **Versions:** clients send `PROTOCOL_VERSION` in `x-ramu-protocol`. A host answers `426` to any other version. A client meeting an older host keeps the socket for `OLDER_HOST_METHODS` alone so the host can still be updated (`protocolMatch` in `packages/contracts`).
- **Subscriptions:** clients subscribe by channel and resource. Agent events stream in full only for the thread on screen; state, questions, permissions, queue and goal events arrive for all threads. Clients that ask for `later` get large pictures and long tool output as references, read with `agent.picture` and `agent.toolText`.
- **Opening a thread:** `agent.page` gives a thread's newest turns, or what changed since the position a client kept with its rows (`packages/shared/src/transcriptPage.ts`). A rewind, a restored database or too many changes give a fresh page. Turns above it are read as the reader reaches, searches or jumps to them; requests still open and helpers at work come with the page, however old. The phone saves the page of the threads opened last, one file each, in its private storage; the desktop window saves other hosts' in its local storage, under the host. Both are bounded, go with the thread or the host, and save nothing on a view-only device. The desktop reads the threads listed in sight ahead, one at a time while the window is idle, and the phone starts its read at the tap; both go on from the position they hold. A host without `agent.page` is read with `agent.changes`.
- **Every host's lists:** `tasks.overview` gives the projects, threads and sessions that Needs you and the sidebar count, with a key. Asked again with that key, a host whose lists still read the same answers with the key alone.
- **Recovery:** `agent.changes(sessionId, cursor, knownLastSeq)` resumes a transcript from a per-row revision counter (a snapshot for no cursor or a rewind; large catch-ups come in bounded parts). `TerminalService.snapshot(id, since)` fetches a missed terminal gap. A client that sends `x-ramu-resume` gets its events replayed for 45 seconds after a drop; otherwise it re-reads what it shows, and the host is `synchronizing` until that ends (`packages/shared/src/connection.ts`).
- **Lost answers:** only the mutations in `RECOVERABLE_MUTATIONS` (creating and starting threads, sending messages) are retried, under one operation key so the host answers a repeat with the first result. Any other mutation whose answer was lost is reported as possibly done, never retried.
- **Large messages:** one message holds up to `MAX_REQUEST_BYTES`. A larger call or answer goes as `part` frames, put together again by the other side (`SocketParts`), when both say they read them; without that, the call or answer fails alone and the connection stays. Read a file's bytes with `files.chunk` or `attachments.chunk`, or stream video and audio from `files.stream`, rather than return a whole file.
- **Quick actions:** list actions (done, archive, pin, rename, answer) apply at once through `changeThread` (desktop) or `changeChat` (phone), both built on `packages/shared/src/chat/pendingChanges.ts`, and roll back with **Retry** on refusal.
- **Flow control:** terminal output is acknowledged per chunk by clients that opt in (`flow: true`); the host holds output past a 1,000,000-character window.
- **Discovery:** a discoverable host advertises only its name, a random identifier, protocol version and port over mDNS (`_ramu._tcp`). Finding a host grants nothing.

## Hosts and windows

The desktop has one shell renderer for every paired host. `HostSelectionProvider` selects a host and destination. `WorkspaceProvider` lazily mounts a `HostWorkspace` store per connected host. Cross-host rows read those stores (`work/hostThreads.tsx`), the **Threads** list shows the open threads of the store on screen, and `useWorkspace()` returns that store. The main process owns connection lifecycle and delivers host-tagged events; `workspace/hostEvents.ts` routes them to listeners and coalesces work for hidden stores. Terminal output uses bounded, cursor-aware buffers.

`invokeOn(host, method, ...args)` in `apps/web/src/ipc.ts` routes explicit host calls through `apps/desktop/src/main/hostInvoke.ts` (known, connected host, server-only allowlist). Native menus, dialogs, the clipboard and device lifecycle stay local. Query keys are `['ipc', hostId, method, ...]`. Content state lives under `host:<hostId>:`. `apps/desktop/src/main/deviceState.ts` owns device-wide UI choices.

### Integrated browser

The server's browser broker resolves a runtime per turn: the attached local desktop's browser over its event stream when one is ready and the engine is Automatic, otherwise host-managed Chromium (prepared on first use; Stop browser in Settings closes it until the next tab).

- **Isolation:** tool arguments cannot choose another thread, run or desktop. The backend and profile are frozen with the provider connection. A disconnect or run stop settles pending work without replaying a mutation. Remote execution has no implicit bridge to the viewing desktop's localhost or sign-ins.
- **Viewing:** paired owner devices view the host browser through the existing host connection, like terminals. A private CDP compositor feed keeps only the newest bounded JPEG per tab, shared across viewers. No CDP endpoint or page JavaScript authority reaches clients, and viewer-role devices cannot control it.
- **Desktop browser:** Electron owns sandboxed, context-isolated guest contents, the non-secret profile catalog, partitions, native input and sign-in windows. Fixed isolated-world scripts read the DOM and act on elements. There is no general evaluation or debugging endpoint. Website data never enters host preferences.

User-facing behavior is in the [browser guide](../guide/browser-and-computer.md#browser).

## Server layout (`apps/server/src`)

| Folder | Contents |
| --- | --- |
| `agent/` | Thread lifecycle, one collaborator per concern: session store and registry, recorder, message dispatcher, goals, provider wait, user requests (questions, permissions, elicitation), fallback router, advisor (a read-only review thread on another model), the provider's own sub-agents, stream pump, restart recovery. Each owns its state and sees the rest through a narrow `*Host` interface. `agent.ts` is the thin `AgentService` façade that wires them together. |
| `providers/` | Provider plumbing and the `ProviderAdapter` interface (`adapter.ts`) with one adapter per provider in `adapters/`: binary lookup, account environment, sign-in checks, login arguments and update plans. Also usage and usage-limit detection and `fakeAgent.ts` for simulated runs. |
| `workspace/` | Repositories, files, Git, isolation checkouts, terminals (PTY), editorconfig, discard previews, forge adapters in `forge/`, and the platform-agnostic deploy loop in `deploy/` ([Forges and platforms](#forges-and-platforms)). |
| `review/` | Recorded diffs, review state and stats, undo and restore with conflict checks. |
| `memory/` | Shared memory notes, memory files, learning. |
| `remote/` | Pairing, devices, network listener and socket, presence announcements, mobile push, host folder browsing. |
| `background/` | Routines, threads started by agents, people and terminals, here or on another host (`threads.ts`, `remoteThreads.ts`), pull request and issue indexes, activity, keep-awake, app update checks, notices and Resources. |
| `browser/` | Host browser broker and scoped provider tools; no Electron imports. |
| `computer/` | Computer-use sessions and control leases. |
| `testDevice/` | iOS Simulators and Android emulators as computer-use backends, with their lifecycle and agent tools. |
| `interactive/` | Artifacts (Pages and Docs): compile, bundle, store, export and publish. |
| `recording/` | Short video recordings of a thread's test device or browser tab for its agent. |
| `connectors/mcp/` | MCP connectors: management, policy, external gateway, SQLite metadata, isolated HTTP/stdio clients. |
| `credentials/` | OS-backed credential storage shared by integrations; only opaque references go in ordinary storage. |
| `settings/` | Host preferences and model sets. |
| `identities/` | Identities and which one each project acts as. |
| `rules/` | User-written rules and their delivery to providers. |
| `connectors/` | What Ramu signs in to: the built-in Jira and Linear (`trackers.ts`) and Google and Microsoft (`suites/`), MCP connectors (`mcp/`) and channels to chat apps (`channels/`). The tools suggested while a thread runs (the agent's `tool_suggest` and the link rule in `packages/shared/src/toolSuggestions.ts`) are added through the same services. |
| `hosting/` | GitHub Pages publishing for artifacts. |
| `account/` | This host's side of the optional Ramu account: sign-in, sealed backups, Your hosts. |
| `ipc/` | Dispatcher, handler groups, shared context, schemas. |

`index.ts` is the service entry point, `cli.ts` the CLI, `db.ts` the database, and `build.ts` the build fingerprint that detects a stale running service.

Everything the service does shares one thread, and SQLite calls block it, so work done often reads only the events it needs through the event-kind index (`sessionStore.ts`). Long reads run on a small pool of worker threads, each with its own read-only connection (`agent/readPool.ts`, `agent/readWorker.ts`): transcript reads for clients through `SessionStore.readAside`, and the cost report, activity and the conversation for a side question through `SessionStore.readPooled`. Both sides run the same code, `agent/readQueries.ts`. Finished turns are kept apart in `turn_costs`, which triggers on `agent_events` fill, so cost and activity never read transcripts. Rows written during a read have already been announced to clients, so they are taken into the answer before it is given, and an answer from before a rewind is read again on the service's thread. Anything that removes a session's rows while keeping the session must count it in `rewinds`. If the workers cannot answer, the service reads for itself.

Writes stay cheap on that thread too. Events are saved in short held transactions (`agent/eventWrites.ts`). A tool's large input or output (32 KB of text or more) is saved as a short form: every small field as it was and long strings cut, so every query, index and trigger on `agent_events` works unchanged. The whole event goes to `ramu-bodies.db` beside the profile, written by a worker thread (`agent/eventBodies.ts`). Every statement that names `agent_events` gives rows back whole, from what the service still holds or from that file, so clients and the rest of the service never see a short form. Only `EventWrites.read` reads rows as stored. A held transaction waits briefly for the bodies its rows name, so another connection never finds a row before its body. Code that deletes or moves a session's rows also drops or moves their bodies. Provider processes (Claude Code, Codex, ACP runtimes) are started on a worker thread that reads their output the moment it is written (`agent/spawnWorker.ts`), so a provider never waits while the service records and sends what came before.

Host preferences and model sets live in `userData/settings.json` through `settings/settingsStore.ts`. SQLite keeps operational state. `workspace/projectConfig.ts` reads bounded repository configuration without executing commands or widening permissions. See [Configuration files](../guide/configuration.md). The schema is one script in `db.ts`, stamped with a version from 2000 up. A new profile runs it, an existing one upgrades in place through `MIGRATIONS`, and a profile from a newer build is refused untouched ([Compatibility](code-style.md#compatibility)). A profile from the last 1.x release is copied beside itself and converted once by `v1Profile.ts` straight to the current version; it and the helpers it calls (`interactive/v1Artifacts.ts`, `packages/shared/src/v1Settings.ts`) are the only code that reads 1.x tables and settings names. An older profile is refused.

### MCP connectors

- **Policy:** `packages/shared/src/mcp.ts` defines connections and account-sharing grants, and `packages/shared/src/mcpUse.ts` the choice of agents, logins and place. `connectors/mcp/policy.ts` binds a grant to one host, connection, account, project scope and configuration revision; another address, command or service account ends it. What each tool said of itself when the person accepted it is kept as a digest in a row of its own (`mcp-connector-reviews:v1`), and so are the tools turned off (`mcp-connector-tools-off:v1`), because the policy row refuses fields it does not know, also in earlier versions. With the digests, a tool that changed follows the access mode until it is reviewed while the others keep their choice.
- **Import:** `connectors/mcp/declared.ts` lists the servers in agents' own files and projects (read by `agent/projectSetup.ts`) and makes connections from them. `connectors/mcp/duplicates.ts` keeps a session from getting a server twice: an agent that loads its own copy isn't given Ramu's. Servers earlier releases shared with every agent are recorded once at the first start after the update.
- **Gateway:** `connectors/mcp/gateway.ts` owns one upstream session per thread and connection. External tools never enter Ramu's trusted `ToolRegistry`; `connectors/mcp/sessionTools.ts` serves a thread's approved tools under the `shared_mcp` server name. Every call asks through the thread's permission card and records its outcome before dispatch; a transport failure is recorded as unknown and never replayed. Helper and review threads get no external tools.
  - **Time:** connecting and listing have 60 seconds each. A call has 60 seconds of silence, started again by each progress message, and 15 minutes in all; waiting for the person counts toward neither. `callQueue.ts` runs up to four tools marked `readOnlyHint` side by side per connection and every other call alone. The hint decides order only, never whether a call may run.
  - **Tool lists:** a checked list is used again for 60 seconds, so a tool a server changes without saying so (`tools/list_changed`) is noticed within that time. Every new reading is compared with the accepted tools. A new connection, an unknown tool and an approval that took longer read it again before anything is sent.
  - **Dropped connections:** before a call is sent, a lost connection or an ended session is made again once. After that nothing is repeated.
  - **A thread's tools:** `ExternalSessionTools.list` reads a thread's servers side by side and leaves out one that takes longer than 25 seconds. Agents read their tools once, so `outdated` tells `SessionProcess.refreshProviderTools` to start the idle agent again on the same session before the next message when tools were turned on or off, or a server it went without answers again.
  - **Failures:** `errors.ts` turns every failure into a kind of `McpProblemKind` with a few checked details, never the server's text. The one exception is the address a server moved to, shown in Customize for the person to judge and never followed.
- **Transports:** `stdio.ts` spawns without a shell, with an environment allowlist (local commands run with the host user's access, which is disclosed before setup). What a command last wrote to its error output is kept in memory, credentials removed, for whoever may change servers (`mcpConnectors.output`); a command that ended three times in five minutes is left alone until those are over. `http.ts` uses exact-origin requests, no automatic redirects, bounded bodies and vetted DNS; private addresses are denied unless allowed per definition.
- **Credentials and OAuth:** secrets are write-only and stored in the host credential store under a fresh reference; `oauth.ts` runs the MCP SDK flow with a single-use loopback callback. One refresh serves every session of a sign-in; a renewed token the store does not take is held in memory until it does, and a locked store is never reported as a sign-in that ended. A saved credential stays with its address's origin: a new origin starts without it. Only the host owner can change connections or credentials; paired clients read status.

`credentials/store.ts` uses [`@napi-rs/keyring`](https://github.com/Brooooooklyn/keyring-node) without Electron imports. Linux requires Secret Service; locked or unavailable storage fails with a sanitized error. Removing a connection deletes only Ramu-owned credentials and never logs out a CLI.

### Plugins

Plugins are data, never code inside Ramu (`apps/server/src/plugins/`, model in `packages/shared/src/plugins.ts`). These decisions shape them:

- **One index, signed.** Ramu installs only from Ramu's index (`RAMU_PLUGIN_INDEX`), in Claude Code's marketplace format, so a Claude Code plugin installs as it is and Ramu's fields live under `extensions["dev.getramu"]`. `catalog.ts` clones it shallowly with a safe Git configuration (`source.ts`) and refuses a HEAD not signed by a key it trusts: `indexKeys.ts` starts from the list built into Ramu and follows the signed lists in the index ([Signing keys](signing-keys.md)). A plugin in another repository must be pinned to a commit signed by the key in its entry. Trust (official, verified, community, development) comes from where the entry points and whether it was reviewed, never from the plugin itself. A Claude Code plugin always has the lowest trust; its label is its origin (`packages/shared/src/pluginOrigin.ts`), which the host reads from its marketplace's real source and which grants nothing.
- **Parts go where they always live.** `PluginService` writes connectors through `ConnectorService` (the same definition shape as Ramu's built-in ones, so one sign-in UI and one credential path), skills into Skills, and MCP servers into MCP servers, each tagged with its plugin. `reaches(partId, projectId)` keeps a plugin's parts out of projects it is turned off in, so per-project use never copies or removes anything. Existing `connectors:v1` records keep working, because a built-in connector's record is unchanged.
- **Permissions are computed, not declared.** `permissionsOf` derives what the screen shows from the contents (domains, read-only commands, secrets, servers), and `permissionDiff` compares two versions. An update that widens them always waits for the person. Only official plugins may update by themselves, and only when nothing widens.
- **CLIs run, but not as shell strings.** `platform_cli` (`cli.ts`) runs a plugin's declared binaries with an argument array; only the declared read prefixes run without asking. A connector's key reaches that process's environment only, with a private `HOME`.

## Web layout (`apps/web/src`)

| Folder | Contents |
| --- | --- |
| `views/` and `views/agent/` | Editor, diff, file, terminal and thread views. `views/agent/` holds the thread transcript split into `components/`, `hooks/` and `lib/`. |
| `chat/` | Thread chrome shared across views: activity, find, goal bar, questions, notifications. |
| `composer/` | Message composer, suggestions, attachments, drafts, the offline outbox. |
| `models/` | Model and reasoning pickers, provider icons and setup. |
| `ramu/` | Cards of the threads agents start (work cards and requests across projects). |
| `work/` | The Threads overview, the Issues page and cross-host thread rows. |
| `routines/` | Routine list and editor, triggers and steps. |
| `pages/` | Artifacts (Pages and Docs): viewer, editor, publishing. |
| `settings/` | The Settings page and its sections, in the order and groups of `packages/shared/src/settingsMenu.ts`; provider cards, login and account rows. |
| `connectors/` | The sidebar's Customize place (`CustomizePage.tsx`): Browse, and its list of Connectors, MCP servers and Skills with their counts, each one's page, and the links that open them (`openToolSettings.tsx`); and channels. |
| `git/` | Git controls, review chips and diffs, commit dialogs. |
| `changes/` | The review tab for a thread's recorded changes. |
| `workspace/` | Layout, panes, terminals, project switching, paired hosts. |
| `navigation/` | The one sidebar (`AppSidebar.tsx`: the header, the place rows and More, then the threads) with the hosts footer (`HostsFooter.tsx`), the list a place draws in place of the threads (`SectionLayout.tsx`), and back and forward. |
| `sidebar/` | **Threads**' thread list (the host's threads by state) with its filter bar, and the file tree and Search panels of the thread panel's Files tab, the Changes tab's Git parts and the tree column beside a file or change, each in its own subfolder. |
| `needs-you/` | The Needs you page (Needs you and Learned), across every connected host. |
| `liveView/` | Float: the live view card and the window above other apps. |
| `palette/` | The command palette, ⌘K search across hosts and their sources (see [UI development](ui.md#command-palette)). |
| `editor/` | Monaco setup and editor buffers. |
| `lib/` | Small framework-free helpers and hooks. |
| `components/` | Shared UI primitives (`components/ui` is shadcn-based). |

## Providers

Threads run through provider adapters selected per thread (`AgentSettings.provider`). Provider-specific setup behavior (executable and `RAMU_*_BIN` variable, account profiles, sign-in detection, login and update) is a `ProviderAdapter` in `apps/server/src/providers/adapters/`. `providers.ts` and `providerBinaries.ts` keep the shared spawning, caching and parsing. To add a provider, add an adapter, register it in `adapters/index.ts`, and add its id to `AgentProvider` in `packages/shared`. How it chats is an `AgentRunner` (`agent/agentRunner.ts`) listed in `providers/runners.ts`; use the provider's own SDK where it has one, or `createAcpRunner` for an ACP runtime. Features the provider has natively (`NativeFeatures` on the adapter) replace Ramu's own where they can serve Ramu's flow. An adapter may also define `skillsLaunch`, which points the provider at Ramu's per-scope managed-skill export for one thread (a Claude plugin, an OpenCode `skills` entry, or `linkDirs` for Codex, Grok Build and Antigravity, which scan a fixed folder in the thread's working directory and get git-excluded symlinks from `memory/skillLinks.ts`; see [learning](../guide/memory-and-learning.md)). `providers/fakeAgent.ts` implements the same events, permission requests and transcript paths without model usage; the desktop smoke test uses it.

Logins: a provider's login belongs to its own runtime. Ramu reaches a provider only through that runtime or its documented protocol (Claude Agent SDK, `codex app-server`, `opencode serve`, the Grok Build SDK, Antigravity ACP). It never reads a provider's token file to call the provider's private services, and never presents its own calls as the provider's app. Plan usage comes only from the runtime: Claude and Codex report it, Antigravity's own `agy usage --json` reports it per model group (`providers/antigravityUsage.ts`, run with a private home holding a copy of that login's sign-in), and for OpenCode and Grok Build Ramu learns a limit from the runtime's limit notice (`usageOnlyAtLimit` in `packages/shared/src/usage/presentation.ts`). An Antigravity limit notice stays only until the next quota read works. `apps/server/test/providerBoundary.test.ts` fails on code that borrows a login. Ramu's own OAuth clients (MCP servers, connectors) are not provider logins.

Accounts: when a thread reaches a usage limit, it moves on only to an enabled login of the same provider that runs on an API key (provider terms bar working around a subscription's limits), then to the next model in the fallback order. The host keeps the subscription login a thread used on each provider (`thread-logins:<session>` in `app_state`, inherited from the thread that started it), and a fallback back to that provider takes only it or an API-key login. A row of that order may name a login (`FallbackStep.accountId`), under the same rule; once a provider's rows name logins, only listed ones are taken. A person can still pick any login themselves. Turn an account off in Settings to remove it from the rotation.

Background commands: Ramu's own `background_terminal_launch` tools give every provider host-owned commands that outlive a turn, with output, waits and **Stop**. A provider's native background shell has its own owner and lifetime, and `NativeFeatures.terminals` stays off for a provider that runs commands in its own shell even when the client offers ACP terminals.

## Forges and platforms

Outside services stay out of callers, IPC and the UI. They live on the server, take their tokens from `credentials/`, and report in shared types so the desktop and the phone never depend on one service's API.

- **Forges** (GitHub, GitLab, Bitbucket, Azure DevOps): `ForgeAdapter` in `workspace/forge/adapter.ts`, one file per forge, registered with `registerForgeAdapter` (GitHub registers in `githubAdapter.ts`, so the modules its adapter calls don't import it back). The server is bundled into one scope, where an import cycle can leave a module-level value built from an import as `undefined`; `scripts/check-bundle-order.mjs` checks the built files for that. Repositories, pull requests, issues, checks and reviews go through it. `commitChecks` reads the checks on one commit, which is also where hosting platforms connected to a repository report their deploys, so the push follow in `background/pullRequestWatches.ts` works for any platform without platform code.
- **Lists in parts:** `forge.allPullRequestsPart` and `issues.listPart` answer with what has arrived and how to ask for the rest, from one read any number of clients follow (`background/partialRead.ts`). `packages/shared/src/listParts.ts` follows them on both apps and asks a host without them for the whole list. A request to a service takes about half a second, so ask for what a page needs at the same time, and show the first answer without waiting for the slowest. Small changes are laid over what was read (`shownWrites.ts`), never written into it.
- **Lists across hosts:** `packages/shared/src/cursorPager.ts` merges each host's pages by time and id for Load more; a host answers with rows and a `next` place (`issues.page` reads its trackers the same way, one cursor each). A new list that keeps growing uses it instead of a larger `limit`.
- **Hosting platforms** are not Ramu code: agents deploy with the platform's own CLI in their shell or its MCP server.
- **Production deploys** are recognised from the action by `packages/shared/src/deployActions.ts` (a shell command or an MCP tool call), and every path applies the same rule through `UserRequests`: `sessionRecorder.ts` marks a provider's permission request for a production deploy (no saved rule, at most Allow in this thread), and the MCP connector gateway sends a deploy tool through `approveProductionDeploy` even when it is set to Allow, which asks outside Full access.

### Adding a platform

Teach `packages/shared/src/deployActions.ts` the platform CLI's preview and production commands, and its MCP server's deploy tools if their names don't say deploy. When the platform has a hosted MCP server, add it to the recommended servers in `packages/shared/src/mcpCatalog.ts`. Then add the platform to [Deploying an app](../guide/deploy.md), and say in the pull request which live deploys you ran.

## Testing

- `pnpm check:changed` (also `pnpm check:quick`): the check to run while working and before handing over. It covers this branch's changes: format and lint of the changed files, types, [knip](https://knip.dev) (`knip.json`, unused files, exports and dependencies), duplicate catalog keys, and the test files that name a changed file or, failing that, the nearest file that uses it. `--compact` prints only failures and the summary, and a run on exactly what passed last ends at once.
- `pnpm check [paths]`: format, lint and types only, for the whole project or the paths given.
- `pnpm test [files or folders]`: every test, or those. It keeps which test files passed with every project file each one read (`scripts/checks/test-cache.mjs`), and leaves them out while none of that, the installed packages or the settings changed. A test that starts a program in the project, or does something else that cannot be followed, runs every time. `--no-cache` runs all of them, as CI does.
- `pnpm check:all`: everything a merge and a release need: the checks above for the whole project, every test, the release-script tests, the builds and the checks of what they built. `--part code`, `tests` or `build` runs one part.
- CI runs the same steps for pull requests and for `main`, each part on its own computer: the code checks once on Linux, every test on Linux in three parts (`pnpm test --shard 1/3`), the builds with the desktop smoke test on Linux, and the installer on Windows. For now macOS is left out of these, since its computers at GitHub are few and wait for hours; the same tests, the desktop smoke test and the performance check run there once a day on `main`, and with Linux and Windows when you run the workflow by hand (see `systems` in `.github/workflows/ci.yml`, which also says how to turn macOS back on). A pull request that changes only documents skips the tests and builds, and one that changes only the phone app, the site or tests skips the desktop builds (`scripts/checks/ci-scope.mjs`); `main` always runs everything. A branch without a pull request is checked only when you run the workflow by hand.
- Before merging a change to the desktop app, the server or the web app, run what only macOS checks on a Mac: `pnpm build`, `pnpm test:desktop-smoke` and `pnpm perf:check`, on the branch with `main` merged in and with nothing else heavy running, and say so in the pull request. Changes that go in together may be checked once, on their combination. A change to something macOS does its own way (windows, the keychain, the launch agent, paths, watching files) also runs its tests there. A release needs one full run by hand on its commit, macOS included.
- These commands run their steps side by side, as many as the computer's cores and free memory allow; `RAMU_CHECK_SLOTS` sets the number. What they remember is in `node_modules/.cache` and goes when the tools, their settings or the installed packages change.
- Types are checked by the native TypeScript 7 compiler (`typescript7` in `package.json`). TypeScript 6 stays for the tools that read code through its API: ESLint, knip, Astro's checker for the site, and the scripts that build from types. ESLint (`eslint.config.mjs`) does the linting except one rule, a component declared inside another's render, which Oxlint checks (`.oxlintrc.json`) because it took ESLint most of its time.
- `pnpm test:desktop-smoke`: the one desktop startup check, with simulated providers and an isolated profile. Run it after `pnpm build` (under `xvfb-run` on Linux). CI also runs it against packaged builds ([Packaging](packaging.md#test-a-packaged-build)).
- `pnpm perf:check`: the one performance check, after `pnpm build` on macOS. See [Performance budgets](#performance-budgets).
- Server tests are in `apps/server/test`, mirroring `src` by file name.
- Provider install, login and update flows only run against live providers; validate changes there with the real CLIs.

### Performance budgets

[`scripts/perf/budgets.json`](../../scripts/perf/budgets.json) holds what Ramu must stay within on a 16 GB Mac:

- idle CPU under 2% for the desktop app and its service together, read without the check's own timers and calls;
- under 1.5 GB resident memory for both with five threads open;
- a thread opens (click to transcript painted) in under 100 ms at the 95th percentile, and one of some 5,000 events opened for the first time in under 130 ms;
- while three threads stream, a key press reaches the screen in under 50 ms at the 95th percentile, and no task in the window runs over 100 ms;
- the service writes little to disk, both idle and while one thread streams (`idleWritesMbPerHour`, `streamWritesMbPerHour`), counted the way macOS counts for its disk-writes reports.

`pnpm perf:check` starts the built app on a throwaway profile with the test agent streaming (`RAMU_FAKE_AGENT=1`, no model usage) and opens two very long conversations and reads five loads in some two minutes: idle, one thread streaming, a phone-like socket client following it, three streaming while it types in the composer, and five streaming while it switches threads. It fails when a reading passes its budget by more than the file's `checkHeadroom` factor twice in a row, and writes every reading to `output/perf/check.json`. It ends with `pnpm perf:switching`: another three minutes in which the window goes between projects, threads, the panel's tabs and two hosts (40 switches of host, judged by their median and 95th percentile), with 190 threads, long conversations and open panels, once with the services at rest and once with them stopped for 400 ms at each click, so a wait for the service shows as one. Last, a very long thread of the other host is opened over a slow link, gone back to, and kept on screen while the connection drops: there the calls and bytes have a budget, not the time. CI runs it on macOS after the desktop smoke test, once a day and in runs started by hand; on a Mac it is run before a change to the desktop app, the server or the web app merges.

The top-level limits in `scripts/perf/budgets.json` remain the real target on a physical Mac. When `CI=true` (or `PERF_RUNNER=ci`), `pnpm perf:check` uses the file's looser `ci` limits instead, which catch large regressions on slower virtualized runners without tripping on their noise (`PERF_RUNNER=local` forces the local limits). Every run prints each measured value beside both the local and CI limits so drift stays visible in the logs.

`node scripts/perf/perf.mjs --long`, after `pnpm build`, squeezes days of use into some ten minutes: it opens 30 worktree threads, three of them very long, switches between them 500 times, opens Files, Changes and other pages, and then goes through a few hundred rounds of ordinary use (open a thread, Find, Files, Changes, terminal, workspace, a browser tab, Settings) while a reply is being written. After each block of rounds it reads what is still held after a forced garbage collection: memory, page elements and nodes off the page that something still holds, listeners, timers, observers, cached reads, and the memory of every process. It also reads the longest time each action held the window up and the idle processor use afterwards, and fails above the `long…` and `growth…` limits in the same file. Memory, element and listener counts hold on a busy machine. Run it for changes to what stays mounted, cached or subscribed. CI does not run it.

`pnpm perf:growth` is its short form: four blocks of nine rounds in ten threads, judged only by what the last block still held beyond the second (the first opens each thing once, which stays for the next time). It takes about four minutes after `pnpm build`; run it on a Mac for a change to what stays mounted, cached or subscribed, and before a release.

`pnpm perf:aged`, after `pnpm build`, is the window a person leaves open while work goes on: 260 threads on two hosts, four of them writing 100 pieces a second in turns of thousands of steps, one project with a conversation of 20,000 events and half the threads. The window goes everywhere twice and then switches between threads of one project, threads in the sidebar, projects, a project and a thread of another, threads at work, and hosts. It prints how long each kind took and judges them together, with what the window's code holds and gains and how busy the window is at rest, against the `aged…` limits. Add `--profile <folder>` for a processor profile of each part. It takes some three minutes on a quiet Mac; run it for a change to how a transcript is read, kept or drawn.

`pnpm perf:writes`, after `pnpm build`, reads only the disk writes, in about a minute. Run it for a change to what the service saves, how often, or how it reads long lists.

For a fuller reading, `node scripts/perf/perf.mjs --baseline --visible --calm 120` reads each load for 30 to 60 seconds with the window on screen, after waiting up to two minutes for the host to go quiet. `--profile` also saves a CPU profile of the window, the main process and the service for each load, to open in Chrome DevTools' Performance panel; profiling slows the app, so read budgets from a run without it. Run one measurement at a time: other work on the host is part of what it reads.

`node scripts/perf/perf.mjs --startup 10` reads startup instead: it starts the built app ten times on a running service and reports, from Chromium's own startup trace, when the page opened, first painted and was ready, and how long its code ran. Do not time startup with a debugger or Playwright attached; V8 then parses the scripts again and the start reads far slower than it is.

`pnpm perf:service`, after the service is built, starts the service alone with 190 made-up threads and 6,650 saved reviews, lets three threads work, and fails when it answered nobody for longer than its budget, or when an answer was too large for a window. Run it for a change to what the service reads for lists, how often, or what it starts. It takes about a minute.

`node scripts/load/switching.mjs` without `--check` adds a round with three threads at work and prints every kind of step: how long until its content was painted, how much of that the window itself worked, how long it stood empty and whether anything moved. `--desktop <checkout> --label before` reads another build, `--profile <folder>` keeps CPU profiles, and `--far` takes only the steps over the slow link and names their largest answers.

To see what the desktop window costs while nobody touches it, `node scripts/load/energy.mjs` (after `pnpm build`) reads the processor time of the window, the GPU process, the main process and the service: at rest, with threads at work on screen, behind another one and on a second host, and during a turn of thousands of steps. `--soak 60` records the memory of the window and both hosts for an hour instead. The top of the file lists its options. It has no budget, since a busy computer changes the numbers.

To see what many threads cost, `node scripts/load/many-threads.mjs --threads 150 --waiting 50` (after `pnpm --filter @ramu/server build`) starts the service alone on a throwaway profile with that many long threads, of which some wait for the checks of a pull request on a GitHub it answers itself. With one window and one phone connected it reports processor time, pauses, GitHub calls and what each client read, at rest and while a thread works, then times the main lists. `--profile <folder>` keeps CPU profiles, and `--server` reads another build for a before and after. `--desktop .` opens the built desktop app on that service instead, and times opening it, threads opened for the first time and gone back to, folding the thread list, and the Pull requests and Needs you pages, first at rest and then while threads work, with the window's long tasks and memory and the service's pauses; add `--projects 25` and the sizes of `perf:service` for a busy host. It has no budget: it is for comparing two builds on one machine.

The service's log says when it answered nobody for a while. "The service paused" is its own work: the line names the calls then running, and what held it (a database statement, starting a program, garbage collection). "The computer kept the service waiting" is a pause in which it used little processor time itself.
