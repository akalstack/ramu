# Browser, computer use and test devices

Agents can work in a browser, on your computer's screen or apps, and on iOS Simulators and Android emulators. You can watch, take control or stop them at any time.

## Browser

**Settings → Browser** chooses the agent's browser: Ramu's integrated browser (default) or the provider's own tools.

- In Full access the agent opens tabs, reads pages and clicks, types and scrolls. Other modes ask once per turn.
- To check a responsive layout, the agent can resize a tab it controls to a phone, tablet or desktop size. The page returns to its normal layout when you take control.
- To check a page in both themes, the agent can switch a tab it controls to light or dark mode, the same setting as **Display → Appearance** in the phone's browser viewer. **System** follows the computer again.
- **Take control** pauses the agent so you can sign in or click. **Give control to agent** hands it back.
- The agent closes its own tabs when it is done, even ones an earlier turn opened, but never a tab you control.
- **Profiles:** **Default** keeps sign-ins on this host. **Temporary** is cleared after each run. **Import…** copies sign-in cookies from Chrome, Edge, Brave, Vivaldi, Arc (macOS) or Firefox into a new profile. On Windows only Firefox can be imported.
- **Engine:** **Automatic** uses the desktop app's own browser when Ramu is open on the host, and the host's Chromium otherwise (as on a headless server).
- **Downloads** need your approval first and are never opened automatically. **Uploads** take files from inside the workspace.

