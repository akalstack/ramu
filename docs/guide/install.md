# Install and update

Install Ramu on the computer where your agents run. You also need one coding agent there: Claude Code, Codex, OpenCode, Grok Build or Antigravity ([providers](providers.md)).

## macOS

```sh
brew install --cask akalstack/tap/ramu
```

Or download the DMG for [Apple silicon](https://getramu.dev/download/mac-arm64) or [Intel](https://getramu.dev/download/mac-x64), or run the install script:

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

The script uses Homebrew when you have it. Otherwise (or with `RAMU_INSTALL=zip`) it installs `Ramu.app` in `/Applications` (or `~/Applications`), only after the download matches the release checksum and passes Apple's signature and notarization checks. Quit Ramu before running it over an installed copy.

Ramu updates itself (**Settings → About**), so `brew upgrade` skips it; `brew upgrade --greedy` updates it too. `brew uninstall --zap --cask ramu` also removes Ramu's settings, threads and background service.

## Linux

```sh
curl -fsSL https://getramu.dev/install.sh | sh
```

The script picks the best option for your system:

- Debian and Ubuntu: Ramu's signed APT repository.
- Fedora and RHEL: its DNF repository.
- Arch with `yay` or `paru`: `ramu-bin` from the AUR. It isn't published there yet, so set `RAMU_INSTALL=appimage` for now.
- Elsewhere: Flathub once it lists Ramu, otherwise the AppImage in `~/.local/bin/Ramu.AppImage`, checked against the release checksum.

Set `RAMU_INSTALL=apt`, `dnf`, `aur`, `flatpak` or `appimage` to choose. To add a repository yourself:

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

The repositories are signed with the key `DE55 0338 6280 8E58 6EA4 6C27 FE5E 25A5 B9CC AEEE`. Builds are for x64 and arm64. The AppImage needs FUSE 2 (`libfuse2t64` on Ubuntu 24.04+, `libfuse2` on 22.04, `fuse2` on Arch) and updates itself when its folder is writable.

### Flatpak

Once Flathub accepts Ramu (review pending):

```sh
flatpak install flathub dev.getramu.Ramu
```

The Flatpak sandbox changes a few things; the `.deb`, `.rpm` and AppImage have none of these limits:

- Ramu sees your home folder. Allow other repository folders with `flatpak override --user --filesystem=/srv/projects dev.getramu.Ramu`.
- Terminals and agent commands run inside the sandbox, which has Git, compilers, make and Python but not your system's programs. Agent CLIs installed in your home folder work; system-wide ones are not found.
- To run them in your own shell instead, run `flatpak override --user --env=RAMU_FLATPAK_HOST_SHELL=1 dev.getramu.Ramu` and restart Ramu. Agents then have the same access as your terminal. For a single command, use `flatpak-spawn --host <command>`.
- Starting at login and installing the `ramu` command aren't available. Use `flatpak run --command=ramu-cli dev.getramu.Ramu`.
- USB devices for phone testing need `flatpak override --user --device=all dev.getramu.Ramu`.

## Windows

Download the [setup program for Windows x64](https://getramu.dev/download/windows-x64) (every release is also on [GitHub Releases](https://github.com/akalstack/ramu/releases)) and run it. It installs for your account without administrator rights and updates itself.

**If Windows says "Windows protected your PC".** A setup program without a code signature makes Microsoft Defender SmartScreen show a blue box with the file's name and "Unknown publisher" the first time you run it. Choose **More info**, then **Run anyway**. For a signed one the box names the publisher, and SmartScreen can still ask for a while until enough people have downloaded that file.

**Check the download first.** Each release lists the SHA-256 of every Windows file under **Windows checksums** in its notes, and carries them in `SHA256SUMS-win32-x64.txt`. In PowerShell, run `Get-FileHash .\win32-x64-Ramu-Setup.exe` (use the name your browser saved) and compare the `Hash` with the release's. A different hash means the file isn't the release's: download it again from GitHub Releases.

**winget.** Once Microsoft approves the package, `winget install Akalstack.Ramu` installs and `winget upgrade Akalstack.Ramu` updates it. winget checks the same SHA-256 before it runs the setup program. Until then, use the download above.

## Phone

Get the iPhone and iPad app on the [App Store](https://apps.apple.com/app/id6836786013). Android is in closed testing ([how to join](../../apps/mobile/README.md)). Pair it from **Connect a phone** in the hosts list at the foot of the sidebar ([Connect a phone](remote-hosts.md#connect-a-phone)).

## Server without the desktop app

Run the workspace server and `ramu` CLI from npm with Node.js 26:

```sh
npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve
```

To run it as a service, see [headless server](remote-hosts.md#headless-server).

## Verify a download

Each release has a `SHA256SUMS-<platform>-<arch>.txt` file. Put it next to the download and run:

```sh
shasum -a 256 --check --ignore-missing SHA256SUMS-darwin-arm64.txt   # macOS
sha256sum --check --ignore-missing SHA256SUMS-linux-x64.txt          # Linux
```

On a Mac, `spctl` should say `source=Notarized Developer ID` and `codesign` should show `TeamIdentifier=CZ63H443SZ`:

```sh
spctl --assess --type execute --verbose /Applications/Ramu.app
codesign -dv /Applications/Ramu.app 2>&1 | grep TeamIdentifier
```

## Update channels

An alpha install follows every newer release, a beta install follows beta, release candidate and stable releases, a release candidate install follows release candidates and stable releases, and a stable install follows stable releases only. Package managers install the newest release they have.

## Moving from an earlier beta

Ramu converts data from Ramu 1.1.0-beta.23 the first time it starts: repositories, threads, routines, reviews, artifacts, memory and settings. Custom agents become your own skills. Settings exports and account backups from the earlier betas are converted on import.

- A copy of the old data is kept beside it. Once everything looks right, remove it with **Delete the earlier beta’s data** in **Settings → About**. Ramu 1.1.0-beta.23 and earlier cannot open the converted data.
- A 1.1.0 beta updates itself to the release candidate. Update your phone and other hosts too, since the earlier betas don't connect to it ([keeping hosts up to date](remote-hosts.md#keeping-hosts-up-to-date)).
- Data older than 1.1.0-beta.23 is not converted. Install 1.1.0-beta.23, open it once, then install the newest release.

To build Ramu yourself, see [Development](../../CONTRIBUTING.md#development).
