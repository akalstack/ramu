# Browser, computer use and test devices

Agents can work in a browser, on your computer's screen and apps, and on iOS Simulators and Android emulators. You can watch, take over or stop them at any time.

Nothing opens over the conversation by itself. While an agent uses a browser, computer or test device, a chip above the message box says so (with a green dot while it acts). Open it from the chip when you want to see it.

On the desktop each opens as a workspace tab beside the thread: **Browser**, **Computer** or **Test device**. The tab has the live screen under its name, one status that says who is using it with the one step that changes that beside it, **Keys** while you use it, and **Stop** under ⋯. While the agent works on the real computer, **Stop the agent** stays beside it. Closing the tab leaves it free for the agent.

**Whoever uses it has it**, on the desktop and the phone:

| The status says | What it means | The step |
| --- | --- | --- |
| **Connecting…** | There is no picture yet. | None |
| **Agent is using this page** | The agent acts now, or did in the last 10 seconds or so. | **Take over** |
| **In use on another device** | Your phone or another computer has it. | **Take over** brings it here |
| **You're using this page** | You have it while an agent's turn is open, and the agent waits. | **Let agent continue** |
| **Reconnecting…** | This device lost its connection. The page is kept for it for about 10 seconds. | None |
| Nothing | It is free: click, type or tap as usual. | None |

It says **this screen** for the computer, **this device** for a test device, and an app's name when only that app is shared: **Agent is using Notes**. In a browser it stands at the end of the address field, beside **Take over**; in a narrow pane only its dot is left, with the words in its tooltip, and **Let agent continue** says **Continue**. The address keeps its place first: tools that no longer fit beside it, such as **Keys** and **Downloads**, are under **⋯**. A small screen at the start of the address marks a browser that runs on another host, with that host's name in its tooltip.

While the agent acts, the status says what it does for a moment, such as **Agent is tapping Sign in** or **Agent is typing**. It names a button or link, never a field, and never says what is typed. The picture then also has a thin outline in the accent color, which goes when the page or screen is free.

- A page is free most of the time, even in the middle of a long turn. It is free at once when the turn ends, fails or is stopped, and when the agent waits for you or shows you the page. Opening it, or moving the pointer over it, takes nothing.
- A click or a key on a page the agent has does nothing to it. The status stands out for a moment instead.
- **Take over** works at once: the action that is running finishes first, and the ones still waiting are dropped.
- The agent takes the page back by itself once you have left it alone for 15 seconds, and looks at it again before acting. **Let agent continue** skips the wait. A click or scroll in the next three seconds is taken for a late one and does nothing.
- A page the agent asked you to act in, such as a sign-in, is yours until you answer **Done** or **I can't**, however long you take. The agent neither takes it nor reads it meanwhile, and **Done** gives it back in that one step.
- At the computer that runs the browser, a page you use stays yours while its background service is slow or restarts. A phone or another computer has about 15 seconds of silence before its page waits for it.
- When a page asks something or offers a download while the agent has it, take over in the toolbar first to answer it yourself.
- Someone at the computer itself always wins: using its mouse or keyboard pauses the agent. A screen you use from the app on that same computer stays yours until you choose **Let agent continue** or close its tab.

A dot in the accent color shows where the agent clicks, drags, scrolls or types, with a brief ring when it presses. It goes away after five seconds without an action and as soon as you take over. When a whole display is shared, the display's own pointer is already in the picture, so only the ring is added. The agent's screenshots and recordings leave the dot out.

## Browser

There is no switch to let agents use the browser: the thread's access mode decides. **Agent browser** in **Settings → Browser** picks **Ramu’s browser** (default) or **Agent’s own browser**, the provider's own tools. The phone calls them **Ramu integrated browser** and **Provider browser setup**.

