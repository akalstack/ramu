import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const markerPath = (userData: string) => join(userData, 'update-restart.json')

/**
 * Notes that this app is quitting to install an update the person asked for, so the app that comes up restarts the
 * background service onto its release even while threads run; they resume.
 */
export function markUpdateRestart(userData: string, fromVersion: string): void {
  try {
    writeFileSync(markerPath(userData), JSON.stringify({ from: fromVersion }), { mode: 0o600 })
  } catch {
    // The update still installs; the service is then restarted once nothing runs.
  }
}

/** Whether this start follows such a quit and runs another release. The note is read once. */
export function takeUpdateRestart(userData: string, version: string): boolean {
  try {
    const { from } = JSON.parse(readFileSync(markerPath(userData), 'utf8')) as { from?: unknown }
    rmSync(markerPath(userData), { force: true })
    return typeof from === 'string' && from !== version
  } catch {
    return false
  }
}
