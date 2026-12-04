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

The script downloads the ZIP for your Mac and installs `Ramu.app` in `/Applications` (or `~/Applications` when that isn't writable) only after the file matches the release's checksum and macOS confirms Ramu's Developer ID signature and notarization; until then your installed copy stays as it is. Quit Ramu before you run it over an installed copy.

Builds are signed and notarized and update themselves (**Settings → About**). Because the app updates itself, `brew upgrade` leaves it alone; `brew upgrade --greedy` moves it too. `brew uninstall --zap --cask ramu` also removes Ramu's settings, threads and background service.

## Linux

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

On Debian and Ubuntu the script adds Ramu's signed APT repository, on Fedora and RHEL its DNF repository, and on Arch it installs `ramu-bin` with `yay` or `paru`. It asks for your password through `sudo` to add a repository. Elsewhere it downloads the AppImage to `~/.local/bin/Ramu.AppImage` after checking it against the release's checksum. Set `RAMU_INSTALL=apt`, `dnf`, `aur` or `appimage` to choose.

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

The repositories are signed with the key `DE55 0338 6280 8E58 6EA4 6C27 FE5E 25A5 B9CC AEEE` (Ramu packages), and your system's updates bring each release. Builds are for x64 and arm64. An AppImage needs FUSE 2 (`sudo apt install libfuse2t64` on Ubuntu 24.04 and later, `libfuse2` on 22.04, `sudo pacman -S fuse2` on Arch) and updates by hand: run the script again.

## Windows

Each release has a setup program for Windows x64 on [GitHub Releases](https://github.com/akalstack/ramu/releases). It isn't code-signed yet, so Windows asks before running it, and it updates by hand. winget (`winget install Akalstack.Ramu`) comes with the first approved submission.

## Phone

The iPhone and iPad app is on the [App Store](https://apps.apple.com/app/id6836786013). The Android app is in [closed testing on Google Play](../../README.md#android-closed-testing). Pair it with **Connect phone** on your computer ([mobile app](../../apps/mobile/README.md)).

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

A beta install follows beta, release candidate and stable releases; a stable install follows stable releases only ([versions and updates](../contributing/packaging.md#versions-and-updates)). Package managers install the newest release they have.

To build Ramu yourself, see [run from source](../../README.md#run-from-source).
