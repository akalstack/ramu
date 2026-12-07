# Install and update

Install Ramu on the computer where your agents run. You also need one coding agent there: Claude Code, Codex, OpenCode, Cursor or Antigravity ([providers](providers.md)).

## macOS

```sh
brew install --cask akalstack/tap/ramu
```

Or run the install script, or download the DMG for [Apple silicon](https://getramu.dev/download/mac-arm64) or [Intel](https://getramu.dev/download/mac-x64):

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

With Homebrew installed, the script runs the `brew install` above. Without it (or with `RAMU_INSTALL=zip`), it downloads the ZIP for your Mac and installs `Ramu.app` in `/Applications` (or `~/Applications` when that isn't writable) only after the file matches the release's checksum and macOS confirms Ramu's Developer ID signature and notarization; until then your installed copy stays as it is. Quit Ramu before you run it over an installed copy.

Builds are signed and notarized and update themselves (**Settings → About**). Because the app updates itself, `brew upgrade` leaves it alone; `brew upgrade --greedy` moves it too. `brew uninstall --zap --cask ramu` also removes Ramu's settings, threads and background service.

## Linux

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

On Debian and Ubuntu the script adds Ramu's signed APT repository, on Fedora and RHEL its DNF repository, and on Arch it installs `ramu-bin` with `yay` or `paru`. It asks for your password through `sudo` to add a repository. Elsewhere it installs Ramu from Flathub once Flathub lists it, and otherwise downloads the AppImage to `~/.local/bin/Ramu.AppImage` after checking it against the release's checksum. Set `RAMU_INSTALL=apt`, `dnf`, `aur`, `flatpak` or `appimage` to choose.

To add a repository yourself:

```sh
# Debian and Ubuntu
sudo curl -fsSLo /usr/share/keyrings/ramu.gpg https://getramu.dev/ramu.gpg
sudo curl -fsSLo /etc/apt/sources.list.d/ramu.sources https://getramu.dev/ramu.sources
sudo apt update && sudo apt install ramu

# Fedora and RHEL
sudo curl -fsSLo /etc/yum.repos.d/ramu.repo https://getramu.dev/ramu.repo
sudo dnf install ramu

# Arch Linux, once ramu-bin is on the AUR
yay -S ramu-bin
```

The repositories are signed with the key `DE55 0338 6280 8E58 6EA4 6C27 FE5E 25A5 B9CC AEEE` (Ramu packages), and your system's updates bring each release. Builds are for x64 and arm64. An AppImage needs FUSE 2 (`sudo apt install libfuse2t64` on Ubuntu 24.04 and later, `libfuse2` on 22.04, `sudo pacman -S fuse2` on Arch) and updates itself when its folder is one you can write to, such as `~/.local/bin`.

### Flatpak

Flathub lists Ramu as `dev.getramu.Ramu` once Flathub's reviewers accept its submission, which is pending. Then:

```sh
flatpak install flathub dev.getramu.Ramu
```

`flatpak update` brings each release. The Flatpak runs inside a sandbox, which changes a few things for a coding app; the `.deb`, `.rpm` and AppImage have none of these limits:

- Ramu sees your home folder. For projects elsewhere, allow them: `flatpak override --user --filesystem=/srv/projects dev.getramu.Ramu`.
- Terminals and agents' commands run inside the sandbox, which has Git, compilers, make and Python but not the programs installed on your system (in `/usr`). Agent CLIs installed in your home folder (Claude Code's installer, npm with nvm or fnm, `~/.local/bin`) work; one installed system-wide is not found.
- To run terminals and agents' commands in your own shell on your system instead, turn on the host shell, then restart Ramu: `flatpak override --user --env=RAMU_FLATPAK_HOST_SHELL=1 dev.getramu.Ramu`. This gives agents the same access as your terminal. In a sandboxed terminal, `flatpak-spawn --host <command>` runs one command on your system.
- Starting the background service at login and installing the `ramu` command aren't available. In a terminal, run the command with `flatpak run --command=ramu-cli dev.getramu.Ramu`.
- USB devices for phone testing need `flatpak override --user --device=all dev.getramu.Ramu`.

## Windows

Each release has a setup program for Windows x64 on [GitHub Releases](https://github.com/akalstack/ramu/releases). It installs for your account without administrator rights. It isn't code-signed yet, so Windows asks before running it. Once installed, Ramu updates itself.

winget lists Ramu as `Akalstack.Ramu` once Microsoft approves its first submission, which is pending. Then:

```powershell
winget install Akalstack.Ramu
```

## Phone

The iPhone and iPad app is on the [App Store](https://apps.apple.com/app/id6836786013). The Android app is in closed testing on Google Play ([how to join](../../apps/mobile/README.md)). Pair it with **Connect a phone** in the hosts list at the foot of the sidebar, or in the command palette, on your computer ([Connect a phone](remote-hosts.md#connect-a-phone)).

## Server without the desktop app

On a server, run the workspace server and its `ramu` CLI from npm with Node.js 26:

```sh
npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve
```

To keep it running as a service, install it globally first; see [headless server](remote-hosts.md#headless-server).

## Verify a download

Every release lists a `SHA256SUMS-<platform>-<arch>.txt` file. Download it next to the installer and check:

```sh
shasum -a 256 --check --ignore-missing SHA256SUMS-darwin-arm64.txt   # macOS
sha256sum --check --ignore-missing SHA256SUMS-linux-x64.txt          # Linux
```

On a Mac, also check the app's signature and notarization. `spctl` should say `source=Notarized Developer ID`, and `codesign` should show `TeamIdentifier=CZ63H443SZ`:

```sh
spctl --assess --type execute --verbose /Applications/Ramu.app
codesign -dv /Applications/Ramu.app 2>&1 | grep TeamIdentifier
```

## Updates and channels

An alpha install follows every newer release; a beta install follows beta, release candidate and stable releases; a stable install follows stable releases only ([versions and updates](../contributing/packaging.md#versions-and-updates)). Package managers install the newest release they have.

To build Ramu yourself, see [run from source](../../README.md#run-from-source).

## Moving from Ramu 1.x

Ramu 2 converts a host's data from Ramu 1.1.0-beta.23 the first time it starts: its projects, threads, sessions, routines, reviews, artifacts, memory and settings. Custom agents become skills of your own with their instructions, and a read-only one tells the agent not to edit files; untouched `second-opinion` and `simplifier` starters turn on [Review before pull requests](working-with-agents.md#review-before-pull-requests) instead. Settings that 2.0 no longer has are dropped, and renamed ones keep their value. A settings export or Ramu account backup from 1.x is converted the same way when you import it.

Before converting, Ramu keeps a copy of the 1.x data beside it in its folder (`ramu.db.v1-backup` and `settings.json.v1-backup`). Once your threads and settings look right, delete it with **Remove the 1.x copy** in **Settings → About**. Ramu 1.x cannot open the converted data.

A 1.x beta install does not update itself to a Ramu 2 alpha, since a beta never moves back to an alpha: install Ramu 2 from [GitHub Releases](https://github.com/akalstack/ramu/releases) over it. Update the phone app and your other hosts too: Ramu 1.x and Ramu 2 do not connect to each other, and a Ramu 2 device that finds a 1.x host offers **Update this host** ([keeping hosts up to date](remote-hosts.md#keeping-hosts-up-to-date)).

Data from a release older than 1.1.0-beta.23 is not converted: Ramu says so and does not start. Install Ramu 1.1.0-beta.23, open it once so it updates your data, then install Ramu 2 again.
