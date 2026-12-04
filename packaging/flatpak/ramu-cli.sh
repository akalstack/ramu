#!/bin/bash
# The ramu command line of the app inside the Flatpak: flatpak run --command=ramu-cli dev.getramu.Ramu --help
export RAMU_USER_DATA="${RAMU_USER_DATA:-$XDG_CONFIG_HOME/Ramu}"
export ELECTRON_RUN_AS_NODE=1 RAMU_TERMINAL_COMMAND=1
exec /app/ramu/Ramu /app/ramu/resources/app/out/main/cli.js "$@"
