# Packaging

Electron Forge builds the desktop installers. `.github/workflows/release.yml` builds releases for macOS (arm64, x64), Linux (x64, arm64) and Windows (x64), each with SHA-256 checksums. CI builds, installs, starts and uninstalls the Windows setup program for every pull request and every commit on `main`. What Windows still needs is on the [roadmap](../roadmap.md#to-build).

## Build installers

```sh
pnpm install --frozen-lockfile
pnpm make                # installers for this machine's platform and architecture
pnpm make --arch=arm64   # or pick the architecture
```

`pnpm make` builds the app first and writes installers to `dist/make`. `pnpm package` builds the app bundle without installers (`dist/Ramu-<platform>-<arch>`).

| Platform | Output | Needs |
| --- | --- | --- |
| macOS | `.dmg`, ZIP | Xcode Command Line Tools |
| Linux | `.deb`, `.rpm`, AppImage, ZIP | `fakeroot` and `dpkg` (`.deb`), `rpm` (`.rpm`), `squashfs-tools` (AppImage) |
| Windows | `Ramu-Setup.exe`, ZIP | a Windows computer |

To build only one Linux format, pass a maker: `pnpm make --targets=@electron-forge/maker-deb`. The AppImage maker downloads the AppImage runtime for the target architecture from GitHub. Running an AppImage needs FUSE 2: `sudo apt install libfuse2t64` on Ubuntu 24.04 and later, `libfuse2` on 22.04.

## Test a packaged build

The desktop smoke test runs against a packaged app when you point it at the executable:

```sh
RAMU_PACKAGED_EXECUTABLE="$PWD/dist/Ramu-darwin-arm64/Ramu.app/Contents/MacOS/Ramu" pnpm test:desktop-smoke
```

On Linux, `scripts/smoke/linux-deb-smoke.sh` installs the built `.deb` with `apt`, as a person would, and runs the same smoke under a virtual display (`xvfb`). CI runs it for every pull request and every commit on `main`. On Windows, `scripts/smoke/windows-install-smoke.ps1` installs `Ramu-Setup.exe` silently, checks that the installed app starts and stays up, then uninstalls it. The smokes use simulated providers, so live sign-in and real model calls still need a hands-on run.

## Sign a macOS build

Without signing variables the app is signed ad hoc, so its signature verifies but macOS asks the person to allow it once in **Privacy & Security**. To sign and notarize your own build, export `RAMU_SIGN_IDENTITY` (a Developer ID Application identity in your keychain) and, for notarization, `APPLE_API_KEY` (path to a `.p8` App Store Connect key), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` before `pnpm make`. Check the result with `codesign --verify --deep --strict`, `spctl --assess --type execute` and `xcrun stapler validate` on `Ramu.app`.

## Sign a Windows build

Windows releases are unsigned today, so SmartScreen asks before running the setup program. No free signing service is available to Ramu: SignPath Foundation didn't approve the application, and Azure Artifact Signing (about $9.99 a month, public certificates for individuals only in the US and Canada) and a Certum open-source certificate (about €69, hardware card) are paid. The release job therefore only signs when the repository has the `SIGNPATH_API_TOKEN` secret and its `SIGNPATH_*` variables (`SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`, `SIGNPATH_INSTALLER_CONFIGURATION_SLUG`, and `SIGNPATH_APP_CONFIGURATION_SLUG` to sign `Ramu.exe` and `Update.exe`); forks, pull requests and a repository without them build an unsigned installer and need no secret. The `.nupkg` and `RELEASES` are never signed; updates check them against the release's `SHA256SUMS`.

Instead, people check the download: each release's notes list the SHA-256 of every Windows file, and winget (below) checks the hash before it runs the setup program.

### Submit to winget

Every release run writes the winget manifests, with the setup program's URL and SHA-256, into `winget-manifests-<version>.zip` on the draft release. `scripts/release/winget.mjs <tag> <dir>` writes the same files for a published release. winget doesn't require a signed installer: it checks the hash and scans the file.

`winget.yml` updates a package that is already in `microsoft/winget-pkgs`, so the first version goes in by hand, once:

1. Publish the release, then fork `microsoft/winget-pkgs`.
2. Unzip `winget-manifests-<version>.zip` into the fork's root, so the files land in `manifests/a/Akalstack/Ramu/<version>/`.
3. Run `winget validate --manifest manifests/a/Akalstack/Ramu/<version>` on Windows, and optionally `winget install --manifest <that folder>` to try it.
4. Open a pull request to `microsoft/winget-pkgs` and fix what its checks report.
5. After it merges, set the `WINGET_TOKEN` secret (a classic token with `public_repo` from the account holding the fork) and optionally `WINGET_FORK_USER`; each later release then opens its own pull request.

### Chocolatey (not built yet)

The Chocolatey community repository is free and takes unsigned installers: a package is a `.nuspec` plus a `chocolateyInstall.ps1` that downloads the release's setup program and checks its SHA-256, pushed with an API key from a free chocolatey.org account and reviewed by moderators. It is a possible next channel after winget; it needs that account, so nothing here publishes to it.

## Versions and updates

The app checks `akalstack/ramu` for published releases and skips drafts. The installed version picks the channel: a stable `vX.Y.Z` install follows stable releases only, a beta (`v0.2.0-beta.1`) follows beta, release candidate and stable releases, and an alpha follows every newer release, so a pre-release install moves toward stable and never back. The background service downloads the release file the installed app updates from and checks it against the release's `SHA256SUMS-<platform>-<arch>.txt`; the app checks it again before installing:

| Install | Updates through | How |
| --- | --- | --- |
| macOS, signed | the release ZIP | Squirrel.Mac installs it from a local feed on `127.0.0.1` that only this app knows the address of, and checks the new app's code signature. |
| Windows, from `Ramu-Setup.exe` | the release's full `.nupkg` | The app serves the verified package and a `RELEASES` index for it on the same kind of local feed; Squirrel.Windows checks its SHA-1 and size, installs it beside the running version, and **Restart** switches to it. |
| Linux AppImage | the release's AppImage for this architecture | The app copies the verified file beside the running AppImage, makes it executable, and on **Restart** renames it over the old file (one atomic step on the same disk) and starts it. The AppImage's folder must be writable. |
| Linux `.deb`, `.rpm`, AUR, Flatpak | the package manager | Settings shows the new release and that `apt`, `dnf`, the AUR or `flatpak update` brings it with the system's other updates, with a link to setting up Ramu's package repositories. Nothing is downloaded. |
| An unpacked ZIP, an unsigned macOS build, an AppImage in a read-only folder | by hand | Settings links to the release's file. |

Squirrel.Windows orders pre-release versions as text (`1.1.0-beta.21` becomes `1.1.0-beta21`), so it would refuse a later pre-release whose number has more digits than one already installed in the same series (`beta.99` to `beta.100`); Settings then says the update could not be applied, and that release installs from its setup program.

When a downloaded update installs, and what happens to running threads, is in [Background work](../guide/background-work.md).

### Check an update end to end

Each published release must carry, for every platform and architecture it builds, the file that platform updates from and its checksum list. The app reads the release list from `https://api.github.com/repos/akalstack/ramu/releases`, not `/releases/latest`, which never returns a pre-release, so there is no `latest-mac.yml` or other feed file:

| Platform | Update file | Checksums |
| --- | --- | --- |
| macOS arm64, x64 | `darwin-<arch>-Ramu-darwin-<arch>-<version>.zip` | `SHA256SUMS-darwin-<arch>.txt` |
| Windows x64 | `win32-x64-ramu-<version>-full.nupkg` (`Ramu-Setup.exe` and `RELEASES` are for new installs) | `SHA256SUMS-win32-x64.txt` |
| Linux x64, arm64 | `linux-<arch>-Ramu-<version>-<arch>.AppImage` | `SHA256SUMS-linux-<arch>.txt` |

To check an update from the previous release to a new one, once the new one is published (not a draft):

1. List the release's assets (`gh release view v<new> -R akalstack/ramu --json assets --jq '.assets[].name'`) and check each row above is there, and that each `SHA256SUMS` file names its update file exactly once.
2. Check that `curl -s 'https://api.github.com/repos/akalstack/ramu/releases?per_page=5' | jq '.[0].tag_name'` names the new release, and that `https://getramu.dev/download/<id>` redirects to its files for each download on the site.
3. On a computer with the previous release installed, open **Settings → About** and choose **Check for updates**. A release less than a day old is named but waits; **Update now** skips the wait.
4. Let it download, then choose **Restart to update**. After the restart, **Settings → About** shows the new version and threads that were running are still there. The background service restarts on the new version with it.
5. Do this on a signed macOS app (Apple silicon and Intel if you can), a Windows install from `Ramu-Setup.exe`, and an AppImage in a writable folder. On a `.deb` or `.rpm` install, Settings names the new release and `apt` or `dnf` brings it once the package repositories are updated.
6. A failed update shows its reason in **Settings → About**. **Help → Report a problem…** saves it with the end of `background.log` ([Diagnostics](../guide/diagnostics.md)).

## Package managers

Publishing a GitHub release starts one workflow per channel; each skips with a notice when its secret is missing.

| Channel | Workflow or source |
| --- | --- |
| APT and DNF at `getramu.dev/apt` and `/rpm` | `linux-repo.yml`, `scripts/release/linux-repo.sh` |
| AUR `ramu-bin` | `aur.yml`, `scripts/release/aur.sh` |
| Homebrew `akalstack/tap/ramu` | `homebrew.yml`, which runs the tap's own update workflow |
| winget `Akalstack.Ramu` | `winget.yml`; `scripts/release/winget.mjs` writes the manifests |
| Flathub `dev.getramu.Ramu` | `packaging/flatpak`, updated by Flathub's external data checker |
| npm `@akalstack/ramu` | `npm-release.yml` |

`scripts/install.sh` is the one-line installer served at `getramu.dev/install.sh`. On macOS it checks the ZIP's checksum, Developer ID signature and notarization before replacing `Ramu.app`; on Linux it adds the APT or DNF repository, uses an AUR helper on Arch, or installs the checked AppImage. `pnpm test:scripts` runs it against a fake release.

### Flathub

`packaging/flatpak` holds the Flathub manifest (`dev.getramu.Ramu.yml`), launcher scripts, desktop entry, metainfo, icon and screenshot. The Flatpak repackages each release's Linux ZIP on `org.electronjs.Electron2.BaseApp` with the freedesktop SDK as its runtime, so agents have Git, compilers and Python in the sandbox. It asks for `org.freedesktop.Flatpak` so `flatpak-spawn --host` can run the person's own shell, and turns off the login service and the `ramu` terminal command inside the sandbox (`FLATPAK_ID` is set). The [install guide](../guide/install.md#flatpak) tells people what the sandbox changes.

`node scripts/release/flatpak.mjs <tag>` points the manifest and metainfo at a release; `pnpm test:scripts` checks that they agree. To build and lint locally (Linux, or a privileged Linux container):

```sh
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user flathub org.flatpak.Builder
cd packaging/flatpak
flatpak run org.flatpak.Builder --user --install-deps-from=flathub --force-clean --repo=repo --install build dev.getramu.Ramu.yml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest dev.getramu.Ramu.yml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder repo repo
flatpak run dev.getramu.Ramu
```

The linter's `finish-args-flatpak-spawn-access` finding is expected; it needs Flathub's exception, as other development tools have.

## Phone app

The phone app is built with Expo and EAS; see [its README](../../apps/mobile/README.md#development). `pnpm --filter @ramu/mobile export:ios` and `export:android` bundle the JavaScript for each platform without a native build, a quick check that the app still bundles.

Before you submit an iOS version for review, run `pnpm release:store-pictures`. It fails when the version still shows the live version's pictures. If the app looks different by now, [take and upload new ones](pictures.md#the-stores), and replace Google Play's too: nothing checks those.

## Browser page

`pnpm --filter @ramu/mobile build:browser` builds [Ramu in a browser](../security-model.md#ramu-in-a-browser) into `apps/mobile/dist/browser`: static files, their policy in `_headers`, and their hashes in `build.json`. The same commit gives the same files on macOS and Linux. After `pnpm build`, `pnpm test:browser-page` tries them against a throwaway host behind a recording tunnel; `BROWSERS=chromium,webkit,firefox` picks the browsers, which Playwright must have installed.

The **Browser page** workflow publishes a release tag to `ramu.akalstack.com`, only when run by hand. `BROWSER_PAGE_OFFERED` in `packages/contracts/src/index.ts` says whether a version offers that address. While it is `false`, hosts and the website give no link to it, and **Draft release** doesn't ask for it. Once it is `true`, publish the page before **Draft release**, which stops a stable version until that address serves exactly its files. Turning it on reaches people with their next app update.
