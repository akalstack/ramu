# Ramu mobile

The iOS and Android app for a Ramu host. The host runs your agents, providers, Git and terminals, and the phone connects to it directly over HTTPS or a LAN or VPN you trust. Get it on the [App Store](https://apps.apple.com/app/id6836786013), from closed testing on Google Play, or build it from source (see [Development](#development)).

**Android is in closed testing**, so its Google Play page opens only for testers:

1. Join the [akalstack-ramu Google Group](https://groups.google.com/g/akalstack-ramu) with the Google account on your phone.
2. Open [the testing page](https://play.google.com/apps/testing/com.akalstack.ramu) with that account and choose **Become a tester**.
3. Install [Ramu from Google Play](https://play.google.com/store/apps/details?id=com.akalstack.ramu). It can take a few minutes to appear; updates then arrive as usual.

## Connect a phone

1. Start Ramu on the host (`pnpm build`, then the desktop app or `ramu serve`). Its setup shows a pairing QR code; later, the phone button at the foot of the rail, or **Connect a device…** in **Settings → Hosts and phones**, shows one. Headless: `ramu serve --listen 0.0.0.0:7788 --private-network`, then `ramu pair`. Read [remote access](../../docs/security-model.md#remote-access) first.
2. Install the app from a store. From source, install a development build once (`pnpm --filter @ramu/mobile eas:ios`, `eas:android`, or locally `build:ios`, `build:android`) and run `pnpm dev:mobile` first.
3. Open it. A phone with no host starts a short setup, one step per screen. **Look around first** (or **Skip** once paired) leaves it, and the **Pair a host** chip brings it back. A reopened app resumes at the step it left.
   1. **Welcome:** what the phone is for, and the language.
   2. **Connect:** says where the code is on the computer (the phone button at the foot of Ramu's sidebar) and that a computer signed in to the same Ramu account connects on its own.
      - **Scan QR code** pairs the moment it reads the host's code. The phone's own camera works too: the code opens getramu.dev, which opens the app (or its store page first). The host's address and code stay after `#` in that link, so the site never receives them.
      - **Sign in with your Ramu account** adds the hosts that let your account's devices in, from anywhere, and returns to the setup once one is added. A host that can't be added says why, such as choosing **This network** or **Anywhere** there.
      - **Find a computer nearby** lists hosts on the same network. Allow the phone on the host when both screens show the same six-digit number.
      - **Enter address and code** types them by hand. The host's pairing link pasted into either field fills in both, and **Paste link or code** pastes what the host's **Copy link** or **Copy code** copied.
      - **No Ramu on a computer yet?** shares the download link.
   3. **Connected:** names the host and how the phone reaches it. When it works only at home, **Reach it from anywhere** turns on [Ramu Link](../../docs/guide/remote-hosts.md#ramu-link) on that host (it needs the **settings** permission, which the step can request). When Ramu Link is full, the step says the host is on the waitlist and what to set up on the computer instead. A phone not signed in to the Ramu account is offered that too.
   4. **Notifications:** why they matter, then the system prompt, or **Not now**.
   5. **Help improve Ramu?** (only in builds that send usage data): **Share anonymous usage** or **Don't share**, with nothing chosen for you. **Settings → About** changes it later.
   6. **Done:** **Open Ramu** opens Ramu's chat on the new host.

A code over plain HTTP, or a link opened from another app, opens the form to review before pairing. If pairing fails, the screen says why and what to do next, such as asking the host for a new code.

Use the host's LAN or VPN address, never `localhost`. The host must stay awake and reachable. Once paired, the phone learns the host's other addresses and switches to one that works. It checks that it's the same host before sending any credential. On **Automatic** it uses the fastest route that answers (the local network, then a VPN, then Ramu Link) and checks again when the phone changes network or comes back to the foreground: leaving home moves it to a VPN or Ramu Link, and coming back moves it to the local network. From an encrypted route it uses the unencrypted local network only once you allow it, which **Switch network → Automatic** asks; a host you already reached on the local network counts as allowed.

## What you can do

The tabs are the desktop's places: **Threads** (with **Hosts** beside them), **Needs you**, **Pull requests**, **Issues** and **More** (**Routines** and **Artifacts**). **Settings** is the gear at the top of **Threads**.

- **Chat:** Ramu's chat on the selected host, with **Start fresh**, a host picker when several hosts are reachable, the morning brief above the message box and **Undo** for the chat's newest file chores. See [Chat](../../docs/guide/needs-you.md#chat).
- **Threads:** one card per project, standalone threads last. Swipe a thread to mark it done or archive it, with **Undo**. Each row shows the title, the latest reply (or the step while it works), and at its end the agents that worked in it, overlapping, with a breathing mark while it works or a target while a goal runs. Outside a project group a third line names the host, project and branch.
- **New thread** (in **Threads**): pick a project, **Auto**, **Standalone**, or **New project** (**Start something new** on a host with no projects), where the agent asks what to build, creates the project and moves the thread into it. See [Starting a thread yourself](../../docs/guide/needs-you.md#starting-a-thread-yourself).
- **Chat:** live transcripts, models and access, queue and steer (with **Move up** and **Move down** in a queued message's menu), stop, approvals, questions and forms, goals and helpers. An agent's question opens in a sheet over the message box, once by itself while its thread is on screen; its card in the thread opens it again and keeps what you typed, and the next waiting question opens after it. A running Claude command offers **Run in background** so the agent carries on. Terminal output, artifacts and review comments sent with a message show under it, as on the desktop. When a usage limit would move the next message to the fallback, a chip above the message box names it, and tapping it keeps the current provider for this message or this thread. Ability rows show the image or answer with **Make another** and **Use another provider**, and **Settings → Models** shows each ability's choice read-only. **Add to message** attaches a file, a photo from the library or the camera, or **Paste a picture** when one is on the clipboard. Tapping a picture in a thread opens it full screen, as Photos does: swipe sideways through the thread's other pictures, pinch or double-tap to zoom and drag around a zoomed one, swipe down to close, tap to hide the bars, and **Share** or **Save to Photos** the one on screen.
- **Needs you:** the morning brief, reminders with **Done** and **Snooze**, and what needs you across every host, plus Learned. The tab and app icon badges count what needs you.
- **Pull requests:** every pull request on every paired host, with the ones waiting on you first; the tab's badge counts those no thread on **Needs you** holds. See [Pull requests](../../docs/guide/git-hosting.md).
- **Issues:** issues from every connected tracker, with **New thread** on each. See [Issues](../../docs/guide/needs-you.md#issues).
- **More → Routines:** see, run, pause and edit routines, on any host.
- **More → Artifacts:** every artifact on your hosts, opened full screen without its thread, with the same values as the desktop. Add records offline and they sync when the host is back. **Add to Home Screen or share** shares a `ramu://artifact/…` link that opens it in Ramu. A doc's **Edit text** opens its headings, paragraphs, list items, tasks and quotes as formatted fields (or its Markdown) and saves a version marked Edited by you. **Kind** filters the list to Pages or Docs once there are both. See [Artifacts](../../docs/guide/artifacts.md).
- **Search:** threads on every host.
- **Source Control:** status, staging, commits with AI drafts, branches, sync, stashes and undo. A repository with no remote offers **Publish to GitHub** (private by default), which creates it, adds it as origin and pushes the branch. The branch's pull request shows its checks, where a connected platform reports its preview, and review state.
- **Live app:** **Live app** in a project's menu shows the latest deploy's checks as the Git host reports them, the live address watch with a switch to turn it off or on, and whether a production database address is saved. The live address and the database address are set on a computer. See [Deploying an app](../../docs/guide/deploy.md).
- **Files:** browse, view, edit and move files, and add folders and clone projects on the host. The folder picker starts from the host's home folder, root, drives and projects, and takes a typed path.
- **Terminals:** real host terminals with an extra-key rail. Hold and drag for arrow keys, and pinch to change the text size (remembered on the phone). **Copy** in the terminal's bar copies a recent command with its output, the screen, or text you select from recent output; **Paste into terminal** pastes the clipboard and asks first for more than one line. From a thread's terminal, **Add screen to chat** puts the rows on screen above the thread's message box; the agent reads them with your next message.
- **Browser and computer:** the Browser and Computer pills open full-screen viewers you can control by touch.
- **Hosts:** several hosts connect at once. Each has a switch that turns its connection off and on, keeping its pairing.
- **Devices:** **Settings → Paired computers → Devices** lists the phones and computers paired with the selected host, with their access and when each was last seen, to rename or remove one, remove the others, or show a code to connect a new one. It needs full access and the host's settings changes permission ([Manage devices from another device](../../docs/guide/remote-hosts.md#manage-devices-from-another-device)).
- **Offline:** drafts and an outbox stay on the phone and send in order when the host is back. A thread's row counts its messages waiting to send, in orange when one was refused or may not have arrived; open the thread to edit or cancel them. A thread started offline shows as its own row until it reaches the host. A send that may or may not have arrived is marked **uncertain** and never retried by itself.

On an iPad or an Android tablet, a thread, settings, forms and their bottom buttons keep to one centered reading column. The tab lists sit under their large titles at full width, as do code, diffs and conflicts. iPad shows the tabs as a sidebar. On a window at least 900 points wide (an iPad or Android tablet in landscape, a 13-inch iPad either way) an open thread sits beside the list it was opened from, the thread list or **Needs you**, and a pull request beside the pull request list. Picking another item there swaps it in place, and the open one stays marked. Narrower windows show one screen at a time. Screens rotate and follow Split View and resizable windows.

A viewer pairing can read and answer requests but change nothing. A device's access lapses after 30 days without use, unless the host sets another time.

## Notifications

Opt in under **Settings → Notifications**, with a switch per kind: needs you, failed (including a deployed app that stopped answering), finished, routine runs and artifacts. The same page holds the host's morning brief, **Reach me on**, quiet hours, the second try and muted kinds, as on the desktop. Pushes never carry prompts or transcript text. An artifact's notification carries the words that artifact sends, and only from an artifact you allowed to notify.

On iOS, **Live Activities** in **Settings → Notifications** shows running and waiting counts on the Lock Screen and in the Dynamic Island.

`google-services.json` for the official app is committed. A fork builds against its own projects with `EXPO_PUBLIC_EAS_PROJECT_ID=<id>` and `RAMU_GOOGLE_SERVICES_FILE=<path>`. Background Live Activity updates need an APNs key on each host (`RAMU_APNS_KEY_PATH`, `RAMU_APNS_KEY_ID`, `RAMU_APNS_TEAM_ID`). Delivery needs a physical phone and a signed build. See [Expo push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/).

## Development

- `pnpm dev:mobile` starts Metro on every interface and prints a launch link per LAN or VPN address. `pnpm --filter @ramu/mobile dev:go` previews the layout in Expo Go, without pairing or native features.
- Add native modules with `pnpm --filter @ramu/mobile exec expo install …`, and rebuild the development client after native changes.
- Keep `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` aligned with the Expo SDK.
- Android needs JDK 21, and prebuild gives Gradle a 6 GB heap because the development client's dex merge runs out of memory in less. WebRTC 155.0.1 needs a narrow R8 exclusion, applied at prebuild. Recheck it when upgrading WebRTC.
- iOS uses a small `react-native-screens` patch for the native scroll-edge header.

```sh
pnpm --filter @ramu/mobile test
pnpm --filter @ramu/mobile typecheck
pnpm --filter @ramu/mobile web   # phone-sized browser preview
```
