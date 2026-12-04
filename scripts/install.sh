#!/bin/sh
# Installs the Ramu desktop app:
#
#   curl -fsSL https://getramu.dev/install.sh | sh
#
# macOS: with Homebrew, installs the akalstack/tap/ramu cask. Otherwise it downloads the release ZIP for this Mac,
# checks it against the release's SHA256SUMS, Apple's Developer ID signature and notarization, and only then replaces
# Ramu.app, so a failed check leaves the installed app untouched. The app updates itself from then on.
# Linux: adds Ramu's signed APT or DNF repository, or installs the AUR package with yay or paru, so system updates bring
# each release. Without one of those it installs dev.getramu.Ramu from Flathub when Flathub has it, and otherwise
# downloads the AppImage and checks it against SHA256SUMS.
#
# Environment:
#   RAMU_VERSION      release to download, such as v1.1.0-beta.20 (default: the latest). Package managers always
#                     install their newest, so this picks the ZIP on macOS and the AppImage on Linux.
#   RAMU_INSTALL      macOS: auto (default), brew or zip. Linux: auto (default), apt, dnf, aur, flatpak or appimage
#   RAMU_APP_DIR      macOS: folder for Ramu.app (default: /Applications, or ~/Applications when that is not writable)
#   RAMU_BIN_DIR      AppImage: folder for Ramu.AppImage (default: ~/.local/bin)
#   RAMU_RELEASES_URL mirror of https://github.com/akalstack/ramu/releases
#   RAMU_SITE_URL     where the repository files live (default: https://getramu.dev)
set -eu

releases="${RAMU_RELEASES_URL:-https://github.com/akalstack/ramu/releases}"
site="${RAMU_SITE_URL:-https://getramu.dev}"
# Ramu's Apple Developer team: a validly signed app from anyone else is refused.
team_id=CZ63H443SZ

say() { printf '%s\n' "$*" >&2; }
fail() {
  say "ramu install: $*"
  exit 1
}

command -v curl >/dev/null 2>&1 || fail "curl is required"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT INT TERM

fetch() { curl -fsSL --retry 3 --proto '=https,file' -o "$2" "$1" || fail "could not download $1"; }

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  else
    fail "sha256sum or shasum is required"
  fi
}

# The tag to download: RAMU_VERSION, or the release GitHub marks Latest, read from where /releases/latest redirects.
resolve_tag() {
  if [ -n "${RAMU_VERSION:-}" ]; then
    tag="v${RAMU_VERSION#v}"
  else
    url="$(curl -fsSLI --retry 3 -o /dev/null -w '%{url_effective}' "$releases/latest")" ||
      fail "could not find the latest release at $releases"
    tag="${url##*/}"
  fi
  case "$tag" in
    v[0-9]*.[0-9]*.[0-9]*) ;;
    *) fail "not a release tag: $tag" ;;
  esac
  case "$tag" in
    *[!A-Za-z0-9.-]*) fail "not a release tag: $tag" ;;
  esac
  version="${tag#v}"
}

# Downloads one release file and checks it against the release's SHA256SUMS-<platform>-<arch>.txt.
download_verified() { # <platform-arch> <file name on the release> <destination>
  fetch "$releases/download/$tag/SHA256SUMS-$1.txt" "$work/SHA256SUMS"
  expected="$(awk -v name="$2" '$2 == name { print $1 }' "$work/SHA256SUMS")"
  [ -n "$expected" ] || fail "$tag has no $2"
  say "Downloading $2"
  fetch "$releases/download/$tag/$2" "$3"
  [ "$(checksum "$3")" = "$expected" ] || fail "$2 does not match its checksum; nothing was installed"
}

as_root() {
  if [ "$(id -u)" = 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    fail "this needs root: run it as root or install sudo"
  fi
}

install_brew() {
  brew install --cask akalstack/tap/ramu
  say "Installed Ramu with Homebrew. It updates itself; brew upgrade --greedy also moves it."
}

install_macos() {
  method="${RAMU_INSTALL:-auto}"
  if [ "$method" = auto ]; then
    method=zip
    # A copy already in /Applications that Homebrew did not install would make the cask refuse to install over it.
    if [ -z "${RAMU_VERSION:-}" ] && [ -z "${RAMU_APP_DIR:-}" ] && command -v brew >/dev/null 2>&1; then
      if [ ! -e /Applications/Ramu.app ] || brew list --cask ramu >/dev/null 2>&1; then method=brew; fi
    fi
  fi
  case "$method" in
    brew)
      command -v brew >/dev/null 2>&1 || fail "RAMU_INSTALL=brew needs Homebrew: https://brew.sh"
      install_brew
      ;;
    zip) install_macos_zip ;;
    *) fail "RAMU_INSTALL must be auto, brew or zip on macOS, not '$method'" ;;
  esac
}

