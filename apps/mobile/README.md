# Ramu mobile

The iOS and Android app for a Ramu host. The host runs your agents, providers, Git and terminals, and the phone connects to it directly over HTTPS or a LAN or VPN you trust. Get it on the [App Store](https://apps.apple.com/app/id6836786013), from closed testing on Google Play, or build it from source (see [Development](#development)).

**Android is in closed testing**, so its Google Play page opens only for testers:

1. Join the [akalstack-ramu Google Group](https://groups.google.com/g/akalstack-ramu) with the Google account on your phone.
2. Open [the testing page](https://play.google.com/apps/testing/com.akalstack.ramu) with that account and choose **Become a tester**.
3. Install [Ramu from Google Play](https://play.google.com/store/apps/details?id=com.akalstack.ramu). It can take a few minutes to appear; updates then arrive as usual.

## Connect a phone

1. On the host, open the hosts list at the foot of Ramu's sidebar and choose **Connect a phone** to show a pairing QR code. A [headless server](../../docs/guide/remote-hosts.md#headless-server) makes one with `ramu pair`. Read [remote access](../../docs/security-model.md#remote-access) first.
2. Install the app from a store, or [from source](#development).
3. Open it. A phone with no host starts a short setup, one step per screen. **Look around first** (or **Skip** once paired) leaves it, and the **Pair a host** chip brings it back. A reopened app resumes at the step it left.
   1. **Welcome:** what the phone is for, and the language.
   2. **Connect:** says where the code is on the computer (**Connect a phone**, in the hosts list at the foot of Ramu's sidebar) and that a computer signed in to the same Ramu account can be paired from its listing.
      - **Scan QR code** pairs the moment it reads the host's code. The phone's own camera works too: the code opens getramu.dev, which opens the app (or its store page first). The host's address and code stay after `#` in that link, so the site never receives them.
      - **Sign in with your Ramu account** lists your listed hosts, from anywhere. Choose **Pair**, allow this phone on the host (or on a device already paired with it) when it shows the same number, and setup moves on. A host that can't be paired says why, such as choosing **This network** or **Anywhere** there.
      - **Find a computer nearby** lists hosts on the same network. Allow the phone on the host when both screens show the same six-digit number.
      - **Enter address and code** types them by hand. The host's pairing link pasted into either field fills in both, and **Paste link or code** pastes what the host's **Copy link** or **Copy code** copied.
      - **No Ramu on a computer yet?** shares the download link.
   3. **Connected:** names the host and how the phone reaches it. When it works only at home, **Reach it from anywhere** turns on [Ramu Link](../../docs/guide/remote-hosts.md#ramu-link) on that host (it needs the **Change settings** permission, which the step can request). When Ramu Link is full, the step says the host is on the waitlist and what to set up on the computer instead. A phone not signed in to the Ramu account is offered that too.
   4. **Notifications:** why they matter, then the system prompt, or **Not now**.
   5. **Help improve Ramu?** (only in builds that send usage data): **Share anonymous usage** or **Don't share**, with nothing chosen for you. **Settings → About** changes it later.
   6. **Done:** **Open Ramu** opens **Work** on the new host.

A scanned code pairs at once, over HTTPS or plain HTTP; a link opened from another app opens the form to review before pairing. If pairing fails, the screen says why and what to do next, such as asking the host for a new code.

Use the host's LAN or VPN address, never `localhost`. The host must stay awake and reachable. Once paired, the phone learns the host's other addresses and switches to one that works. It checks that it's the same host before sending any credential. On **Automatic** it uses the fastest route that answers (the local network, then a VPN, then Ramu Link), and checks again when the phone changes network or comes back to the foreground. See [Remote hosts](../../docs/guide/remote-hosts.md).

## What you can do

The tabs follow the desktop's places: **Work** (projects and threads), **Needs you**, **Pull requests**, **Issues** and **More** (**Routines**, **Artifacts**, **Usage and limits**, **Resources**, **Customize** and **Settings**). With several hosts, the host button above a list picks which host it shows.

- **Work:** one card per repository, standalone threads last. Swipe a thread to mark it done or archive it, with **Undo**. Each row shows the title, the latest reply (or the step while it works), and at its end the agents that worked in it, overlapping, with a breathing mark while it works or a target while a goal runs. Outside a repository group a third line names the host, repository and branch.
- **Threads of a project:** a project is one row in **Work** with how its threads stand (**2 working · 1 needs you**). **Threads** under an open project's title, in its menu and in its details lists them on every connected host, grouped by what each needs; **Done** stays closed until you open it. A status or repository filter in **Work** lists matching threads of a project too.
- **New thread** (in **Work**): pick a repository, **Choose for me** or **Standalone** (no repository). Asked to build something new, the agent creates the repository and moves the thread into it. See [Starting a thread yourself](../../docs/guide/needs-you.md#starting-a-thread-yourself).
- **Project:** live transcripts, models and access, queue and steer (with **Move up** and **Move down** in a queued message's menu), stop, approvals, questions and forms, goals and helpers. An agent's question opens in a sheet over the message box, once by itself while its thread is on screen; its card in the thread opens it again and keeps what you typed, and the next waiting question opens after it. A running Claude command offers **Run in background** so the agent carries on. Terminal output, artifacts and review comments sent with a message show under it, as on the desktop. When a usage limit would move the next message to the fallback, a chip above the message box names it, and tapping it keeps the current provider for this message or this thread. **Add to message** attaches a file, a photo from the library or the camera, or **Paste a picture** when one is on the clipboard. Tapping a picture in a thread opens it full screen, as Photos does: swipe sideways through the thread's other pictures, pinch or double-tap to zoom and drag around a zoomed one, swipe down to close, tap to hide the bars, and **Share** or **Save to Photos** the one on screen.
- **Needs you:** reminders with **Done** and **Snooze**, and what needs you across every host, learned skills to approve included. The tab and app icon badges count what needs you.
- **Pull requests:** every pull request on every paired host, with the ones waiting on you first; the tab's badge counts those no thread on **Needs you** holds. See [Pull requests](../../docs/guide/git-hosting.md).
- **Issues:** issues from every connected tracker, with **New thread** on each. See [Issues](../../docs/guide/needs-you.md#issues).
- **More → Routines:** see, run, pause and edit routines, on any host. A webhook routine's page copies its address and secret, makes a new address, takes a secret and creates its webhook on GitHub; any routine can move to a linked host and back.
- **More → Artifacts:** every artifact on your hosts, opened full screen without its thread, with the same values as the desktop. Add records offline and they sync when the host is back. **Add to Home Screen or share** shares a `ramu://artifact/…` link that opens it in Ramu. A doc's **Edit text** opens its headings, paragraphs, list items, tasks and quotes as formatted fields (or its Markdown) and saves a version marked Edited by you. **Kind** filters the list to Pages or Docs once there are both. See [Artifacts](../../docs/guide/artifacts.md).
- **Search:** threads on every host.
- **Source Control:** status, staging, commits with AI drafts, branches, sync, stashes and undo. A repository with no remote offers **Publish to GitHub** (private by default), which creates it, adds it as origin and pushes the branch. The branch's pull request shows its checks, where a connected platform reports its preview, and review state.
- **Files:** browse, view, edit and move files, and add folders and clone repositories on the host. The folder picker starts from the host's home folder, root, drives and repositories, and takes a typed path. A picture opened here, from a link or from the scratchpad swipes left and right through the images of its folder, with the same arrows below it.
- **Terminals:** real host terminals with an extra-key rail. Hold and drag for arrow keys, and pinch to change the text size (remembered on the phone). **Copy** in the terminal's bar copies a recent command with its output, the screen, or text you select from recent output; **Paste into terminal** pastes the clipboard and asks first for more than one line. From a thread's terminal, **Add screen to message** puts the rows on screen above the thread's message box; the agent reads them with your next message.
- **Browser and computer:** the Browser and Computer pills open full-screen viewers you can control by touch.
- **Hosts:** several hosts connect at once. Each has a switch that turns its connection off and on, keeping its pairing.
- **Devices:** **Settings → Hosts and phones → Manage devices and linked hosts** lists the phones and computers paired with the selected host, with their access and when each was last seen, to rename or remove one, remove the others, or show a code to connect a new one. It needs full access and the host's **Change settings** permission ([Manage devices from another device](../../docs/guide/remote-hosts.md#manage-devices-from-another-device)).
- **Offline:** drafts and an outbox stay on the phone and send in order when the host is back. A thread's row counts its messages waiting to send, in orange when one was refused or may not have arrived; open the thread to edit or cancel them. A thread started offline shows as its own row until it reaches the host. A send that may or may not have arrived is marked **uncertain** and never retried by itself.

On an iPad or an Android tablet, a thread, settings, forms and their bottom buttons keep to one centered reading column. The tab lists sit under their large titles at full width, as do code, diffs and conflicts. iPad shows the tabs as a sidebar. On a window at least 900 points wide (an iPad or Android tablet in landscape, a 13-inch iPad either way) an open thread sits beside the list it was opened from, the thread list or **Needs you**, and a pull request beside the pull request list. Picking another item there swaps it in place, and the open one stays marked. Narrower windows show one screen at a time. Screens rotate and follow Split View and resizable windows.

A viewer pairing can read and answer requests but change nothing. A device's access lapses after 30 days without use, unless the host sets another time.

## Notifications

Turn on **Notifications on this phone** in **Settings → Notifications**. The same page holds each host's **Reach me on**, a switch per kind of event and **Quiet hours** ([how notices reach you](../../docs/guide/needs-you.md#how-notices-reach-you)). Pushes never carry prompts or transcript text. An artifact's notification carries the words that artifact sends, and only from an artifact you allowed to notify.

On iOS, **Live Activities** in **Settings → Notifications** shows running and waiting counts on the Lock Screen and in the Dynamic Island.

`google-services.json` for the official app is committed. A fork builds against its own projects with `EXPO_PUBLIC_EAS_PROJECT_ID=<id>` and `RAMU_GOOGLE_SERVICES_FILE=<path>`. Background Live Activity updates need an APNs key on each host (`RAMU_APNS_KEY_PATH`, `RAMU_APNS_KEY_ID`, `RAMU_APNS_TEAM_ID`). Delivery needs a physical phone and a signed build. See [Expo push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/).

## Development

- Install a development build once: `pnpm --filter @ramu/mobile eas:ios` or `eas:android`, or locally `build:ios` or `build:android`.
- `pnpm dev:mobile` starts Metro on every interface and prints a launch link per LAN or VPN address. `pnpm --filter @ramu/mobile dev:go` previews the layout in Expo Go, without pairing or native features.
- Add native modules with `pnpm --filter @ramu/mobile exec expo install …`, and rebuild the development client after native changes.
- Keep `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` aligned with the Expo SDK.
- Android needs JDK 21, and prebuild gives Gradle a 6 GB heap because the development client's dex merge runs out of memory in less. WebRTC needs a narrow R8 exclusion, applied at prebuild. Recheck it when upgrading WebRTC.
- iOS uses a small `react-native-screens` patch for the native scroll-edge header.

```sh
pnpm --filter @ramu/mobile test
pnpm --filter @ramu/mobile typecheck
pnpm --filter @ramu/mobile web   # phone-sized browser preview
pnpm --filter @ramu/mobile build:browser   # Ramu in a browser, as published
```