- In Full access the agent opens tabs, reads pages, clicks, types and scrolls. Other modes, and helper threads, ask once per turn with an approval card.
- The agent can resize a tab to a phone, tablet or desktop size, and switch it to light or dark mode, to check a layout.
- The agent closes its own tabs when done, never one you control.
- **Limits:** 8 tabs per thread and 24 per host. When the host is low on memory, idle background tabs unload and reload when used.
- **Profiles:** **Default** keeps sign-ins on this host. **Temporary** is cleared after each run. **Import…** copies sign-in cookies from Chrome, Edge, Brave, Vivaldi, Arc (macOS) or Firefox. On Windows only Firefox can be imported. All websites of a browser profile can go in one import.
- **Import into** starts at the profile new tabs use; choose another saved profile or a new one instead. **Temporary** can't receive an import. If a saved profile already has cookies for a website you chose, Ramu lists it and keeps them unless you tick **Replace**. A replaced website gets all of its new cookies; if one can't be saved, the earlier ones are put back and the result says so. Cookies don't prove that you are signed in.
- **Cookie limit:** a profile keeps about 3,300 cookies. An import that would go past that in a saved profile is refused before anything changes: choose fewer websites or a new profile. A new profile may take more than fits, and the result says how many it could not keep.
- **Default profile and undoing an import** are in **Settings → Browser**: **Use as default** picks the profile for new tabs and agents, and moves nothing between profiles. **Remove imported sign-ins** names the imported websites and removes their cookies, including those of a website you signed in to again since. For this Ramu remembers only the websites' names and the date.
- **A new tab** shows a start page: **Running here** (this thread's own web servers), **Recent** (up to six pages closed in this thread since Ramu started, never sign-in pages or anything from **Temporary**) and the profile the tab will use. Type an address or search in the toolbar; it opens in the same tab. Nothing runs for the tab until then.
- **Use your sign-ins here** on the start page copies sign-ins from Chrome, Edge, Brave, Vivaldi, Arc or Firefox, for the websites you choose, into the profile new tabs use or another one. It shows only at the computer the host runs on, names only browsers installed there, and reads nothing before you press **Import…**. After **Not now** or an import it does not come back; **Import sign-ins** stays in the start page's profile menu and in **Settings → Browser**. The tab then uses the profile you chose, and **Use for new tabs** makes it the default.
- **On another host:** **Browser** in the panel of a project or thread there opens that host's own browser, named in the toolbar. Its pages, `localhost` and sign-ins are that host's. While the host is offline the panel says so, with **Try again**, and goes on once it is back. Browser is left out only on a view-only device and on one without the host's **Browser** permission.
- **Browser engine:** **Automatic** uses the desktop app's browser when Ramu is open on the host, and the host's Chromium otherwise. **Host Chromium** always uses the host's Chromium, so tabs and sign-ins match across the desktop, the phone and remote threads.
- When the agent wants you to see a page, the **Browser** chip changes color and its row says **Ready for you to look**. When you must act, such as signing in, the agent asks you with a button that opens the tab, plus **Done** and **I can't** ([When an agent needs you to do something](working-with-agents.md#when-an-agent-needs-you-to-do-something)).
- **Pick element** (the pointer button in the toolbar) shows the box model of whatever is under the pointer; click to pick it, or press Esc to cancel. The element joins the thread's message box as a chip such as `<button.primary> · Header.tsx`, and goes out with its markup, a stable selector, key computed styles, its size and position, a cropped picture, and its React or Vue component and source file when a development build exposes them. Picking from a tab the agent is using takes it over. Picking works in the desktop app's browser; the phone shows picked elements under sent messages.
- An agent can ask you to pick an element. The tab's pane then shows what it asks for, with **Pick element** and **Not now**, and the element goes straight to the agent, which gets the tab back.
- **With Ramu closed**, agents and your phone use the host's Chromium in the background. An agent whose tabs were in the app when it closed is told that they are gone, opens a new one, and stays in the background browser until that turn ends. That browser has its own sign-ins. The first time, Ramu downloads it, which can take a few minutes.
- Right-click a tab for **Reopen closed tab**.
- When a page does not load, the message above it says why, such as **Nothing answers at localhost:5173. Is the server running?**, and **Retry** does the same thing again. The tab stays open, and the message goes once a page loads.
- An agent reads a page as an outline: its headings, lists, tables, dialogs and controls with their state, also inside frames from other sites, such as a payment form. Opening a page or going to an address already answers with the outline, or the start of a long one. On a long page it can search, or read one part at a time. After a click or typing it is told what changed. It takes a picture only when the look matters, and can click a point on one for what has no control, such as a map or a canvas. When you ask for a picture, it saves one in `Ramu-screenshots` in your home folder and shows it in the thread. It doesn't open the browser unasked to check its own edits; ask for a visual check, or put it in the repository's instructions. It never reads passwords, one-time codes, cookies or what a form is filled with.
- **Downloads** need your approval and never open automatically. **Uploads** take files from the workspace.

On the phone, the Browser pill opens a full-screen viewer. **Open on this phone** loads the page in a private browser on the phone. A dev server listening only on the host's `localhost` works too: the host opens a port for that phone alone and closes it when you leave the page or after 30 minutes ([Security](../security-model.md#remote-access)).

While the phone controls a page, the page is laid out at the phone's width, on a host Chromium and in the desktop app's browser alike (the desktop shows that layout too until control ends). **Display → Layout → Desktop** keeps the wide layout. A page nobody drives is laid out this way as soon as you open it on the phone, unless it is on the computer's screen, so nothing moves with your first tap. Your taps there are touches: they reach a small button you touch just beside, and leave no tooltip behind. A tap made while the page changes size presses what you saw under your finger, or nothing. The Desktop layout uses a mouse.

When you use a page from another device's viewer, drag on it to move sliders and maps or select text (on the phone, hold first, then drag), right-click and the mouse's back and forward buttons work, and scrolling moves what is under the pointer.

In the viewer, pinch to zoom the page, up to five times; this needs no control and sends nothing to the website. While zoomed, drag to move around (at the picture's edge the drag scrolls the page), tap to click where you see it, and use **Fit screen** to see the whole page again. Tapping a text field on a small desktop-width page zooms in on it and keeps it above the keyboard.

## Computer use

Computer use works on macOS hosts only.

There is no switch to let agents use the computer: the thread's access mode decides. In Full access the agent opens the main display or an app at once; other modes, and helper threads, ask with an approval card first. Paired devices need the host's **Computer use** permission to watch or control it (**Settings → Hosts and phones**).

- The agent opens the computer with `computer_open`, optionally naming one app, and looks again later with `computer_observe`, which never takes control from you.
- An agent reads an app as an outline: its windows, lists, tables and controls with their state, and uses a control by name instead of guessing where it is. It gets a picture with its first look, whenever the app says little about its controls (a game or a drawing canvas), and when the look matters. The main display has only pictures. What a password field holds is never read.
- Each click, keystroke or scroll returns what it changed. In an app, dragging still goes by points on a picture.
- In an app an agent can also use a control's other actions, such as **Expand**, select words or put the cursor beside them, and search a very large window for what the outline had no room for. Older versions of Open Computer Use cannot select words; the agent is told and works another way.
- When a shared app has several windows, the agent can choose one and keep working in it while you use another. Drags work only in the app’s front window.
- On the desktop, **Computer** (⌘⌥M) opens the computer's tab or asks which screen or app to share. Click outside the screen to give the keyboard back to Ramu.
- On the phone, tap, hold, drag and pinch work like a remote desktop.
- A thread can use a computer, a test device and the browser at once, each with its own controls and **Stop**.
- Only one thread acts on the main display at a time, and one thread per app. Others wait in line (**Waiting for the screen · number 2 in line**) for up to 10 minutes, and get a fresh look at the screen when their turn comes.

**Settings → Computer** holds what the host itself needs:

- **App control:** on macOS, **Install & set up** installs the Open Computer Use tool and asks for Accessibility and Screen Recording. While a permission is missing, **Settings → What Ramu can do** says so with **Set up**.
- **Auto-update Open Computer Use** (on by default): Ramu looks for a new release a few times a day, as it does for provider CLIs, and shows the version you have and the next one. **Update to …** takes it at once.
  - Before a release is used, Ramu installs it beside the current one and checks its npm package, its signature and notarization, and that it comes from the same developer. It then starts it, checks the tools Ramu needs, and reads the list of apps once.
  - It takes over only while the Mac is unlocked and nobody is using computer use. macOS keeps the permissions you gave.
  - If a check fails, the version you have stays in use, the setting says why, and that release is not tried again by itself. If macOS would ask for a permission again, Ramu waits for you to press **Update to …** at that Mac.
  - **Go back to …** returns to the version before. A new major version waits for a Ramu release that supports it.
  - A copy you chose yourself with `RAMU_OCU_PATH` is never updated by Ramu.
- **Let app drags use your real pointer** (off by default): drags in an app can move windows and select text, and may move your pointer while the agent works.
- **Keep working while the screen is locked** (off by default): installs signed components into macOS sign-in, so it is turned on at the Mac itself.
  - Moving the mouse or pressing a key locks the Mac again and stops the agent. After that, or when it could not start, unlock the Mac once as you normally do. Ramu notices within about a minute, and the agent can work through the next lock.
  - Updating Open Computer Use does not update these components, and the lock screen keeps working with them. When they are from another release, this setting shows both versions: unlock the Mac, then turn the setting off and on again. macOS asks for the administrator password, and may ask for Accessibility and Input Monitoring for OCU Guardian again.
  - Components older than 1.1.5 cannot start while Karabiner-Elements is running. The setting says so; update the components or quit Karabiner-Elements.

## Test devices

**Settings → Test devices** (off by default) lets threads check an app on an iOS Simulator or Android emulator on a macOS host, or an Android emulator on a Linux one. Once it is on, threads open one without asking, in every access mode; helper threads ask with a card. While it is off, an agent that wants one is told so, and you get no card. Each thread gets a fresh device of its own and keeps it across turns, until the thread stops, is archived or deleted, you press **Stop**, or nobody uses it for 30 minutes. The device is then deleted. Your own simulators and emulators are never used.

An agent reads the screen as an outline, the same on iOS and Android: lists, headings, words and controls with their state. It taps, types, scrolls and drags by naming a control, waits for words to appear or go away, and is told what each action changed. It gets a picture with its first look, on screens that say little about their controls (a game), and when the look matters. What a password field holds is never read.

**Setup:** **Set up test devices** installs [Simlock](https://github.com/callstackincubator/simlock) and [agent-device](https://www.npmjs.com/package/agent-device) in `~/.ramu/tools`, with nothing system-wide. You install Xcode and the Android SDK yourself. The page lists each platform as **Ready** or names what is missing with its fix; steps that need an administrator come as **Copy command** (Ramu never runs `sudo`).

**Auto-update Simlock and agent-device** (on by default, shown while test devices are on): Ramu looks for a new Simlock a few times a day and shows the version you have and the next one. **Update to …** takes it at once.

- The two always move together: Ramu installs the agent-device that Simlock release was made for, never another.
- A small fix (0.12.0 to 0.12.1) waits a day and a larger release (0.12 to 0.13) three days, unless **Wait a day before offering updates** is off. A new major version waits for a Ramu release that supports it.
- Before switching, Ramu installs the new pair beside the current one, checks both npm packages, and checks that every command and setting it needs is still there. It then restarts Simlock on the new pair and checks that both speak the same protocol and still list your devices and starting points.
- It switches only while no thread uses, opens or waits for a device. A thread that asks for one during the switch waits a few seconds.
- If a check fails, the pair you have stays in use, the setting says why, and that release is not tried again by itself.
- **Go back to …** returns to the pair before. Starting points saved since the update can be lost, because an older Simlock may not read newer data.

**The page** also has:

- **In use:** threads holding a device, with **Watch** and **Stop**, and threads waiting in line with **Stop waiting**.
- **Defaults:** the iPhone and Android model a thread gets when it names none.
- **Devices:** **Keep a spare device ready** (faster start, uses memory), **Devices at once** and **Slim iOS Simulators**.

When the host is full, a thread waits in line instead of failing. Opening a device shows in the thread as its tool row, as the browser and the computer do, with no card of its own; its place in line and **Stop waiting** are under **In use**.

**Starting points** save repeated setup. Once a device is ready (app installed, signed in, sample data added), choose **Save as starting point** under **In use**. New devices in that repository then open as a copy. Each repository keeps one per platform. Saved sign-ins are usable by any agent in that repository, so use test accounts only. A thread gets a clean device when it asks for one or names another model or system.

**What agents do:** install a `.app` or `.apk` from the workspace, launch it, open links, read logs and rotate an iPhone, with no shell. `test_device_observe` returns a screenshot and the screen's elements, each with a ref, so the agent taps by ref instead of guessing. Taps, typing, keys, scrolls and drags go to the device, never the computer.

When you watch a device, its screen plays as live video, and your touches and keys go straight to it. Hold a tap or the mouse button for half a second or more for a long press, and use **Rotate** beside the device's buttons to turn it.

## Recordings

An agent can record its test device, or a browser tab it controls, to see an animation a screenshot misses. Only the agent starts one. While it records, **Recording** shows above the message box with **Stop recording**. The video becomes a card in the thread.

A recording never includes the computer's own screen. It stops after one minute or 60 MB, when the run ends, when the device or tab closes, or when control changes. If you take over, nothing after that is kept.

## Float

**Float** on the desktop's Browser, Computer and test device chips keeps a small live view of the thread while you work elsewhere in Ramu. Only you open it. Drag it by its title anywhere in the window; it remembers its place. **Keep on top of other apps** moves it into a small window above every app, hidden from screen sharing. Turn the button off in **Settings → Projects & threads → Float on desktop**.

In the desktop's browser and screen viewers, pinch on the trackpad (or hold Control and scroll) to zoom into the picture, up to four times, and press **Fit screen** to see it whole; nothing is sent to the host. Each click or tap you send leaves a brief ring where it went.

The phone has no Float: Browser, Computer and test devices show as pills that open a full-screen viewer.
