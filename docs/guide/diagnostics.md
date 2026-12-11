# Diagnostics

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

Two plain-text logs stay in Ramu's folder (`~/Library/Application Support/Ramu` on macOS, `~/.config/Ramu` on Linux):

- `background.log`: what the background service prints, such as its address, connecting devices and each pause a window could notice, with the calls that were running and the call that held the service.
- `desktop-errors.log`: each failed call from the desktop window, with time, method, host and error, never its content. It rotates at 2 MB.

A service started with `ramu up` logs to the system log: `journalctl --user -u ramu` on Linux, Console on macOS.
