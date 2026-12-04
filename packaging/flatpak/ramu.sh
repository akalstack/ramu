#!/bin/bash
# Starts Ramu inside its Flatpak sandbox.
set -eu

# Electron's single-instance lock and the window's Wayland app id follow these.
export TMPDIR="$XDG_RUNTIME_DIR/app/$FLATPAK_ID"
export CHROME_DESKTOP=dev.getramu.Ramu.desktop

# The host's login shell (often /usr/bin/zsh) is not in the sandbox, so Ramu's terminals and agents would fail to start
# one. RAMU_FLATPAK_HOST_SHELL=1 runs the person's own shell on the host instead (see host-shell.sh).
if [ "${RAMU_FLATPAK_HOST_SHELL:-}" = 1 ]; then
  export SHELL=/app/libexec/ramu/host-shell
elif [ ! -x "${SHELL:-}" ]; then
  export SHELL=/bin/bash
fi

# Last on the PATH, so a Node.js in the home folder (nvm, fnm, Volta) comes first: a `node` for agent CLIs installed with
# npm, whose host Node.js in /usr is not visible here.
export PATH="$PATH:/app/libexec/ramu/node"

exec zypak-wrapper /app/ramu/Ramu "$@"
