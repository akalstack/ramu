# Diagnostics

## Report a problem

When you have to work around Ramu (a stuck thread, a wait that doesn't end, an approval you didn't expect, disk filling up, a lost report, a crash or slowness), report it in a few seconds:

- On the desktop: the command palette (**Report a problem…**), **Help → Report a problem…**, or a thread's **⋯** menu, which attaches that thread.
- On the phone: a thread's action sheet, or **Settings → Diagnostics → Report a problem**.

Write one line, pick a category and press Enter. The desktop attaches a picture of the window; the phone offers your last screenshot from the past half hour.

The host adds what it knew at that moment: the app, host and phone versions, the end of `background.log` and the service's recent errors, resources (memory, CPU, swap, what waits and why, queued commands), disk use of Ramu's folders and worktrees, the attached thread's state, goal and last turn, the running threads and each repository's line to land on main. A report from the phone also carries how long its last 40 screens took to open, as numbers only. Secrets are removed the way they are from terminal output an agent reads. Everything stays on that host in `problems/` inside Ramu's folder; nothing is uploaded.

Uncaught errors in the background service, the desktop window and the phone, and a desktop window or built-in browser page that crashes, add a **Crash** entry by themselves. A window that ends because Ramu quits, updates or restarts does not. A window's entry also says how long Ramu had been open, how long ago the computer woke, and how much memory was free. The same crash again counts on its open entry instead of adding another.

A window whose page crashes opens again by itself, with the last thread, its tabs and what you were writing, as when you start Ramu. A page that could not be loaded, or does not begin to show within 20 seconds, is loaded again too. If that happens three times within two minutes, the window shows a plain page with **Open again** instead. Threads run in the background service, so they carry on either way.

**Settings → About → Diagnostics → Problems** (on the phone, **Settings → Diagnostics → Problems**) lists them newest first. Open one to read its diagnostics, mark it fixed with the commit that fixed it, or **Copy for an agent**, a Markdown brief to paste into a thread. Agents read the same log with `problems_list` and `problem_read` (see `tool_guide` topic `problems`), so you can ask a thread to fix today's open problems.

To clean the log up, **Remove** takes one problem off it, **Clear fixed** those already marked fixed and **Clear all** the whole log (on the phone, both are under **Clear**). Ramu asks first, and says how many go and from which host. Their diagnostics and screenshots are deleted with them. A removed problem that happens again is added as a new one. Agents can't clear the log, and neither can a view-only device.

## When the phone gets slower

If Ramu on the phone feels slower the longer it is open, open **Settings → Diagnostics → App memory**. It shows how much memory the app's own code holds now and held when the app started. Tap it to copy a reading for about every ten minutes of use, with how many threads were held, and paste them into your report. Pictures and web pages are kept by the system and are not counted.

## Crash reports

**Settings → About → Keep local crash reports** is off by default. With it on, Ramu keeps error metadata and Electron crash dumps on this computer only; nothing is uploaded. Restart Ramu after changing it.

**Copy sanitized diagnostics** exports the metadata as JSON (platform, time, category, error type and code), never messages, file names, prompts, code or credentials. Crash dumps are left out because they can hold process memory. **Clear diagnostics** removes the metadata.

## Anonymous usage

**Settings → About → Share anonymous usage to help improve Ramu** is off until you turn it on. With it on, the host sends two events to PostHog Cloud (EU) at most once a day:

- `preferences`: the options you chose, as fixed values, plus the Ramu version, operating system and processor type.
- `features`: how often each of a fixed list of features was used, such as starting a thread or opening a pull request.

Every value comes from a fixed list in `packages/shared/src/telemetry.ts`. It never includes names, paths, prompts, code, email addresses or your Ramu account. The only ID is random and changes when you turn sharing off and on. **Show what's sent** shows the exact JSON.

The phone asks separately during setup and has its own switch under **Settings → About → Privacy**. It sends only a daily `preferences` event.

## Logs

Two plain-text logs stay in Ramu's folder (`~/Library/Application Support/Ramu` on macOS, `~/.config/Ramu` on Linux, `%APPDATA%\Ramu` on Windows):

- `background.log`: what the background service prints, such as its address, connecting devices and each pause a window could notice, with the calls that were running and the call that held the service. Past 8 MB, Ramu keeps only its newest 2 MB.
- `desktop-errors.log`: each failed call from the desktop window, with time, method, host and error, never its content. A line that a conversation was behind its host says Ramu noticed missing replies and read them again. It rotates at 2 MB.

A service started with `ramu up` logs to the system log: `journalctl --user -u ramu` on Linux, Console on macOS.
