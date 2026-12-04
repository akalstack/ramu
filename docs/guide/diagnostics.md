# Diagnostics

**Settings → About → Keep local crash reports** is off by default (on the phone, under the host's **Background** settings). With it on, Ramu keeps a small amount of metadata about errors and crashes, plus Electron crash dumps, on this computer only. Nothing is uploaded. Restart Ramu after turning it on or off.

**Copy sanitized diagnostics** exports the metadata as JSON: platform, time, a category, an error type and a common error code. It never contains messages, file names, prompts, code or credentials. Crash dumps can hold process memory, so they are left out. **Clear diagnostics** removes the metadata.

## Anonymous usage

**Settings → About → Share anonymous usage to help improve Ramu** is off until you choose to share. Setup asks once, on its own step with two equal answers, **Share anonymous usage** and **Don't share**, and nothing chosen for you; you can change your answer there later. With it on, the host sends two events to PostHog Cloud (EU) at most once a day:

- `preferences`: the options you chose, as fixed values: project-grouped or recent thread list, learning mode, memory and recall on or off, appearance, built-in or custom theme, language, keep-awake, the number of hosts as a range, which agent providers are on, and the Ramu version, operating system and processor type.
- `features`: how many times each of a fixed list of features was used since the last send, such as starting a thread, using a worktree, committing, pushing, opening a pull request, creating a schedule, installing a skill, importing memory, applying or undoing a learned change, rewinding a thread, dictating and quoting.

Every value comes from a fixed list in `packages/shared/src/telemetry.ts`; anything else is dropped before sending. It never includes names, paths, project, repository, host or thread names, prompts, code, email addresses or your Ramu account. The only ID is a random one made for this install, replaced when you turn sharing off and on again, and PostHog is told to keep no person profile and no location. **Show what's sent** opens the exact JSON the next send will post. A build without a PostHog key says so and never sends.

The phone has its own choice, asked the same way near the end of its setup, and a switch under **Settings → About → Privacy**. It sends only a daily `preferences` event with its appearance, text size, language and number of paired hosts as a range, under its own random ID.

## Logs

Two plain-text logs stay on the computer, in Ramu's folder (`~/Library/Application Support/Ramu` on macOS, `~/.config/Ramu` on Linux):

- `background.log`: what the background service prints while it runs, such as the address it listens on and devices connecting. A pause of the service of five seconds or more is noted with the calls that were running, and so is a connection it ended, with the reason.
- `desktop-errors.log`: each call from the desktop window that failed, with its time, method, host and error. The same failure repeated within a few seconds is counted on one line. A pause of the app itself of five seconds or more is noted too. It never records what a call carried, and it moves to `desktop-errors.log.1` once it passes 2 MB.

A service started with `ramu up` writes to the system log instead: `journalctl --user -u ramu` on Linux, Console on macOS.
