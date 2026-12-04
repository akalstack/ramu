# Packaging

Electron Forge builds the desktop installers. Official releases are built by `.github/workflows/release.yml` for macOS arm64 and x64 and Linux x64 and arm64, each with SHA-256 checksums. CI also builds a Windows x64 Squirrel installer (`Ramu-Setup.exe`) on every push, installs it silently, checks that the installed app starts and stays up, uninstalls it, and keeps the setup program as the `windows-installer` artifact. The release workflow does the same and attaches the setup program with the full update package (`ramu-<version>-full.nupkg`) and its `RELEASES` index; a failure there does not hold back the macOS and Linux installers. The Windows installer is signed through SignPath once its settings are in place ([Sign a Windows build](#sign-a-windows-build)); until then it is unsigned and Windows asks before running it. Nobody has yet tried it on a real machine ([roadmap](../roadmap.md#to-build)).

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

To build only one Linux format, pass a maker: `pnpm make --targets=@electron-forge/maker-deb`. The AppImage maker downloads the AppImage runtime for the target architecture from GitHub. Running an AppImage needs FUSE 2: `sudo apt install libfuse2t64` on Ubuntu 24.04 and later, `libfuse2` on 22.04.

## Test a packaged build

The desktop smoke test runs against a packaged app when you point it at the executable:

```sh
RAMU_PACKAGED_EXECUTABLE="$PWD/dist/Ramu-darwin-arm64/Ramu.app/Contents/MacOS/Ramu" pnpm test:desktop-smoke
```

On Linux, `scripts/smoke/linux-deb-smoke.sh` installs the built `.deb` with `apt`, as a person would, and runs the same smoke under a virtual display (`xvfb`). CI runs it on every push. On Windows, `scripts/smoke/windows-install-smoke.ps1` runs `Ramu-Setup.exe --silent`, waits for the Start menu shortcut the app adds on install, starts the installed `Ramu.exe` with a throwaway profile and checks that it is still running after 30 seconds, then uninstalls it with `Update.exe --uninstall` and checks that the app and shortcut are gone. The smoke uses simulated providers, so live sign-in, start at login and real model calls still need a hands-on run.

## Sign a macOS build

Without signing variables the app is signed ad hoc, so its signature verifies but macOS asks the person to allow it once in **Privacy & Security**. To sign and notarize your own build, export `RAMU_SIGN_IDENTITY` (a Developer ID Application identity in your keychain) and, for notarization, `APPLE_API_KEY` (path to a `.p8` App Store Connect key), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` before `pnpm make`. Check the result with `codesign --verify --deep --strict`, `spctl --assess --type execute` and `xcrun stapler validate` on `Ramu.app`.

## Sign a Windows build

Releases are signed through [SignPath Foundation](https://signpath.org), which signs open-source projects for free with a certificate issued to SignPath Foundation. Signing stays off, and the release is built unsigned, until the repository has the `SIGNPATH_API_TOKEN` secret.

Squirrel decides what can be signed and when:

- `Ramu.exe` goes into the update package, so it is signed before the installer is built. Every Windows install, the first and each update, then runs the signed app.
- Squirrel's own `Squirrel.exe` is installed as `Update.exe`, which starts the app from its shortcuts and applies updates. It is signed in the same request, before the installer is built, and keeps Squirrel's icon because changing the icon would break the signature.
- `Ramu-Setup.exe` is built around the update package and is signed after it exists, in a second request.
- The full `.nupkg` and `RELEASES` are not signed. Updates check them against the release's `SHA256SUMS` (and Squirrel checks the SHA-1 in `RELEASES`) before installing.
- Other programs inside the app (Electron's libraries, node-pty's console helpers, ripgrep) are upstream builds and stay as their authors ship them.

SignPath Foundation signs only binaries built from the project's own source. Electron's executable and Squirrel's `Update.exe` are upstream binaries, so SignPath may sign only the setup program. Without `SIGNPATH_APP_CONFIGURATION_SLUG` the release signs just `Ramu-Setup.exe`, and the installed `Ramu.exe` and `Update.exe` stay unsigned. SmartScreen checks the program a person downloads and runs, so the signed setup program is what removes its unknown-publisher prompt. SmartScreen can still warn about a new certificate until its downloads build a reputation.

### Apply to SignPath Foundation

1. Check the [conditions](https://signpath.org/terms): an OSI-approved license (Ramu is MIT) with no proprietary parts, a released project, release builds from CI on GitHub-hosted runners, every signing request approved by a person, and multi-factor sign-in for everyone with access to SignPath and to the repository.
2. Publish a **Code signing policy** on the project's home page and on its download or release page. It names the team's roles (authors, reviewers and approvers, for example as links to the GitHub teams), carries the line "Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)", and links a privacy policy or says that Ramu sends nothing to other systems unless the person asks it to. Ramu checks GitHub for releases and connects to the providers and hosts you set up, so the policy says so.
3. Apply with the form at [signpath.org/apply](https://signpath.org/apply). Name the repository (`akalstack/ramu`), the release workflow (`.github/workflows/release.yml`) and the files to sign (`Ramu-Setup.exe`, and `Ramu.exe` and `Update.exe` if they accept upstream binaries).
4. Once approved, SignPath creates the organization and the project. In SignPath:
   - add the predefined **GitHub.com** trusted build system to the organization and link it to the project;
   - create a signing policy for releases (for example `release-signing`), with origin verification on and the approvers who approve each request;
   - create a CI user with the **Submitter** role on that policy and an API token for it;
   - create an artifact configuration for the setup program, for example `windows-installer`:

     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="Ramu-Setup.exe">
           <authenticode-sign />
         </pe-file>
       </zip-file>
     </artifact-configuration>
     ```

   - if SignPath agrees to sign the app's own files, an artifact configuration for them, for example `windows-app`:

     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="Ramu.exe">
           <authenticode-sign />
         </pe-file>
         <pe-file path="Squirrel.exe">
           <authenticode-sign />
         </pe-file>
       </zip-file>
     </artifact-configuration>
     ```

5. In the GitHub repository's **Settings → Secrets and variables → Actions**, add:

   | Name | Kind | Value |
   | --- | --- | --- |
   | `SIGNPATH_API_TOKEN` | secret | the CI user's API token |
   | `SIGNPATH_ORGANIZATION_ID` | variable | the organization ID from SignPath |
   | `SIGNPATH_PROJECT_SLUG` | variable | the project's slug |
   | `SIGNPATH_SIGNING_POLICY_SLUG` | variable | the release signing policy's slug |
   | `SIGNPATH_INSTALLER_CONFIGURATION_SLUG` | variable | the setup program's artifact configuration (`windows-installer`) |
   | `SIGNPATH_APP_CONFIGURATION_SLUG` | variable, optional | the app files' artifact configuration (`windows-app`); leave it unset to sign only the setup program |

With the secret set, the Windows release job fails if a required variable is missing, so a release never goes out unsigned by mistake; the macOS and Linux installers are not held back. Each release then sends one or two signing requests, and the job waits up to 30 minutes for an approver to approve each in SignPath. It checks the signatures with `Get-AuthenticodeSignature` before the install smoke test runs on the signed installer.

## Versions and updates

The app checks `akalstack/ramu` for published releases and skips drafts. The installed version picks the channel: a stable `vX.Y.Z` install follows stable releases only, a beta (`v0.2.0-beta.1`) follows beta, release candidate and stable releases, and an alpha follows every newer release, so a pre-release install moves toward stable and never back. The background service downloads the release file the installed app updates from and checks it against the release's `SHA256SUMS-<platform>-<arch>.txt`; the app checks it again before installing:

| Install | Updates through | How |
| --- | --- | --- |
| macOS, signed | the release ZIP | Squirrel.Mac installs it from a local feed on `127.0.0.1` that only this app knows the address of, and checks the new app's code signature. |
| Windows, from `Ramu-Setup.exe` | the release's full `.nupkg` | The app serves the verified package and a `RELEASES` index for it on the same kind of local feed; Squirrel.Windows checks its SHA-1 and size, installs it beside the running version, and **Restart** switches to it. |
| Linux AppImage | the release's AppImage for this architecture | The app copies the verified file beside the running AppImage, makes it executable, and on **Restart** renames it over the old file (one atomic step on the same disk) and starts it. The AppImage's folder must be writable. |
| Linux `.deb`, `.rpm`, AUR | the package manager | Settings shows the new release and that `apt`, `dnf` or the AUR brings it with the system's other updates, with a link to setting up Ramu's package repositories. Nothing is downloaded. |
| An unpacked ZIP, an unsigned macOS build, an AppImage in a read-only folder | by hand | Settings links to the release's file. |

Squirrel.Windows orders pre-release versions as text (`1.1.0-beta.21` becomes `1.1.0-beta21`), so it would refuse a later pre-release whose number has more digits than one already installed in the same series (`beta.99` to `beta.100`); Settings then says the update could not be applied, and that release installs from its setup program.

**Auto-update Ramu**, on by default, downloads an update but doesn't restart by itself. **Restart app** leaves threads running. When the app opens after an update and nothing is running (no agent, terminal, background command or test device), it restarts an older service itself so the two match; with anything running, the service is left alone, and **Restart app & service** switches to the bundled service, stops agents and recovers unfinished threads by the saved recovery setting.

## Package managers

Publishing a GitHub release starts one workflow per channel. Each runs again for an older tag with **Run workflow**, and a workflow whose secret is missing ends with a notice instead of failing.

| Channel | Workflow | What it does | Secret |
| --- | --- | --- | --- |
| APT and DNF at `getramu.dev/apt` and `/rpm` | `linux-repo.yml` | Builds and signs the indexes with `scripts/release/linux-repo.sh`, commits them to `apps/site/public` and deploys the site | `LINUX_REPO_GPG_KEY`; `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to deploy |
| AUR `ramu-bin` | `aur.yml` | Writes the PKGBUILD from the release's `.deb` files with `scripts/release/aur.sh` and pushes it | `AUR_SSH_KEY`: the private key of an AUR account; the first push creates the package |
| Homebrew `akalstack/tap/ramu` | `homebrew.yml` | Starts the tap's own **Update Ramu** workflow, which points `Casks/ramu.rb` at the newest release's DMGs (the tap also runs it on a schedule) | `HOMEBREW_TAP_TOKEN`: fine-grained, `akalstack/homebrew-tap` only, Actions read and write |
| winget `Akalstack.Ramu` | `winget.yml` | Opens a pull request to `microsoft/winget-pkgs` with [winget-releaser](https://github.com/vedantmgoyal9/winget-releaser), when the release has a Windows setup program | `WINGET_TOKEN`: classic, `public_repo`, from the account that owns a fork of `winget-pkgs` (set the `WINGET_FORK_USER` variable when that is not `akalstack`) |
| npm `@akalstack/ramu` | `npm-release.yml` | Stages the server and `ramu` CLI for a maintainer to approve on npmjs.com | none: npm trusted publishing |

winget-releaser only updates a package winget already has, so the first version is a pull request by hand: `node scripts/release/winget.mjs <tag> <dir>` writes its three manifests from the release's checksum, `winget validate` checks them on Windows, and they go to `manifests/a/Akalstack/Ramu/<version>/` in a fork of `microsoft/winget-pkgs`. Microsoft's validation and a moderator review it; later versions follow from the workflow.

`scripts/install.sh` is the one-line installer, served at `getramu.dev/install.sh` through a redirect to this repository's `main` branch. On macOS it checks the ZIP against `SHA256SUMS`, the Developer ID signature and team, and notarization before it replaces `Ramu.app`; on Linux it adds the APT or DNF repository, uses an AUR helper on Arch, or installs the checked AppImage. `pnpm test:scripts` runs it against a fake release.

Not offered, and why: Flathub and Snap confine an app that has to run agents, terminals and Git on the host, so Ramu would need host-escape permissions those stores review case by case. Scoop suits portable ZIPs, and the Windows release is a Squirrel setup program. The official `homebrew/cask` repository takes stable releases of projects with a following, which Ramu does not have yet; the tap serves until then. A Homebrew formula for the CLI would duplicate npm, which already builds `node-pty` for the person's Node.js.

## Phone app

The phone app is built with Expo and EAS; see [its README](../../apps/mobile/README.md#development). `pnpm --filter @ramu/mobile export:ios` and `export:android` bundle the JavaScript for each platform without a native build, a quick check that the app still bundles.