install_macos_zip() {
  case "$(uname -m)" in
    arm64) arch=arm64 ;;
    x86_64)
      # A shell under Rosetta reports x86_64 on Apple silicon.
      if [ "$(sysctl -in sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then arch=arm64; else arch=x64; fi
      ;;
    *) fail "unsupported Mac: $(uname -m)" ;;
  esac
  resolve_tag
  zip="darwin-$arch-Ramu-darwin-$arch-$version.zip"
  download_verified "darwin-$arch" "$zip" "$work/Ramu.zip"
  mkdir "$work/app"
  ditto -x -k "$work/Ramu.zip" "$work/app" || fail "could not unpack $zip"
  app="$work/app/Ramu.app"
  [ -d "$app" ] || fail "$zip holds no Ramu.app"
  codesign --verify --deep --strict "$app" 2>/dev/null || fail "Ramu.app's signature does not verify; nothing was installed"
  team="$(codesign -dv "$app" 2>&1 | awk -F= '$1 == "TeamIdentifier" { print $2 }')"
  [ "$team" = "$team_id" ] || fail "Ramu.app is signed by team '$team', not Ramu's ($team_id); nothing was installed"
  spctl --assess --type execute "$app" 2>/dev/null || fail "macOS does not accept Ramu.app as notarized; nothing was installed"

  dir="${RAMU_APP_DIR:-}"
  if [ -z "$dir" ]; then
    if [ -w /Applications ]; then dir=/Applications; else dir="$HOME/Applications"; fi
  fi
  mkdir -p "$dir"
  target="$dir/Ramu.app"
  if [ -d "$target" ] && pgrep -x Ramu >/dev/null 2>&1; then
    fail "Ramu is running. Quit it and run this again, or update from Ramu's Settings → About."
  fi
  # The previous app stays until the new one is in place, and comes back if moving it fails.
  previous=""
  if [ -e "$target" ]; then
    previous="$dir/.Ramu.app.previous.$$"
    mv "$target" "$previous"
  fi
  if ! mv "$app" "$target"; then
    [ -z "$previous" ] || mv "$previous" "$target"
    fail "could not move Ramu.app into $dir"
  fi
  [ -z "$previous" ] || rm -rf "$previous"
  say "Installed Ramu $version in $dir. Open it from there; it updates itself."
}

install_apt() {
  fetch "$site/ramu.gpg" "$work/ramu.gpg"
  fetch "$site/ramu.sources" "$work/ramu.sources"
  as_root install -m 644 "$work/ramu.gpg" /usr/share/keyrings/ramu.gpg
  as_root install -m 644 "$work/ramu.sources" /etc/apt/sources.list.d/ramu.sources
  as_root apt-get update
  as_root apt-get install -y ramu
  say "Installed Ramu from its APT repository; apt upgrade brings each release."
}

install_dnf() {
  fetch "$site/ramu.repo" "$work/ramu.repo"
  as_root install -m 644 "$work/ramu.repo" /etc/yum.repos.d/ramu.repo
  as_root dnf install -y ramu
  say "Installed Ramu from its DNF repository; dnf upgrade brings each release."
}

install_aur() {
  [ "$(id -u)" != 0 ] || fail "AUR helpers do not run as root; run this as your own user"
  "$1" -S --needed --noconfirm ramu-bin
  say "Installed ramu-bin from the AUR; $1 -Syu brings each release."
}

install_flatpak() {
  flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
  flatpak install --user --noninteractive flathub dev.getramu.Ramu
  say "Installed Ramu from Flathub; flatpak update brings each release. What the sandbox changes:"
  say "https://github.com/akalstack/ramu/blob/main/docs/guide/install.md#flatpak"
}

# Flathub lists Ramu only once its reviewers accept it, so until then this finds nothing and the AppImage is used.
on_flathub() {
  command -v flatpak >/dev/null 2>&1 && {
    flatpak remote-info --system flathub dev.getramu.Ramu >/dev/null 2>&1 ||
      flatpak remote-info --user flathub dev.getramu.Ramu >/dev/null 2>&1
  }
}

install_appimage() {
  resolve_tag
  file="linux-$arch-Ramu-$version-$arch.AppImage"
  download_verified "linux-$arch" "$file" "$work/Ramu.AppImage"
  dir="${RAMU_BIN_DIR:-$HOME/.local/bin}"
  mkdir -p "$dir"
  chmod 755 "$work/Ramu.AppImage"
  mv "$work/Ramu.AppImage" "$dir/Ramu.AppImage"
  say "Installed Ramu $version as $dir/Ramu.AppImage. It needs FUSE 2 (libfuse2t64 on Ubuntu 24.04+, libfuse2 on 22.04)."
  say "AppImage updates are manual: run this again for a new release."
}

install_linux() {
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "unsupported Linux CPU: $(uname -m); Ramu runs on x64 and arm64" ;;
  esac
  method="${RAMU_INSTALL:-auto}"
  if [ "$method" = auto ]; then
    if [ -n "${RAMU_VERSION:-}" ]; then
      method=appimage
    elif command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
      method=apt
    elif command -v dnf >/dev/null 2>&1; then
      method=dnf
    elif command -v pacman >/dev/null 2>&1 && { command -v yay >/dev/null 2>&1 || command -v paru >/dev/null 2>&1; }; then
      method=aur
    elif on_flathub; then
      method=flatpak
    else
      method=appimage
    fi
  fi
  case "$method" in
    apt) install_apt ;;
    dnf) install_dnf ;;
    aur)
      if command -v yay >/dev/null 2>&1; then
        install_aur yay
      elif command -v paru >/dev/null 2>&1; then
        install_aur paru
      else
        fail "installing from the AUR needs yay or paru"
      fi
      ;;
    flatpak)
      command -v flatpak >/dev/null 2>&1 || fail "RAMU_INSTALL=flatpak needs flatpak: https://flathub.org/setup"
      install_flatpak
      ;;
    appimage) install_appimage ;;
    *) fail "RAMU_INSTALL must be auto, apt, dnf, aur, flatpak or appimage, not '$method'" ;;
  esac
}

case "$(uname -s)" in
  Darwin) install_macos ;;
  Linux) install_linux ;;
  MINGW* | MSYS* | CYGWIN*) fail "on Windows, download the setup program from $releases" ;;
  *) fail "unsupported system $(uname -s); see $releases" ;;
esac
