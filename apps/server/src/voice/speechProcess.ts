import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { SpeechError, type SpeechProblem } from './decodeAudio'

export interface SpeechJob {
  /** The engine's add-on file. */
  engine: string
  /** Left out, the engine is only loaded, which tells whether it runs on this host. */
  audio?: { path: string; model: string; language: string; limit: number }
}
export type SpeechAnswer = { text: string; seconds: number } | { problem: SpeechProblem }

/** Beside the host's own bundle: the build makes it an entry of its own (see `vite.config.ts`). */
const script = () => fileURLToPath(new URL(/* @vite-ignore */ 'speechWorker.js', import.meta.url))

/** What the engine needs of the host's environment: none of its tokens or settings. */
const PASSED = ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'LANG']

/**
 * Runs the engine once in a process of its own. A file made to break a decoder reaches nothing of the host's, and its
 * memory is free again as soon as it ends.
 */
export function runSpeech(
  job: SpeechJob,
  timeoutMs: number,
  entry = script(),
): Promise<{ text: string; seconds: number }> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: '1' }
    for (const name of PASSED) if (process.env[name]) env[name] = process.env[name]
    const child = fork(entry, [], { env, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let last = ''
    child.stderr!.on('data', (chunk: Buffer) => {
      last = (last + chunk.toString()).slice(-2000)
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new SpeechError('too-long'))
    }, timeoutMs)
    const failed = (cause: unknown) => {
      clearTimeout(timer)
      reject(new SpeechError('engine', { cause }))
    }
    child.once('error', failed)
    child.once('exit', () => failed(new Error(last.trim() || 'The speech engine stopped.')))
    child.once('message', (answer: SpeechAnswer) => {
      clearTimeout(timer)
      if ('text' in answer) resolve(answer)
      else reject(new SpeechError(answer.problem, { cause: new Error(last.trim()) }))
    })
    child.send(job, (error) => error && failed(error))
  })
}