On the phone, the Browser pill opens a full-screen viewer. **Open on this phone** loads the page in a private browser on the phone instead. A dev server listening only on the host's `localhost` opens there too. The host opens a port for that phone alone, shown with the dev server's port under the address, and closes it when you leave the page or after 30 minutes ([Security](../security-model.md#remote-access)).

## Computer use

**Settings → Computer** is off by default, and works separately from test devices: each has its own setting, and turning one off leaves the other alone. Once on, each thread still needs a screen or app grant, and paired devices need the host's **Computer use** permission. The Computer tray lists your paired devices and whether each can watch and control. **Allow** grants that permission there, and **Devices & access** takes it back or blocks it.

- The agent calls `computer_open`, optionally naming one app. Main threads open automatically once computer use is on. Helpers ask.
- In later turns the agent can look at that computer again with `computer_observe` alone. It never takes control from you or another run this way, and never reopens a computer you stopped.
- Each click, keystroke, scroll or drag returns the screen it left, so the agent goes straight on to the next step without a separate look.
- On desktop, the header's **Computer** button (⌘⌥M) opens the viewer. While you control the screen, your clicks and keys go to it. Escape returns the keyboard to Ramu.
- On the phone, tap, hold, drag and pinch work like a remote desktop, with a keyboard button for text.
- A thread can use a computer, a test device and the browser at once. **Computer** always opens the computer. Each has its own viewer, control, pill or row, and **Stop**.
- **Stop the agent** and **Stop computer use** are always one tap away.
- Several threads can watch the same screen, but only one acts on the main display at a time, since it has one pointer and keyboard. Apps work in the background, so threads can act in different apps at once, but one app takes one thread at a time. A thread that finds the display or app busy waits and tries again, and the other thread's claim lapses when its run ends or after 45 seconds without an action. Your own input always wins.

macOS needs the Open Computer Use tool: **Install & set up** installs it and asks for Accessibility and Screen Recording.

## Test devices

**Settings → Test devices** lets agents check an app on an iOS Simulator or Android emulator on the host. Each thread gets a fresh device that no other thread touches and keeps it across turns. Ramu keeps the device reserved until it is given back: when the thread stops, is archived or is deleted, when you press **Stop** on it, or after 30 minutes nobody used or watched it. If Simlock ends it sooner, Ramu closes its viewer and controls and tells the thread. Several Ramu profiles on one computer share Simlock, and each gives back only its own devices. The device is then deleted, so the next thread starts clean. Your own simulators and emulators are never used.

**Starting points** save repeated setup. Once a thread's device is ready (the app installed, signed in, sample data added), choose **Save as starting point** beside it under **In use**, on the desktop or phone. New devices in that project then open as a copy. Each project keeps one per platform, and saving again replaces it. Saving takes the device from its thread, even if it fails; the thread can then open another. A copy never changes the starting point, and apps start fresh on it, so only what was saved on the device carries over. Every copy holds the accounts signed in there, and any agent working in that project can use them, so sign in only with test accounts you'd give it. A thread gets a new device instead when it asks for one (to test an app's first run, for example), when it names another model or system, or when the starting point can't be used, such as after its iOS runtime is removed. Its agent is told why, and so are you under **Starting points**, where **Remove** deletes it.

Devices come from [Simlock](https://github.com/callstackincubator/simlock), which Ramu runs on the host with [agent-device](https://www.npmjs.com/package/agent-device). **Set up test devices** installs pinned releases of both in `~/.ramu/tools` with Ramu's own Node, and starts Simlock with its home in `~/.ramu/simlock`. No Homebrew, nothing system-wide. When a Ramu update moves to newer releases, press **Set up** again while no thread on the computer is using a device. **Copy command** gives you the same install for your own terminal, and **Set up** works from a paired phone too, running on the host. You install Xcode and the Android SDK yourself. Android's tools use Android Studio's own Java when you have no other.

The page opens with **Let agents use test devices** (off by default) and a status line such as "Ready on iOS and Android · 2 in use · 1 waiting" or "Needs setup: Xcode". **Setup** lists each platform as **Ready**, or lists each missing item with its fix. It uses Simlock's own check and also catches a platform with nothing for a device to run (Xcode without its iOS Simulator runtime, an Android SDK without a system image). It offers **Get Xcode** or **Get Android Studio** where one helps, and **Copy command** for a step that needs an administrator (Ramu never runs `sudo`). A platform the host can't run (iOS off an Apple silicon Mac) says so in one line. **In use** lists the threads holding a device, with **Watch** (opens Float on that thread's screen) and **Stop**, and the threads waiting for one with their place in line and **Stop waiting**. **Defaults** picks the iPhone and Android model a thread gets when it names none, from the models that can run here. **Advanced** has **Keep a spare device ready** (the next thread gets its device in about half the time, about 20 seconds instead of 40 for an iPhone on an M-series Mac, but a spare stays booted and holds memory, so it is off by default), **Devices at once** (**Automatic** follows the host's memory) and **Slim iOS Simulators** (quicker and lighter, without some system apps such as Safari). Settings search finds these, and an agent can change the defaults when you ask. When the host is full, a thread waits in line instead of failing. It shows a card with its place and **Stop waiting**, and gets a device as soon as another thread lets go. **Resources** counts each device's memory and CPU under the thread holding it.

The agent asks for a platform, and a model and system from `test_device_list` when one matters (each model lists the systems it pairs with). It installs a build from the workspace (`.app` or `.apk`), launches it, opens links, reads its logs and turns an iPhone with `test_device_rotate`, with no shell. `test_device_observe` returns a screenshot and the screen's elements on both platforms, each with a ref, its text and its centre, so the agent taps "Sign up" by its ref instead of guessing a point. `test_device_tap`, `test_device_type`, `test_device_key` (Enter, Back and Home), `test_device_scroll` and `test_device_drag` use the device, and never the computer. The `computer_*` tools reach the device only while the thread has no computer. If you press **Stop**, even while a device is opening, the agent cannot open another in that run. If Simlock restarts a crashed device, the thread is told to launch the app again.

Watching a device in the viewer, Float or on the phone plays its screen as live video (about 40 frames a second on an iPhone simulator, 30 on an Android emulator), and shows screenshots until the picture first changes. With **Take control**, your touches, drags, scrolls, Home, Back and Enter go straight to the device, landing in about a tenth of a second.

## Recordings

An agent can record its thread's test device, or a browser tab it controls, to see an animation or a quick change that a screenshot misses. Only the agent starts a recording. While it records, **Recording** and what it records show above the message box on the desktop and as a pill on the phone, with **Stop recording**. The finished video is a card in the thread with its length, its frames and the most frames in any one second. The agent looks at pictures from it, each with the time it was really on screen.

A recording never includes the computer's own screen. It stops after one minute or 60 MB, when the agent's run ends, when the device or tab closes or the screen turns, and as soon as control changes. If you take control, nothing after that is kept, even if you give it straight back. What was recorded until then becomes the video. A thread makes one recording at a time. The access a test device or tab already needs covers recording it.

## Float

**Float** on the desktop's Browser, Computer and test device trays keeps a small live view of the thread while you work elsewhere in Ramu. It also opens by itself when the agent in the thread you are looking at uses a browser, computer or test device that is not already on screen (this computer's whole display never floats by itself, since you already see it, and neither does a browser on another host's desktop app, which shares no picture). It follows what the agent uses and goes away a few seconds after the work ends. Move it, pick what it shows or put it above other apps, and it stays until you close it. Once closed, it opens by itself for that thread again only after your next message, and it never replaces a Float you opened for another thread. Drag it by its title to put it anywhere in the window (or focus the title and use the arrow keys). It keeps that place. It shows the thread's state, **Open** and Close, a chip for each screen or tab it can show, and **Stop the agent** and a **Stop** for each screen in use under ⋯. **Keep on top of other apps** moves it into a small window above every app, hidden from screen sharing by default. Turn Float off in **Settings → Threads → Float on desktop**.

The phone has no Float. Browser, Computer and test devices show as pills that open the full-screen viewer.
