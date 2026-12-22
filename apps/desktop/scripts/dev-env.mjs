import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// A terminal inside Ramu carries the running Ramu's socket, app and version. Passed on, the dev service would answer on
// that Ramu's socket and update that app.
const INHERITED = ['RAMU_SOCKET', 'RAMU_OWNER', 'RAMU_DESKTOP_APP', 'RAMU_APP_VERSION', 'RAMU_SUPERVISOR']

/** The folder Electron keeps apps' data folders in. */
function appData(env, platform, home) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support')
  if (platform === 'win32') return env.APPDATA || join(home, 'AppData', 'Roaming')
  return env.XDG_CONFIG_HOME || join(home, '.config')
}

/**
 * The environment `pnpm dev` runs in. A development build has a data folder of its own ("Ramu Dev") and keeps worktrees
 * and scratchpads of its own too, so it never works in the installed Ramu's. Folders chosen for this run still work,
 * except the installed Ramu's data folder, which a terminal inside Ramu passes on.
 */
export function devEnv(parent, platform = process.platform, home = homedir()) {
  const env = { ...parent }
  for (const name of INHERITED) delete env[name]
  const data = appData(env, platform, home)
  if (!env.RAMU_USER_DATA || resolve(env.RAMU_USER_DATA) === resolve(data, 'Ramu'))
    env.RAMU_USER_DATA = join(data, 'Ramu Dev')
  env.RAMU_WORKTREES ||= join(home, '.ramu', 'dev', 'worktrees')
  return env
}
