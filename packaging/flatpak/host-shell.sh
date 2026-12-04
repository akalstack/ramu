#!/bin/bash
# With RAMU_FLATPAK_HOST_SHELL=1, Ramu's terminals and agents' shell commands run in the person's own login shell on the
# host, outside the sandbox, through flatpak-spawn --host (the org.freedesktop.Flatpak permission).
set -eu

host_shell="$(flatpak-spawn --host getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)"

args=(--host --watch-bus "--directory=$PWD")
# flatpak-spawn passes no environment of its own, so the shell gets Ramu's (the terminal type, RAMU_* for the ramu
# command, an agent's variables) except what only makes sense inside the sandbox.
while IFS= read -r -d '' entry; do
  case "${entry%%=*}" in
    PATH | SHELL | TMPDIR | container | LD_* | FLATPAK_* | ZYPAK_* | XDG_*_HOME | XDG_*_DIRS | GIO_* | GTK_* | GST_* | \
      PYTHON* | PERL* | ELECTRON_* | CHROME_DESKTOP) continue ;;
  esac
  args+=("--env=$entry")
done < <(env -0)

exec flatpak-spawn "${args[@]}" "${host_shell:-/bin/sh}" "$@"
