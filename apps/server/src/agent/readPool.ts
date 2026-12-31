import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { ReadAnswer, ReadJob } from './readQueries'

export type WorkerRequest = 'close' | { id: number; job: ReadJob }
export type WorkerAnswer = (
  { id: number; answer: unknown; error?: undefined } | { id: number; error: string; answer?: undefined }
) & {
  /** The read left the worker large: the system gets that memory back only when the worker ends. */
  large?: boolean
}

/** Two: a long transcript read then never holds up the cost report or learning behind it. */
const POOL_SIZE = 2
/** A read that takes longer is given up on, and the host reads for itself. */
const READ_TIMEOUT_MS = 10_000
/** Workers that keep failing are not started again until the host is. */
const MAX_FAILURES = 3
const CLOSE_WAIT_MS = 1_000

/** Beside the host's own bundle: the build makes it an entry of its own (see `vite.config.ts`). */
const script = () => fileURLToPath(new URL(/* @vite-ignore */ 'readWorker.js', import.meta.url))

interface Waiting {
  worker: Worker
  resolve(answer: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

/**
 * Runs long reads (`readQueries.ts`) on worker threads, each with its own read-only connection, started as reads need
 * them. Every failure rejects that read and leaves the caller to read on the host's own thread, so the pool can only
 * ever make the host quicker, never stop it working.
 */
export class ReadPool {
  private readonly workers: Worker[] = []
  private failures = 0
  private closed = false
  private next = 0
  private readonly waiting = new Map<number, Waiting>()

  constructor(
    private readonly path: string,
    private readonly options: {
      script?: string
      size?: number
      timeoutMs?: number
      log?: (message: string) => void
    } = {},
  ) {}

  run<J extends ReadJob>(job: J): Promise<ReadAnswer<J>> {
    return new Promise((resolve, reject) => {
      const worker = this.pick()
      if (!worker) return reject(new Error('The read workers are not available.'))
      const id = ++this.next
      const timer = setTimeout(
        () => this.fail(worker, new Error('A read worker took too long.')),
        this.options.timeoutMs ?? READ_TIMEOUT_MS,
      )
      this.waiting.set(id, { worker, resolve: (answer) => resolve(answer as ReadAnswer<J>), reject, timer })
      worker.postMessage({ id, job } satisfies WorkerRequest)
    })
  }

  /** Lets each worker close its connection before the host closes its own, so the log is folded into the database. */
  async close(): Promise<void> {
    this.closed = true
    const workers = this.workers.splice(0)
    this.rejectAll(() => true, new Error('The host is stopping.'))
    await Promise.all(
      workers.map(async (worker) => {
        const ended = new Promise<void>((resolve) => worker.once('exit', () => resolve()))
        worker.postMessage('close' satisfies WorkerRequest)
        let timer: ReturnType<typeof setTimeout> | undefined
        await Promise.race([ended, new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_WAIT_MS)))])
        clearTimeout(timer)
        await worker.terminate()
      }),
    )
  }

  /** An idle worker, else a new one while there is room, else the least busy. */
  private pick(): Worker | null {
    const load = (worker: Worker) => [...this.waiting.values()].filter((entry) => entry.worker === worker).length
    const idle = this.workers.find((worker) => load(worker) === 0)
    if (idle) return idle
    if (this.workers.length < (this.options.size ?? POOL_SIZE)) {
      const started = this.start()
      if (started) return started
    }
    return this.workers.reduce<Worker | null>(
      (best, worker) => (!best || load(worker) < load(best) ? worker : best),
      null,
    )
  }

  private start(): Worker | null {
    if (this.closed || this.failures >= MAX_FAILURES) return null
    try {
      const worker = new Worker(this.options.script ?? script(), { name: 'reads', workerData: { path: this.path } })
      // It never keeps a host that is otherwise done running.
      worker.unref()
      worker.on('message', (answer: WorkerAnswer) => this.answer(worker, answer))
      worker.on('error', (error) => this.fail(worker, error instanceof Error ? error : new Error(String(error))))
      worker.on('exit', (code) => this.fail(worker, new Error(`A read worker stopped (${code}).`)))
      this.workers.push(worker)
      return worker
    } catch (error) {
      this.failed(error instanceof Error ? error : new Error(String(error)))
      return null
    }
  }

  private answer(worker: Worker, answer: WorkerAnswer): void {
    const waiting = this.waiting.get(answer.id)
    if (!waiting || waiting.worker !== worker) return
    this.waiting.delete(answer.id)
    clearTimeout(waiting.timer)
    if (answer.large) this.retire(worker)
    if (answer.error !== undefined) return waiting.reject(new Error(answer.error))
    this.failures = 0
    waiting.resolve(answer.answer)
  }

  /** Lets a worker go once nothing waits for it; the next read starts another. */
  private retire(worker: Worker): void {
    if ([...this.waiting.values()].some((entry) => entry.worker === worker)) return
    this.workers.splice(this.workers.indexOf(worker), 1)
    worker.postMessage('close' satisfies WorkerRequest)
  }

  /** Ends this worker and every read it had; the next read starts another. */
  private fail(worker: Worker, error: Error): void {
    const index = this.workers.indexOf(worker)
    if (index < 0) return
    this.workers.splice(index, 1)
    this.rejectAll((entry) => entry.worker === worker, error)
    this.failed(error)
    void worker.terminate()
  }

  private failed(error: Error): void {
    this.failures++
    this.options.log?.(
      this.failures >= MAX_FAILURES ? `${error.message} The host reads for itself until it restarts.` : error.message,
    )
  }

  private rejectAll(which: (entry: Waiting) => boolean, error: Error): void {
    for (const [id, entry] of this.waiting)
      if (which(entry)) {
        clearTimeout(entry.timer)
        this.waiting.delete(id)
        entry.reject(error)
      }
  }
}
