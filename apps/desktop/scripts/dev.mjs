// `pnpm dev`: electron-vite ends with the app it started, so a relaunch would leave the new app on a dev server that is
// gone. The app exits with RELAUNCH instead, and this starts electron-vite again: a real restart, server and all.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { applyDevIcon } from './dev-icon.mjs'

const RELAUNCH = 75
const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('electron-vite/package.json')), 'bin', 'electron-vite.js')

// A terminal inside Ramu carries the running Ramu's socket, app and version. Passed on, the dev service would answer on
// that Ramu's socket and update that app. Its data folder is refused by the app itself, so a folder chosen for this
// run still works.
const INHERITED = ['RAMU_SOCKET', 'RAMU_OWNER', 'RAMU_DESKTOP_APP', 'RAMU_APP_VERSION', 'RAMU_SUPERVISOR']
const env = { ...process.env, RAMU_DEV_RELAUNCH: String(RELAUNCH) }
for (const name of INHERITED) delete env[name]

const run = () => {
  const child = spawn(process.execPath, [cli, 'dev', ...process.argv.slice(2)], { stdio: 'inherit', env })
  child.on('exit', (code, signal) => {
    if (code === RELAUNCH) return run()
    process.exit(signal ? 1 : (code ?? 0))
  })
}
applyDevIcon()
run()
