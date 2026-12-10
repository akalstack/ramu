import { ComputerNotRun } from '@ramu/shared/computerBridge'
import { SCREEN_ERRORS } from '@ramu/shared/screenViewerProblem'
import { ComputerRefusal } from './session'

const KNOWN = new Set<string>(Object.values(SCREEN_ERRORS))

/**
 * A failure on its way to a person's viewer. The host's own refusals and the shared failure words go as they are; any
 * other failure (a capture tool's output, a dropped helper) goes to the log and reaches the viewer as `fallback`, so no
 * tool output or stack is shown to a person.
 */
export function forViewer(error: unknown, what: string, fallback: string = SCREEN_ERRORS.capture): Error {
  if (error instanceof ComputerRefusal || error instanceof ComputerNotRun) return error
  const message = error instanceof Error ? error.message : String(error)
  if (KNOWN.has(message)) return error instanceof Error ? error : new Error(message)
  console.warn(`[computer] ${what}: ${message}`)
  return new Error(fallback, { cause: error })
}
