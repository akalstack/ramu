# Remote hosts

A **host** is a computer that runs Ramu's workspace server: your agents, terminals, Git and history live there. The desktop app runs one for you. Another computer, a server or your phone can connect to it, and one desktop can connect to many hosts. Read [Security](../security-model.md#remote-access) before opening a host to the network.

## Connect a phone

Select **Connect a phone** in the [hosts footer](needs-you.md#hosts-footer)'s list at the foot of the sidebar (or in the command palette; the last step of a new host's setup has **Pair your phone**). The window shows a large QR code with the one-time pairing code and when a new one replaces it. Scan the QR code with the phone's own camera: it opens Ramu with the code filled in, or the App Store or Google Play first, and then Ramu. Beside the code, **Full access** or **View only** picks what the device may do (view only reads threads and answers requests). With **Full access**, **It can also use** lists **Computer use**, **Browser**, **Terminals** and **Change settings**, each with a checkbox: clear what the device shouldn't use before it pairs. Your choice is kept for the next device, and a device can ask for what it lacks later. **Copy link** and **Copy code** copy the pairing link to send to your phone and the code to type. Pasting the link into either field of a pairing form, the address or the code, fills in both, on the phone's **Enter manually** and in **Add a host** on a computer. The phone then pairs, or asks you to review first, just as when it scans the QR code; on a computer, **Pair** finishes it. A code pasted with spaces, dashes or in lowercase works too. On the phone, **Paste link or code** under **Enter manually** pastes whichever you copied. With **Discoverable on this network** on, the window also says you can pick this host under **Nearby hosts** on the phone. If other devices can't reach this host yet, **Allow devices on this network** does it in one step. The code works once and a new one replaces it every 10 minutes while it's on screen. The window says which device paired as soon as it does. The link behind the code goes to getramu.dev with the host's address and code after `#`, which a browser never sends to the site.

To connect from anywhere instead, sign in to the same [Ramu account](account.md#your-hosts) on both devices.

## From the desktop app

**Settings → Hosts and phones** is one page, in the order you set a host up. **Reachable from** and **Devices on your Ramu account** show when Settings is on the host this window runs on; on another host they are set on that host. **Connect a device** and **Devices** show for another host too when this computer may [manage its devices](#manage-devices-from-another-device).

**Reachable from** is one choice:

- **This computer:** only this computer uses the host. Paired devices can't connect.
- **This network:** phones and computers on your network or VPN connect once paired, [encrypted to the host itself](#encrypted-end-to-end). An older app there isn't encrypted until you update it, so Ramu asks first.
- **Anywhere:** the same, plus [Ramu Link](#ramu-link), so paired devices connect from any network. From outside your network the host takes Ramu's apps and linked hosts only [encrypted to the host itself](#encrypted-end-to-end). Ramu Link needs the [Ramu account](account.md) on this host. When it is signed out, full, paused or missing `cloudflared`, the line under the choice says why, with **Sign in**, the install command or the other ways to reach the host.

When a device has more than one working address for a host, **Automatic** prefers its local network, then VPN, then Ramu Link. It checks again when the phone's network changes or the desktop's network interfaces change, and falls back to another verified address when the current one stops answering. Automatic uses the host's plain-HTTP LAN address too, also for a host paired over Ramu Link or another HTTPS address, but never plain HTTP over the internet. Picking an address in the network menu uses it without asking; a phone paired over HTTPS refuses a plain-HTTP address outside the local network and VPN, and says so. Manual network choices stay selected unless that route becomes unavailable. The host's identity is verified before changing addresses.

Choosing **This network** or **Anywhere** also turns on **Stay reachable after a restart** (the background service starts at login and keeps running when Ramu closes) and **Keep working while I'm away**, so your devices reach the host after a restart. The rows under the choice hold the rest, already set for it: **Network** (all networks, or one such as your VPN), **Discoverable on this network**, **Port**, **Reach from anywhere** with the other [tunnels](#your-own-tunnel) (quick tunnel, Tailscale Funnel, ngrok, your own tunnel address, [your own relay](#your-own-relay)), and the **Stay reachable after a restart** and **Keep working while I'm away** switches to turn either off again. A host started with `--listen` shows the choice it was started with and can't change it here.

**Connect a device…**, at the top of **Devices**, opens the same window as the phone button. One line names the address the code carries and its network ("Phones reach this host through Ramu Link"). **Change** lists this host's other addresses, each named by its network or tunnel, to choose for the QR code or copy; Docker, VM and other virtual networks wait behind **Show more**. When the code carries another address and the host runs a tunnel, the tunnel's https address rides along as a backup: a phone or computer that can't reach the first address (a local one scanned away from home) pairs through the tunnel instead. Only a tunnel's https address is added, since the code is sent to each address tried and only a certificate proves an address is this host's. With **Discoverable on this network** on, a nearby device can also ask without a code. Ramu asks you to allow it (in the app, or as a notification when it's in the background or closed). Allow it only when both screens show the same six-digit number.

**Devices** lists the phones and computers paired with this host, each with what it runs on (an iPhone, an Android tablet, a Mac, an Ubuntu server…) once it has connected, its access and when it was last seen. A computer goes by its own name on every network, VPNs included; one listed under an older name shows its own the next time an up-to-date Ramu desktop app on it connects, unless the entry was renamed. **Remove all…** removes every one of them at once; this computer and linked hosts keep working. A device's menu has **Rename…** (with **Use "…"** to go back to the name it paired with) and **Remove…**. A full-access device can do everything here except start threads for another computer's agents. One that can't use something says so in its line, such as **Full access without Terminals**. Opening it shows when it was paired and when it expires, and:

- Its permissions: **Computer use**, **Browser**, **Terminals** and **Change settings**, each a switch. Off, the device can ask for it. Agents is set for a computer under **Linked hosts**; a phone or tablet runs no agents of its own. A view-only device has none.
- **Keep paired:** how long that one device stays paired without use, or the same as the others.

**Changes from other devices** under the list names what a phone or computer changed here lately ("Ahmad’s iPhone removed MacBook Air", "… connected a new device: Pixel 9") and when.

When a device asks for a permission it lacks, the request shows at the top of **Devices** and opens in Ramu on this host (or as a system notification when Ramu is in the background) with **Allow** (until you switch it off), **Allow once** (until that device disconnects) and **Deny**. After **Deny**, that device can't ask for the same permission again for 30 minutes. A permission allowed once says so under its switch; switching it on makes it last. Closing the request leaves it waiting here until it lapses, and the asking device, desktop or phone, shows the answer as soon as you give it. **Keep devices paired** under the list sets how long devices stay paired without use.

### Run a thread on an SSH host or a VM

For a heavy repository, or when this computer is busy, a thread can run on another machine you reach over SSH: a build server, a workstation or a cloud VM. Its worktree, agent, terminals and commands are all there, and the thread reads like any other: transcript, terminals, changes and files.

In **New thread**, **Run on** (the host chip beside the repository) lists this computer and the hosts you added, by name. For a machine that is not there yet, choose **Add a host…** at its end and enter its SSH name or `user@host` under **Link, address or SSH**. The names in `~/.ssh/config` are suggested there; Git services are left out (GitHub, GitLab, Bitbucket and the like, and any entry that signs in as `git`), since nothing can run on them. Your message stays, and once the host is added New thread moves to it. Ramu then:

1. **Connects it**, when you add it over SSH: system `ssh` with your keys, agent and `~/.ssh/config`, so Ramu never stores a private key. Ramu starts its server there and reaches it through an SSH tunnel; no port opens to the network. Before that it checks the machine for Git and Ramu (and Node.js, which installing Ramu needs) and names whatever is missing with the commands to run there, such as `sudo apt-get install -y git` and `npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu`.
2. **Checks the agent** the thread will run. When its CLI is missing there, Ramu says so with that host's install command.
3. **Gets the repository there**: the host's checkout of the same repository, or a clone of it into the host's repositories folder, made with that host's own Git credentials. A repository without a remote can't run elsewhere; push it first.

The message you were writing follows to that host, and the thread starts there in its own worktree, as on this computer.

The agent runs on the other machine, so closing the lid or losing the network here doesn't stop it. When the tunnel drops, Ramu reopens it on the same address, the thread reads **Reconnecting to ‹host›…** meanwhile, and catches up once the host answers. Its worktree is cleaned up there as on this computer: it goes when the archived thread is deleted or its saved work is cleaned up, and that host's **Free up space** offers worktrees of done and archived threads ([Storage](working-with-agents.md#cleanup-without-asking)).

Any VM you can reach over SSH works. Creating VMs at a cloud provider from Ramu is not part of this; make the VM there, then add it by its SSH name.

### Set up another host from your device

A phone or computer with **full access** and the host's **Change settings** permission sets up that host's providers and connections without walking to it: API keys and environment variables, MCP connectors and their sign-ins, Git hosting accounts, the host's browser and its profiles, and computer use. These carry sign-ins and keys, so the connection must also be encrypted, as the desktop and phone apps' is, or come from a network the host trusts. Anything else is refused, and the page says why. A key sent is stored on the host and never shown again.

A few steps stay on the host because they need someone at it: installing computer use and turning on work through a locked screen (macOS asks for the administrator password there), and importing another browser's profiles (the system asks for its keychain).

### Manage devices from another device

A phone or computer with **full access** and the host's **Change settings** permission manages that host's devices without walking to it: on the desktop, **Settings → Hosts and phones** with another host selected; on the phone, **Settings → Hosts and phones**, which lists them under **Paired with** the selected host, with **Manage devices and linked hosts**. It lists the devices with their access and when each was last seen, renames and removes one, removes the others (every paired phone and computer but itself; linked hosts and the host's own desktop keep working), shows a code to connect a new device with **Full access** or **View only**, and answers nearby devices asking to pair. Removing itself disconnects it; it must pair again to come back. Each device's permissions, how long devices stay paired and how the host is reached stay on the host. A computer paired again under another name, such as over another VPN address, stays one device: once its new pairing is in use, the entry it left behind folds into it with its name and permissions, so they are not split across entries.

Without the permission, the page says so with **Request access**, and the host gets the request like any other. A view-only device can't manage devices. Every change shows on the host under **Changes from other devices**, and a headless host prints it.

**Devices on your Ramu account → Let devices on my Ramu account ask to connect** lets your phone and computers signed in to this host's [Ramu account](account.md#your-hosts) find it and ask to pair. You allow each one, here or on a paired device, after matching the six-digit number. Turned off, they pair with a code like any device.

**Linked hosts** shows one card for each other host, however this host knows it: connected from this app, listed in the same [Ramu account](account.md#your-hosts), added with `ramu hosts add`, or one whose agents start threads here. The card says **Linked**, **Linked one way**, **Not linked**, **Offline** or **Needs an update**, and has a switch for each direction. Each is its own choice, so turning one on never turns on the other:

- **Agents here can start threads on Studio.** Turning it on takes the quickest way that works. When this window is connected to Studio, it asks for **Agents** for this computer; otherwise it goes through the Ramu account when both hosts are on it, and you allow the request on Studio after comparing the number shown. When this computer already has **Terminals** on Studio, Studio allows it without asking, since terminals already run anything there; once you switch this off on Studio, Studio asks again. While Studio decides, the card says so, with **Cancel**.
- **Agents on Studio can start threads here.** Turning it on from here needs this computer's **Change settings** permission on Studio. When Studio asks instead, the request shows on its card. On the host itself, the card also sets **Most access for its threads** (default **Allow edits**) and **Can read threads here by link**, which lets an agent on Studio open one thread here when it is given that thread's link ([Recalling past work](memory-and-learning.md#recalling-past-work)). It is on when the approval you answered said so, and off for hosts linked in another way or before that; `ramu devices thread-links <id> on` sets it on a host without a screen.

When linking fails, the card says why, with **Try again**. Turning a switch off ends the link on both hosts and asks first only while threads depend on it; an offline host learns of it when its agents next try. A direction turned off on the other host shows as off with **Turned off on Studio**. Turning it on here asks Studio, which has to allow it again.

When Studio's saved address doesn't work, such as a Ramu Link address that can't be looked up, this host tries Studio's other addresses on your network. It uses one only once Studio has proven it is the same host, and every call stays encrypted to Studio's own key. Otherwise the agent is told whether the address couldn't be looked up or Studio didn't answer, and a thread that waits for Studio is tried again by itself for a day.

The phone has the same switches under **Settings → Hosts and phones → Manage devices and linked hosts**, for a host that allows the phone **Change settings**. When an agent needs a host that isn't linked, its thread shows a card naming the missing direction. **Link** there links it on the desktop or the phone and the thread carries on; the other direction is an extra choice, off unless you pick it.

A thread started on another host gets at most that host's **Most access for its threads**, and never more than the thread that asked. You approve every start on the host that sends it. A linked host takes the name it gives itself whenever this host's agents read its repositories, and agents still find it by the names it had before.

**Let hosts on my Ramu account ask to link**, at the end of the section while this host is listed in the account and on by default, lets your other hosts signed in to the same account ask the first time their agents need it. You allow each, here or on a paired device, after comparing the number. Only this host can change the switch. Turning it off stops new requests and keeps the links made, which each card's switch ends.

**Hosts you use** lists every host this computer works on. Devices signed in to the same [Ramu account](account.md#your-hosts) find your listed hosts without their address; a listed host this computer doesn't use yet shows under **On your Ramu account** with **Add this host**, which asks that host to pair. **Add a host** offers hosts nearby first, then one field that takes a pairing link, an address and code, or an SSH host (`user@host` or a name from `~/.ssh/config`). On Windows the same field lists your WSL distributions (`wsl:Ubuntu`): choosing one works inside that distribution, with its own files, tools and agents. Ramu for Linux must be installed there; Ramu starts it when needed, reaches it over localhost and keeps the distribution running while the host is in use. Each host shows its status and route, **Open**, and under ⋯ **Rename…**, **Connection settings…**, **Pause connection** and **Forget…**. A host goes by the same name everywhere: the name it has on your Ramu account when this computer is signed in to the account that lists it, otherwise the name the host gives itself, read again each time it connects, so renaming a host shows on every device. **Rename…** names another host on this computer only, which then keeps that name, with **Use "…"** to go back to the host's own. This computer's own ⋯ has **Rename this host…**, the name every phone and computer that pairs with it, finds it nearby or sees it on your Ramu account shows (by default the computer's own name, which on a cloud machine can be a long internal address); **Use "…"** goes back to that. While this computer goes by a name nobody chose (a cloud machine's `ip-172-31-…`, a bare address or `localhost`), its row suggests **Give it a name**. A paused host shows **Resume**. A host's row names any permission this computer lacks there with one **Request** for all of it; **Connection settings…** lists each permission. On the phone, **Settings → Hosts and phones** shows the same for the selected host, with its paired phones and computers and an **Updates** card whose **Restart** stands out only when the service still runs an older Ramu than the one installed, and its **Names** renames a host on that phone and the phone as the host lists it, each with a way back. A host not renamed on the phone takes the name it gives itself each time the phone connects.

To work both ways, choose **Let {host} connect here…** under a connected host's ⋯. Ramu makes a code on this computer and hands it to that host, which connects back on its own: only a computer with full access there can do this, so asking there would protect nothing. Each computer can then open the other, and this one lists it under **Devices**, where **Remove** ends it. Nobody types a code. When that host can't reach this computer, it says so there with **Try again**.

To have agents use another computer's screen, add that computer as a host and run the thread there; each host's agents use only its own screen.

With a second host, the [hosts footer](needs-you.md#hosts-footer) at the foot of the sidebar lists each host with its status, and a host chip appears in **Threads**' filter bar. Each host keeps its own threads, browser and settings, and notifications open the right host. The host chip chooses **All hosts** or one host for the pages that list every host's items, such as **Pull requests** and **Artifacts**, and for where **New thread** at the top of the sidebar starts; the ✕ beside it goes back to **All hosts**, and it shows how many hosts are connected while one is away. Under **All hosts** the **Threads** list is one list of every host's threads by recency, not grouped by host, each naming its host on its second line; with one host no row names it. The list's filter (on the phone, its host chip) narrows it to one host, remembered on that device, and **New project** and **New thread** then start on that host. Its **Repository** filter names a repository checked out on several hosts once. On the phone, a host that is connected but has stopped answering reads **Host busy · catching up**: it is working through more than it can answer at once, what it last sent stays on screen, and it catches up by itself. A host that has not answered yet reads **Connecting…** for the first half minute and **Offline** only after that: when the app opens, when the connection drops, and after waking up or changing network. A device with no network says **Offline** at once. A host that is away (offline, still connecting or paused) still opens from what this computer last read of it: its repositories and threads are listed in the **Threads** list, and its recent threads show their last turns. A turn that was running reads **Last known** without counting, since only the host can say it still runs; its time is right again once the host is back.

**Pull requests**, **Issues**, **Artifacts** and **Routines** keep listing what this device last read from an offline host, each row marked with an offline icon. One line above the list names the host, such as **Studio is offline · updated 2h ago**, or counts them when there are several. Choose it to see each offline host, when the page was last updated from it, and **Try again**. On the phone, **Threads**, **Search** and **Plan usage** show the same line.

You can keep working on an offline host's threads, and so can the desktop for its own host while that host's service restarts:

- **A message in a thread** waits on this device under the thread's queue with **Sends when … is back**. **Edit** opens it in the message box, where it is held in its place until you save, and **Remove** drops it. The thread's row counts them, in amber when one needs you. Messages go in the order you wrote them in each thread, one thread never holding back another, and always as queued messages, so a late arrival never steers a running turn. Review comments need the host, so a message carrying them waits in the box instead.
- **A message that failed to send** while the host was reachable stays in its thread with **Retry**, **Edit** and **Remove**, and is still there after you close the thread or restart the app. So is one still being sent when the app closes: it asks you to check the thread first, because the host may already have it.
- **A new thread** (from New thread) waits too, listed at the top of the **Threads** overview with **Starts when … is back**, and in New thread on that host as its first message, with **Edit** and **Remove**. Its row menu also offers **Start on … instead** for another connected host. When the repository was Auto, the host picks it once it is back. Attachments and creating a repository need the host.
- **Once the host is back** waiting threads start one at a time, oldest first, each announced with **Open**, and waiting messages follow in order. A send that fails shows why, with **Retry**. One cut off by closing the app is marked failed rather than sent again, because the host may already have it. What waits is kept on this device, so it survives quitting Ramu and is sent the next time the host is reachable, without opening the thread.

Large pictures a tool returns, such as screenshots, and the rest of a long output stay on the host until you open their row, so a long thread loads quickly. An opened call colours commands, JSON, diffs and code whose file or tool says what language it is in; the rest stays plain. On the phone, an opened call shows the first lines of what it was given and, under it, what it printed; tap **Show all** under either for the whole of both, in **Output** and **Input** tabs with **Wrap** and **Copy**. **Wrap** applies to every log, including background commands, and the phone remembers it. If the rest of an output cannot be loaded, its start stays with **Try again**. So does finished work from before a long thread's newest rows: it shows as a row such as **42 earlier steps**, which opens to its calls and thoughts. Messages, replies, failed calls and anything still running are always there, and Find reads those steps before it searches. All of these need the host online to open.

You can start a thread on a host that's away, even one this device has never read. It waits on this device and starts once the host is back and this app reaches it. With **Choose for me**, the host then chooses the repository, or no repository when no single one fits. On the phone, if it hasn't read the host's workspace setting, the thread follows that setting as it is when the host is back. On the desktop, a host this computer has never read lists no repositories, so choose **Choose for me** or **No repository**. Adding files and creating a repository need the host to be connected. A host that removed this device stays unavailable.

A host that just came back reads **Syncing…** in the switcher until this device has read again what changed while it was away, then **Connected**.

When it is back, the thread on screen says **Catching up on messages…** in a quiet line under its header, on the desktop and the phone, until the host has caught it up; a quick catch-up shows nothing, and opening or switching threads reads quietly. A host that refused this computer does not open. A setting kept on every host is saved on every connected host at once, and one about a single machine changes the host its page names ([which host Settings changes](configuration.md#which-host-settings-changes)). Beside each setting, the layers icon (shown on hover) lists its value on every connected host and whether that is the default. A setting another host has a different value for says **Differs on 1 host**, with **Make all match**; one a host does not know says **Not on** that host, because it runs an older Ramu, and offers **Restart service** when that host is this computer's background service.

A device pairs once and keeps one token, role and set of permissions on every route. It learns the host's other addresses (its tunnel address, VPN, LAN) and tries them when the saved one stops answering; each must prove it is the same host first.

## Headless server

With Node.js 26, run it straight from npm:

```sh
npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve --listen 0.0.0.0:7788 --private-network
npx @akalstack/ramu pair
```

To keep it running as a service, install it first, since npx's cache can be cleared at any time: `npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu`, then `ramu up`. `--allow-scripts` lets those two packages finish installing on npm versions that hold install scripts back; on Linux, `node-pty` compiles there, so it also needs Python 3, `make` and a C++ compiler (`build-essential` on Debian and Ubuntu). Each published release reaches npm with the same version. To update, run the same install with `@latest`.

From a checkout instead:

```sh
pnpm build
pnpm server serve --listen 0.0.0.0:7788 --private-network
ramu pair
```

On a computer with the desktop app, you don't need a checkout for these commands: **Install** next to **Terminal command** in **Settings → Running in background** puts `ramu` in `~/.local/bin` and adds that folder to your shell's PATH (zsh, bash or fish) when it isn't there yet. The command runs the CLI inside the app with the app's own runtime, so it needs no Node.js and always matches the app and its background service. `ramu up` from it relies on the app's service instead of installing another. It follows the app when you move it, and **Remove** deletes only a `ramu` that Ramu wrote. An AppImage, or a Mac app opened straight from Downloads, can't offer it because its path changes each launch.

| Command | What it does |
| --- | --- |
| `ramu [serve]` | Run the server in the foreground; `--public-url` names [your own tunnel](#your-own-tunnel) |
| `ramu tunnel link [relay]\|quick\|tailscale\|ngrok [domain]\|off` | Reach this host from anywhere through [Ramu Link](#ramu-link) or a [tunnel](#your-own-tunnel) Ramu runs; `ramu tunnel release` gives the Ramu Link slot back |
| `ramu start` | Start it in the background and return once it answers, printing its version; one that already runs is left alone |
| `ramu open` | Open the desktop app, which starts its service too (the command the app installs only) |
| `ramu status`, `stop`, `restart` | Check, stop or restart it |
| `ramu up` | Let devices on your private network reach this host, keep it running as a service and pair a device; `--private-network`, `--no-private-network` and `--yes` make it scriptable |
| `ramu pair [--role viewer]` | Print a one-time pairing code and this host's addresses |
| `ramu pair --requests`, `--approve <code>`, `--deny <code>` | See and answer what is waiting to pair, by the number each shows |
| `ramu devices` | List, revoke and grant permissions to paired devices |
| `ramu hosts add <link>` | Let this host's agents start threads on another host |
| `ramu thread start\|status\|message\|list` | Start and follow threads from a terminal |
| `ramu -p`, `ramu mcp serve`, `ramu acp` | [Drive a thread from scripts, agents and editors](agents-and-editors.md) |
| `ramu tools [install\|remove\|dismiss <name>]` | Review skills and MCP servers your other hosts sent here ([On your other hosts](connectors.md#on-your-other-hosts)) |
| `ramu account login\|status\|logout` | Sign this host in to the optional [Ramu account](account.md) with a code confirmed in any browser |
| `ramu tools sign-in <server>` | Sign this host in to an MCP server that uses OAuth, with the sign-in page opened on any device, such as your phone |
| `ramu browser status\|setup\|stop` | Manage the host's browser |

#### Starting Ramu from another computer

Over SSH, `ramu start` brings a stopped host back and `ramu restart` restarts one, for instance after an update:

```sh
ssh you@host '~/.local/bin/ramu start'      # the background service only
ssh you@host '~/.local/bin/ramu restart'    # restart it; unfinished threads resume
ssh you@host '~/.local/bin/ramu open'        # open the desktop app on that computer's screen
```

A plain `ssh host command` does not read your shell's startup file, so name the command's full path as above (the npm one is usually on the PATH already).

How it starts depends on where the command came from:

- **The command the desktop app installs.** On macOS the app itself starts the service, the way it does when you open it, so the service runs in your login session and reaches the sign-ins in your keychain; an SSH session has no keychain of its own. This needs you to be logged in at that Mac's screen (a locked screen is fine). When no one is, the service starts in the SSH session and says so; provider sign-ins kept in the keychain may fail until you restart it while logged in. On Linux the command starts the app's service directly. `ramu open` needs a screen session too: on Linux it refuses when the session has no display. The Windows app installs no `ramu` command; use the npm one there.
- **The npm command.** With the service `ramu up` installed, `ramu start` starts it through launchd or systemd, in your own session. Without it, it starts a detached `ramu serve` that keeps running after you log out and writes to `background.log` in the profile; on a Mac that server runs in the SSH session, so run `ramu up` once for one that reaches the keychain. `ramu open` is not available: there is no app to open.

`ramu start` keeps the global options of `ramu serve` (`--data-dir`, `--listen` and the rest) when it starts a detached server; a service from `ramu up` or the app keeps its own settings.

`ramu <command> --help` lists a command's options, such as `ramu devices revoke --help`. Options work as `--name value` or `--name=value`, and global ones like `--data-dir` work before or after the command. A mistyped option is an error rather than being ignored.

A bare port (`--listen 7788`) listens on this computer only. Any other address needs HTTPS (`--tls-cert`, `--tls-key`) or `--private-network` for a VPN or LAN you trust. By default the server shares its data folder with the desktop app, so both see the same threads.

### Any network

| Network | How |
| --- | --- |
| Tailscale, NetBird, ZeroTier, WireGuard | Listen on the VPN address, then `ramu pair` |
| LAN | The same, if you trust everyone on it |
| SSH tunnel | Keep the loopback listener and `ssh -L 7788:127.0.0.1:7788 host` |
| Anywhere | [Your own tunnel](#your-own-tunnel), or HTTPS in front, or a certificate for Ramu |

A private network (Tailscale, NetBird, ZeroTier or WireGuard) is the simplest choice: free for personal use, encrypted end to end, and no domain needed. Tailscale offers Funnel. NetBird is open source down to its coordination server, so you can run all of it yourself.

### Encrypted end to end

The desktop and phone apps, [Ramu in a browser](#in-a-browser) and hosts linked to each other encrypt everything to the host's own key: messages, files, audio and video. That holds on every route, so nobody on your network and no tunnel (Ramu Link, Cloudflare or another) can read it. There is nothing to turn on. The host's connection details say **Encrypted end to end**.

A device gets the key when it pairs:

- **By scanning the code, opening the link or asking to pair:** from anywhere.
- **By typing the code:** on the host's own network or VPN only. The app first asks the host for its key, so someone listening there can't read the code or what follows. Someone able to change traffic on that network at that very moment could still pose as the host; use the link or QR code on a network you don't trust.

**From outside your network the host refuses anything that isn't encrypted this way.** A device that was turned away shows in **Devices** (and `ramu devices`) with the reason:

- **An older app:** it says to update Ramu. After updating, connect it once on the host's network or VPN and it gets the key by itself, or pair it again with the link or QR code.
- **An updated app without the key**, because it was only ever used from outside: the host shows as **Needs its encryption key**. It connects by itself the next time the device is on the host's network, or pair it again.
- **A linked host without the key:** link it again.

An older app can still connect on your own network, so it can be updated. Once a device has connected encrypted, the host no longer takes it without.

Published [artifacts](artifacts.md), webhooks and sign-ins that return to the host still work from anywhere.

While a tunnel is on, the host treats connections to `127.0.0.1` as coming from outside, since that is where a tunnel delivers them. A script on the same computer should use the computer's network address.

When both sides are current, the encryption is also made to hold against a quantum computer that opens recorded traffic later. [What is and isn't protected](../security-model.md#sealed-connections).

### In a browser

Without the app, a browser on a phone or a computer can open your computer through a page [you publish yourself](#publish-the-page-yourself). Ramu does not offer a ready-made one yet. It is the phone app as a page, encrypted end to end. The host needs an `https://` address: [Ramu Link](#ramu-link), [your own tunnel](#your-own-tunnel) or Tailscale with HTTPS. The page can't reach plain `http://` addresses on your network, because browsers don't allow it; use the apps there.

1. On the computer, open **Connect a device** and choose **Copy browser link** (`ramu pair` prints it too). It appears once the host knows your page's address.
2. Open the link in the browser and choose **Pair**.

Once paired, open your page's address, or the host's own address, which leads there. Paste a pairing link only when the address bar shows exactly the address where you publish the page. An address like `ramu-3f9c2a1b0d.akalstack.com` is someone's computer, not this page.

The browser stays paired after a reload and is listed with your devices, such as **Safari on iOS**; remove it there, or choose **Forget** on the page to delete what the browser keeps. In a private window the pairing ends with the window. Notifications, dictation, live video of the computer's screen, the Ramu account and reading threads offline need an app. After an update, publish the new version's files and reload the page. [What it protects and what you trust](../security-model.md#ramu-in-a-browser).

#### Publish the page yourself

The page is a folder of files, so any HTTPS server can carry it. Give it an address of its own that serves nothing else, never the host's own address.

1. In a checkout of the Ramu release you run, `pnpm install` and `pnpm --filter @ramu/mobile build:browser`. The files are in `apps/mobile/dist/browser`.
2. Serve them, answering any path that isn't a file with `index.html`, and send the headers listed in `_headers` (Cloudflare and Netlify read that file themselves).
3. Start each host with `RAMU_BROWSER_ORIGINS=https://ramu.example.com`. The first address listed is the one its browser links use.
4. `pnpm release:check-page https://ramu.example.com --built apps/mobile/dist/browser` checks the files and headers.

### Ramu Link

Ramu Link gives a host a free `https://ramu-….akalstack.com` address that stays the same and works from any network, with nothing to install but what Ramu runs for you. Choose **Anywhere** under **Settings → Hosts and phones → Reachable from**, or run `ramu tunnel link` on a headless host. It needs the [Ramu account](account.md) on that host and `cloudflared` (Settings shows how to install it; keep it updated, since from 2026.5.0 its own connection to Cloudflare also uses the [hybrid exchange](../security-model.md#quantum-computers) on every network).

- **Three computers per account,** each with its own address. Your phones and other devices that connect don't count. A fourth computer lists the three that hold one, each with **Give back and use here**: that computer keeps working on your network and VPN, and this one takes the link. **Give the slot back** on a computer (or `ramu tunnel release`) frees its own.
- **While it's on:** the address shows under the choice, with this month's traffic and how many devices are connected through it. Pairing links and the addresses paired devices learn put it first. At home, devices still use the network or VPN address when it answers.
- **Limits:** 10 GB a month per link; any number of devices may connect through it. Past the limit the link pauses until the 1st of the next month; your network, VPN and other tunnels keep working.
- **Unused links are freed.** A link no paired device has reached for 28 days is released; Settings shows the date. A restarted host reconnects straight away, and a host that's off keeps its address. Ramu Link's room counts computers online at once, so a host that's off takes none; one that comes back while it's full waits in line like a new one, under the same address.
- **It needs `cloudflared`** on the host. When it's missing, Settings says so with the command to install it, and starts the link by itself once it's installed. Ramu finds tools in Homebrew's and your own bin folders as well as the PATH, so one installed while Ramu runs is picked up without a restart. The same goes for `tailscale` and `ngrok`.
- **When it's full,** Settings says so before you save, and saving puts the computer on the waitlist: it switches to Ramu Link on its own once room frees. Meanwhile Settings lists what this computer can use instead, best first: Tailscale when installed, [your own relay](#your-own-relay), the quick tunnel when `cloudflared` is here, ngrok when installed, or installing Tailscale. Each has **Use this**. The same happens when the link is paused for traffic or held by another computer.

Ramu's relay only hands out the tunnel. Pairing, device tokens and the host's identity stay on the host, and every call still needs a paired device's token. A host's address is tied to a secret it keeps, so another sign-in to your account cannot take over its traffic. Cloudflare decrypts the traffic at its edge, as with any tunnel below.

A phone with the **settings** permission can turn Ramu Link on from its first-run setup ([mobile app](../../apps/mobile/README.md#connect-a-phone)).

#### Your own relay

The relay is `apps/link` in this repository. Deploy it to your own free Cloudflare account ([how](../../apps/link/README.md#run-your-own)), then enter its address under **Your own relay** (shown with **Set up** when Ramu Link is full) or run `ramu tunnel link https://your-relay`. Your relay has its own slots, so it never waits for Ramu's.

### Your own tunnel

A tunnel gives the host an `https://` address that works from any network, including devices that are not on your VPN. **Reach from anywhere** under **Settings → Hosts and phones → Reachable from** (or `ramu tunnel` on a headless host) offers:

| Choice | What Ramu does | You need |
| --- | --- | --- |
| **Quick tunnel (Cloudflare)** | Runs `cloudflared` and uses the `trycloudflare.com` address it gets | `cloudflared` installed; no account. The address changes each time Ramu starts, so it suits trying things out |
| **Tailscale Funnel** | Runs `tailscale funnel` and uses the machine's `.ts.net` address | Tailscale signed in, with Funnel allowed for the machine |
| **ngrok** | Runs `ngrok http`, with your static domain if you give one | An ngrok account (`ngrok config add-authtoken` once) |
| **My own tunnel address** | Uses the address you paste | A tunnel you run, such as a named Cloudflare Tunnel pointed at `http://localhost:7788` |

Choosing a tunnel while the host is reachable from **This computer** opens it to the tunnel only, not your network. Ramu keeps the tool running while it listens and restarts it if it stops. When the tool is missing, Settings shows how to install it (on a Mac, the Homebrew command). The address appears under the choice once the tunnel is up; pairing links, the addresses paired devices learn and webhook routines put it first. On a headless host, `ramu tunnel` alone shows its state, and `ramu serve --public-url <https://…>` names a tunnel you run yourself.

Every call through the tunnel still needs a paired device's token, and failed attempts are limited per visitor using the address the tunnel reports. The tunnel's provider decrypts HTTPS at its edge, but Ramu's apps and linked hosts encrypt what they send to the host's own key inside it, so the provider sees only addresses, times and sizes. Pair from outside with the link or QR code; a typed code works only on the host's own network or VPN, at its IP address or `.local` name. Connections through a reverse proxy of your own, such as Tailscale Serve or nginx, count as from outside too. It should send `X-Forwarded-For`; without it, all visitors share one limit on failed attempts.

### As a service

```ini
[Service]
ExecStart=/usr/bin/node /opt/ramu/apps/server/dist/cli.js serve --listen 127.0.0.1:7788
Restart=on-failure

[Install]
WantedBy=default.target
```

The desktop app installs its own background service with **Settings → Running in background → Start at login**: a LaunchAgent on macOS, a systemd user service on Linux, a startup app on Windows. On Windows it starts when you sign in, without opening a window. If you turn Ramu off under **Startup apps** in Windows, it stays off until you turn on **Start at login** in Ramu. Setup's **Keep working while I'm away** turns it on, as does choosing **This network** or **Anywhere** in **Hosts and phones** (as **Stay reachable after a restart**, together with **Keep working while I'm away**). **Keep working while I'm away** stops the host suspending from idle while it is plugged in (`caffeinate` on macOS, a `systemd-inhibit` sleep lock on Linux, a power request on Windows), and keeps a laptop awake on battery only while agents work, and a minute after (so a queue of runs is not cut by sleep), letting it sleep otherwise. The display still dims and turns off as usual. **Restart service** in the same place restarts it and reconnects the window as soon as it is back; `ramu stop` stops it.

### Keeping hosts up to date

**Hosts you use** in **Settings → Hosts and phones** shows each connected host's Ramu version and provider CLIs, with **Update Ramu** and **Update providers** when something is newer; **Update all hosts** does every host at once, this computer last. The phone has the same updates for one host at a time. Viewer devices see none of this.

- **A host with Ramu's desktop app open** downloads the release and its app installs it, then restarts the app and the background service and reconnects. Unfinished threads resume when **Continue threads after restart** is on. It installs only signed builds. A build that isn't signed says so and points to the release on GitHub.
- **A host whose Ramu app is closed** (its background service keeps running) installs it too: the signed macOS app, the Windows app installed with `Ramu-Setup.exe` and an AppImage in a folder you can write to. The service downloads and checks the release, then opens the app without a window; the app installs it, restarts the service on the new version and leaves again. Threads keep running until that restart, and unfinished ones resume. On a Mac somebody must be signed in at its screen, locked or not; otherwise the update says so and the host keeps its version. Opening Ramu there meanwhile shows its window as usual.
- **A host installed from npm** installs the package itself when a service manager runs it (systemd, launchd, or `RAMU_SUPERVISED=1`) and its global npm folder belongs to that user, on macOS and Linux. It checks that the new version starts before restarting, and puts the old one back if not. Anywhere else, as with a system-wide npm folder, `npx` or Windows, it says which `npm install --global` command brings it the release; run it there and restart the service.
- **A `.deb`, `.rpm`, AUR or Flatpak install** updates through its package manager, and says so.
- **A headless host running from a checkout** (as above) moves to the release tag, runs `pnpm install` and `pnpm build`, and restarts if a service manager will start it again (systemd, launchd, or `RAMU_SUPERVISED=1`); otherwise it asks you to restart the service. A checkout with local changes is left alone, and a failed build is put back on the version that ran.
- The device you asked from follows the install until the host runs the new version, or shows why it does not. The host then keeps the version it ran.
- A release that failed to build or to install from npm on a host is not retried from another device; retry it on the host.

A phone or computer connects only to a host on the same Ramu protocol. A host on an older Ramu shows **Runs an older Ramu** with **Update this host**, which installs the newer Ramu there even in its first day, and nothing else works on it until it restarts on the new version and reconnects. A device older than its host shows **Update Ramu to connect**: update Ramu on that device.

## Threads from a terminal

Claude Code, Codex or a script on the host can place work where you'll see it:

```sh
ramu thread start --repository api --as codex "Fix the failing date test"
ramu thread status <id> --wait --json
```

These threads start at the host's **Default access** (**Full access** unless you changed it), or at the mode `--access edits|auto|full` names. They show **Started from a terminal by ‹name›** and work only through the host's own local socket. Run by an agent that is itself in Ramu, they keep to the [limits for agents](agents-and-editors.md#limits-for-agents).

## Phone

See the [mobile guide](../../apps/mobile/README.md) to pair the iOS or Android app.

In the phone's **Work** tab, **All hosts** shows one repository group for a repository checked out on several hosts, matched by its remote. Each thread in it names its host, and the group's menu and **New thread** act on the host you last worked on there. A repository without a remote stays under its own host. **Standalone threads** from every host are one section below the repositories.

Terminals live on the host, so every device shows the same shells: what you type on one appears on the other. A terminal opened on the phone does not open a tab on the desktop by itself; the desktop's Terminal button gets a dot, and the shell joins the panel the next time you open it (straight away if the panel is already open).

**Run** on a shell code block in a reply (`bash`, `sh`, `zsh`, `console` and the like) types that command into the thread's workspace shell that is not running anything, or opens a new one in the workspace folder, and shows it: the terminal panel on the desktop, the terminal screen on the phone. A `console` block runs only its lines after a `$ ` prompt, not the output shown between them. It needs the **Terminals** permission on a paired device, and a viewer pairing does not get it.
