# Running a development build beside the installed Ramu

You can run `pnpm dev`, a built checkout, test runs and screenshot scripts on the same computer as the Ramu you use every day. Each copy needs its own profile. `pnpm dev` also keeps worktrees and scratchpads in `~/.ramu/dev` unless `RAMU_WORKTREES` names another folder; other copies share `~/.ramu` unless you set it, except that a fake-agent or headless run, or one whose profile is in a temporary folder, keeps them inside its profile. A copy never removes what another one made there. The installed Ramu stops stray copies that share its profile, and Settings names any program holding its port.

## One service per profile

A profile is a data folder: its database, settings, paired devices and the network port saved in its settings. Only one background service may serve a profile at a time. The service locks the profile's `runtime-owner` folder with its process ID, version, path and socket. A second service on the same profile refuses to start and names the one holding it, for example:

```text
Ramu is already running for ~/Library/Application Support/Ramu (pid 20689, a development copy (1.1.0-rc.1), from ~/Projects/ramu/apps/desktop/out/main/daemon.js).
```

The installed app's service takes its profile back from a development copy, or from an older version, that holds it on another socket. When it starts, it also stops services on its profile that came from an older version, from a test run, or from a development checkout whose app has quit.

## Profiles for development builds

| How you start it | Profile |
| --- | --- |
| `pnpm dev`, or the built checkout | **Ramu Dev** (`~/Library/Application Support/Ramu Dev` on macOS, `%APPDATA%\Ramu Dev` on Windows, `~/.config/Ramu Dev` on Linux) |
| `ramu serve` from a checkout | **Ramu Dev**, unless `RAMU_USER_DATA` is set |
| `RAMU_USER_DATA=/path pnpm dev` | That folder |

Only the installed Ramu's profile uses the **Ramu folder** in your home folder (`~/Ramu`, where threads with no project keep their files). Every other profile, and any run with `RAMU_FAKE_AGENT=1` or `RAMU_E2E_HEADLESS=1`, keeps it inside the profile as `<profile>/Ramu`, so test runs and screenshot scripts never add folders to your real `~/Ramu`. `RAMU_FOLDER=/path` chooses the Ramu folder explicitly, for any profile.

A development build refuses the installed Ramu's own profile, even when a terminal inside Ramu passes `RAMU_USER_DATA` on. To use that profile anyway, quit the installed Ramu first and start the build with `RAMU_ALLOW_INSTALLED_PROFILE=1`.

## Ports

Network access listens on port 7788 by default, and each profile saves its own port. If two profiles both turn on network access, one cannot listen. **Settings → Hosts and phones** then names the program holding the port. When that program is a Ramu service on the same profile, or a stale one (an older version or a development copy left running), **Stop it** stops it so this Ramu can listen. Otherwise, quit that program or choose another port in **Reachable from**.

To reach a development copy from your phone while the installed Ramu is also on the network, give the copy another port in its own Settings.

## Test runs and screenshot scripts

Use a throwaway profile for each run, set `RAMU_E2E_HEADLESS=1`, and set `RAMU_FAKE_AGENT=1` to simulate providers:

```sh
profile=$(mktemp -d)/profile
RAMU_USER_DATA=$profile RAMU_E2E_HEADLESS=1 RAMU_FAKE_AGENT=1 npx electron apps/desktop
```

Do not pass on `RAMU_SOCKET` from the terminal you run in. Without it, the socket follows the profile.

With `RAMU_E2E_HEADLESS=1`, the background service ends when the process that started it exits, crashes or is killed. Usually that is the Electron app. If your script starts the service through another process, such as a shell or a package runner, set `RAMU_EXIT_WITH_PID` to the process ID of the script that should outlive it. When the script finishes, stop the service with `background.stop`, as `scripts/smoke/desktop-smoke.mjs` does, and remove the profile.

## Finding leftovers

To list every Ramu service on a Mac or Linux computer, with its parent process:

```sh
ps -axo pid=,ppid=,lstart=,command= | grep '[o]ut/main/daemon.js'
```

On a Mac, `ps -Eww -p <pid>` adds the service's environment, including the `RAMU_USER_DATA` profile it serves. A service whose parent is `1` and whose profile is in a temporary folder is a leftover from a test run. Stop it with `kill <pid>`.
