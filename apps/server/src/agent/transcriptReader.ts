import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { TranscriptJob, TranscriptRead } from './transcriptQueries'

export type WorkerRequest = 'close' | { id: number; job: TranscriptJob }
export type WorkerAnswer = { id: number; read: TranscriptRead; error?: undefined } | { id: number; error: string }

/** A read that takes longer is given up on, and the host reads for itself. */
const READ_TIMEOUT_MS = 10_000
/** A worker that keeps failing is not started again until the host is. */
const MAX_FAILURES = 3
const CLOSE_WAIT_MS = 1_000

/** Beside the host's own bundle: the build makes it an entry of its own (see `vite.config.ts`). */
const script = () => fileURLToPath(new URL(/* @vite-ignore */ 'transcriptWorker.js', import.meta.url))

/**
 * Reads transcripts on a worker thread, started at the first read. Every failure rejects that read and leaves the
 * caller to read on the host's own thread, so the worker can only ever make the host quicker, never stop it working.
 */
export class TranscriptReader {
  private worker: Worker | null = null
  private failures = 0
  private closed = false
  private next = 0
  private readonly waiting = new Map<
    number,
    { resolve(read: TranscriptRead): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }
  >()

  constructor(
    private readonly path: string,
    private readonly options: { script?: string; timeoutMs?: number; log?: (message: string) => void } = {},
  ) {}

  read(job: TranscriptJob): Promise<TranscriptRead> {
    return new Promise((resolve, reject) => {
      const worker = this.start()
      if (!worker) return reject(new Error('The transcript worker is not available.'))
      const id = ++this.next
      const timer = setTimeout(
        () => this.fail(worker, new Error('The transcript worker took too long.')),
        this.options.timeoutMs ?? READ_TIMEOUT_MS,
      )
      this.waiting.set(id, { resolve, reject, timer })
      worker.postMessage({ id, job } satisfies WorkerRequest)
    })
  }

  /** Lets the worker close its connection before the host closes its own, so the log is folded into the database. */
  async close(): Promise<void> {
    this.closed = true
    const worker = this.worker
    if (!worker) return
    this.worker = null
    this.rejectAll(new Error('The host is stopping.'))
    const ended = new Promise<void>((resolve) => worker.once('exit', () => resolve()))
    worker.postMessage('close' satisfies WorkerRequest)
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([ended, new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_WAIT_MS)))])
    clearTimeout(timer)
    await worker.terminate()
  }

  private start(): Worker | null {
    if (this.worker || this.closed || this.failures >= MAX_FAILURES) return this.worker
    try {
      const worker = new Worker(this.options.script ?? script(), {
        name: 'transcripts',
        workerData: { path: this.path },
      })
      // It never keeps a host that is otherwise done running.
      worker.unref()
      worker.on('message', (answer: WorkerAnswer) => this.answer(worker, answer))
      worker.on('error', (error) => this.fail(worker, error instanceof Error ? error : new Error(String(error))))
      worker.on('exit', (code) => this.fail(worker, new Error(`The transcript worker stopped (${code}).`)))
      this.worker = worker
    } catch (error) {
      this.failed(error instanceof Error ? error : new Error(String(error)))
    }
    return this.worker
  }

  private answer(worker: Worker, answer: WorkerAnswer): void {
    if (worker !== this.worker) return
    const waiting = this.waiting.get(answer.id)
    if (!waiting) return
    this.waiting.delete(answer.id)
    clearTimeout(waiting.timer)
    if (answer.error !== undefined) return waiting.reject(new Error(answer.error))
    this.failures = 0
    waiting.resolve(answer.read)
  }

  /** Ends this worker and every read it had; the next read starts another. */
  private fail(worker: Worker, error: Error): void {
    if (worker !== this.worker) return
    this.worker = null
    this.rejectAll(error)
    this.failed(error)
    void worker.terminate()
  }

  private failed(error: Error): void {
    this.failures++
    this.options.log?.(
      this.failures >= MAX_FAILURES
        ? `${error.message} The host reads transcripts itself until it restarts.`
        : error.message,
    )
  }

  private rejectAll(error: Error): void {
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer)
      reject(error)
    }
    this.waiting.clear()
  }
}
