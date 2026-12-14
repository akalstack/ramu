import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

/** What the startup entry runs the app with: it starts the background service and quits without a window. */
export const START_SERVICE = '--start-service'
/** What `ramu start` runs the app with, on any system: the same, whether or not the service keeps running by itself. */
export const START_SERVICE_NOW = '--start-service-now'

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
/** Where Windows keeps what the person turned off under Startup apps, in Task Manager or Settings. */
const APPROVED = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'

/** Runs Windows' own `reg` with these arguments and returns what it prints; it throws when there is no such value. */
export type Reg = (args: string[]) => string

const runReg: Reg = (args) =>
  execFileSync(win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'), args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  })

/**
 * What opens the installed app after updates too. Each update installs into a folder of its own and older ones are
 * deleted, so this is the launcher Squirrel keeps above them, which opens the newest; a copy that was not installed
 * has none and opens itself.
 */
export function installedLauncher(executable: string, exists: (path: string) => boolean = existsSync): string {
  const launcher = win32.join(win32.dirname(executable), '..', win32.basename(executable))
  return exists(launcher) ? launcher : executable
}

/** The command Windows runs at sign-in. */
export function loginCommand(executable: string, exists: (path: string) => boolean = existsSync): string {
  return `"${installedLauncher(executable, exists)}" ${START_SERVICE}`
}

export function setWindowsLogin(name: string, command: string | null, reg: Reg = runReg): void {
  if (command) {
    reg(['add', RUN, '/v', name, '/t', 'REG_SZ', '/d', command, '/f'])
    // Turning it on here also undoes turning it off under Startup apps, which would otherwise still win.
    remove(APPROVED, name, reg)
    return
  }
  remove(RUN, name, reg)
  remove(APPROVED, name, reg)
}

function remove(key: string, name: string, reg: Reg) {
  if (read(key, name, reg) !== null) reg(['delete', key, '/v', name, '/f'])
}

function read(key: string, name: string, reg: Reg): string | null {
  try {
    return reg(['query', key, '/v', name])
  } catch {
    return null
  }
}

/** `blocked`: the entry is there, but the person turned it off under Startup apps. */
export function windowsLogin(name: string, reg: Reg = runReg): 'on' | 'blocked' | 'off' {
  if (read(RUN, name, reg) === null) return 'off'
  // The first byte says which: even is on, odd is off.
  const state = /REG_BINARY\s+([0-9a-f]{2})/i.exec(read(APPROVED, name, reg) ?? '')?.[1]
  return state && parseInt(state, 16) % 2 === 1 ? 'blocked' : 'on'
}
