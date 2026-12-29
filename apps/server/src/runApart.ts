import { spawnCommand } from './agent/spawnWorker'

interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** Milliseconds after which the command is stopped; none by default. */
  timeout?: number
  /** Bytes of output kept, for each of the two streams, before the command is stopped. */
  maxBuffer?: number
  encoding?: BufferEncoding
  windowsHide?: boolean
  signal?: AbortSignal
}

/** Why a command failed, with the fields `execFile` gives its errors. */
export interface RunError extends Error {
  code: number | string | null
  killed: boolean
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
}

/**
 * `execFile` as a promise, with the process started and read on another thread (see `spawnCommand`), for commands the
 * service runs again and again while it answers calls.
 */
export function runApart(
  command: string,
  args: readonly string[],
  { timeout, maxBuffer = 1024 * 1024, encoding = 'utf8', ...options }: RunOptions = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawnCommand(command, args, { ...options, stderr: true })
    const output = { stdout: [] as Buffer[], stderr: [] as Buffer[] }
    let stopped: { message: string; code: string | null } | undefined
    let failed: (Error & { code?: string }) | undefined
    const text = (name: keyof typeof output) => Buffer.concat(output[name]).toString(encoding)
    const stop = (why: typeof stopped) => {
      stopped ??= why
      child.kill()
    }
    const timer = timeout ? setTimeout(() => stop({ message: '', code: null }), timeout) : undefined
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer)
      if (code === 0 && !stopped && !failed) return resolve({ stdout: text('stdout'), stderr: text('stderr') })
      const stderr = text('stderr')
      const message =
        failed?.message || stopped?.message || `Command failed: ${[command, ...args].join(' ')}\n${stderr}`
      reject(
        Object.assign(new Error(message), {
          code: failed?.code ?? stopped?.code ?? code,
          killed: !!stopped,
          signal,
          stdout: text('stdout'),
          stderr,
        } satisfies Omit<RunError, 'name' | 'message'>),
      )
    }
    for (const name of ['stdout', 'stderr'] as const) {
      let size = 0
      child[name]!.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBuffer)
          stop({ message: `${name} maxBuffer length exceeded`, code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })
        else output[name].push(chunk)
      })
    }
    child.once('error', (error: Error & { code?: string }) => {
      failed = error
      // One that never started says nothing more.
      if (child.pid === undefined) finish(null, null)
    })
    child.once('close', finish)
    child.stdin.on('error', () => {})
    child.stdin.end()
  })
}
