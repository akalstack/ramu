import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** An app that installed an update comes back within this long. A later start is the person's, and shows its window. */
const QUIET_WITHIN_MS = 5 * 60_000

const markerPath = (userData: string) => join(userData, 'update-restart.json')

/**
 * Notes that this app is quitting to install an update the person asked for, so the app that comes up restarts the
 * background service onto its release even while threads run; they resume. `quiet` when the service had opened this app
 * only to install: the next one then moves the service and quits, and shows no window.
 */
export function markUpdateRestart(userData: string, fromVersion: string, quiet = false): void {
  try {
    writeFileSync(markerPath(userData), JSON.stringify({ from: fromVersion, quiet, at: Date.now() }), { mode: 0o600 })
  } catch {
    // The update still installs; the service is then restarted once nothing runs.
  }
}

/** What an update asked of this start. A quiet one that moves nothing follows an install that did not take. */
export interface UpdateStart {
  restartService: boolean
  quiet: boolean
}

function readMarker(userData: string, version: string): UpdateStart {
  try {
    const { from, quiet, at } = JSON.parse(readFileSync(markerPath(userData), 'utf8')) as Record<string, unknown>
    const recent = typeof at === 'number' && Date.now() - at < QUIET_WITHIN_MS
    return { restartService: typeof from === 'string' && from !== version, quiet: quiet === true && recent }
  } catch {
    return { restartService: false, quiet: false }
  }
}

/** Whether this start is to show nothing, known before the app is ready so that it takes no place in the Dock. */
export const startsQuietly = (userData: string, version: string) => readMarker(userData, version).quiet

/** Whether this start follows such a quit, and runs another release. The note is read once. */
export function takeUpdateRestart(userData: string, version: string): UpdateStart {
  const start = readMarker(userData, version)
  rmSync(markerPath(userData), { force: true })
  return start
}
