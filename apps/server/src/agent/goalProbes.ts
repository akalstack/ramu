import { spawn } from 'node:child_process'
import { userEnvironment } from '../userEnvironment'

export interface VerifyResult {
  ok: boolean
  code: number | null
  timedOut: boolean
  /** The end of the combined output. */
  output: string
}
/** A shell for a routine's check step. Replaceable, so tests need no processes. */
export interface GoalProbes {
  /** Runs a command in the folder; it is ended after ten minutes. */
  verify(cwd: string, command: string, signal: AbortSignal): Promise<VerifyResult>
}

const OUTPUT_KEEP = 24_000
const VERIFY_TIMEOUT_MS = 10 * 60_000

function runCommand(cwd: string, command: string, signal: AbortSignal): Promise<VerifyResult> {
  return new Promise((resolve) => {
    // Its own process group, so a timeout or Stop ends the whole test run and not only the shell around it.
    const child = spawn(command, { cwd, shell: true, detached: process.platform !== 'win32', env: userEnvironment() })
    let output = '',
      timedOut = false,
      settled = false
    const stop = () => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
    const finish = (result: VerifyResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      resolve(result)
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, VERIFY_TIMEOUT_MS)
    timer.unref()
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_KEEP)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (error) =>
      finish({ ok: false, code: null, timedOut, output: `${output}\n${error.message}`.trim() }),
    )
    child.on('close', (code) => finish({ ok: code === 0 && !timedOut && !signal.aborted, code, timedOut, output }))
  })
}

export const realGoalProbes: GoalProbes = {
  verify: runCommand,
}
