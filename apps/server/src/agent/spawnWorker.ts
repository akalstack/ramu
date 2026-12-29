import { spawn, type SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { Readable, Writable } from 'node:stream'
import { Worker } from 'node:worker_threads'
import { lowerPriority } from './lowPriority'

/**
 * A provider's process as Ramu drives it: its pipes, its id once it has started, and the `spawn`, `error`, `exit`
 * and `close` events a `ChildProcess` emits. The SDK, Codex and ACP connections use only this much of one.
 */
export interface ProviderChild extends EventEmitter {
  readonly pid: number | undefined
  readonly stdin: Writable
  readonly stdout: Readable
  /** Null when its output was left out (`stderr: false`). */
  readonly stderr: Readable | null
  readonly killed: boolean
  readonly exitCode: number | null
  readonly signalCode: NodeJS.Signals | null
  kill(signal?: NodeJS.Signals): boolean
}

export interface ProviderSpawnOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  windowsHide?: boolean
  /** In a process group of its own, so everything it starts can be stopped with it. */
  detached?: boolean
  signal?: AbortSignal
  /** Whether to keep the process's error output; it is discarded otherwise. */
  stderr: boolean
}

type ToWorker =
  | {
      type: 'spawn'
      id: number
      command: string
      args: string[]
      options: Omit<SpawnOptions, 'signal' | 'stdio'> & { stderr: boolean }
    }
  | { type: 'write'; id: number; data: Uint8Array }
  | { type: 'end'; id: number }
  | { type: 'flow'; id: number; fd: 1 | 2; paused: boolean }
  | { type: 'kill'; id: number; signal: NodeJS.Signals }

interface WireError {
  message: string
  code?: string
}

type FromWorker =
  | { type: 'spawn'; id: number; pid: number | undefined }
  | { type: 'error'; id: number; error: WireError }
  | { type: 'data'; id: number; fd: 1 | 2; data: Uint8Array }
  | { type: 'eof'; id: number; fd: 1 | 2 }
  | { type: 'exit'; id: number; code: number | null; signal: NodeJS.Signals | null }
  | { type: 'close'; id: number }

// Inline so it runs the same from source, from the bundle and inside the packaged app, with nothing to resolve.
const WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads')
const { spawn } = require('node:child_process')
const children = new Map()
const post = (message, transfer) => parentPort.postMessage(message, transfer)
const wire = (error) => ({ message: String(error && error.message), ...(error && typeof error.code === 'string' ? { code: error.code } : {}) })
parentPort.on('message', (request) => {
  const { id } = request
  if (request.type === 'spawn') {
    const { stderr, ...options } = request.options
    let child
    try {
      child = spawn(request.command, request.args, { ...options, stdio: ['pipe', 'pipe', stderr ? 'pipe' : 'ignore'] })
    } catch (error) {
      post({ type: 'error', id, error: wire(error) })
      post({ type: 'close', id })
      return
    }
    children.set(id, child)
    child.on('spawn', () => post({ type: 'spawn', id, pid: child.pid }))
    child.on('error', (error) => post({ type: 'error', id, error: wire(error) }))
    child.on('exit', (code, signal) => post({ type: 'exit', id, code, signal }))
    child.on('close', () => {
      children.delete(id)
      post({ type: 'close', id })
    })
    child.stdin.on('error', () => {})
    for (const fd of [1, 2]) {
      const stream = child.stdio[fd]
      if (!stream) continue
      stream.on('error', () => {})
      stream.on('data', (chunk) => {
        // A pooled Buffer's whole backing store would be cloned; copying its bytes once lets them be handed over.
        const data = new Uint8Array(chunk)
        post({ type: 'data', id, fd, data }, [data.buffer])
      })
      stream.on('end', () => post({ type: 'eof', id, fd }))
    }
    return
  }
  const child = children.get(id)
  if (!child) return
  if (request.type === 'write') child.stdin.write(request.data)
  else if (request.type === 'end') child.stdin.end()
  else if (request.type === 'flow' && child.stdio[request.fd]) {
    if (request.paused) child.stdio[request.fd].pause()
    else child.stdio[request.fd].resume()
  }
  else if (request.type === 'kill') {
    try {
      child.kill(request.signal)
    } catch {}
  }
})
`

class WorkerChild extends EventEmitter implements ProviderChild {
  pid: number | undefined = undefined
  killed = false
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  exited = false
  readonly stdin: Writable
  readonly stdout: Readable
  readonly stderr: Readable | null
  private readonly paused = new Set<1 | 2>()

  constructor(
    private readonly launcher: SpawnWorker,
    readonly id: number,
    stderr: boolean,
  ) {
    super()
    this.stdin = new Writable({
      write: (chunk: Buffer, _encoding, callback) => {
        const data = new Uint8Array(chunk)
        this.launcher.post({ type: 'write', id, data }, [data.buffer])
        callback()
      },
      final: (callback) => {
        this.launcher.post({ type: 'end', id })
        callback()
      },
    })
    this.stdout = this.output(1)
    this.stderr = stderr ? this.output(2) : null
  }

  /**
   * Output is read on the launcher's thread as soon as the process writes it, so the process never waits on this one.
   * Only a reader that stops taking it (a paused stream) stops the launcher reading.
   */
  private output(fd: 1 | 2): Readable {
    return new Readable({
      read: () => {
        if (this.paused.delete(fd)) this.launcher.post({ type: 'flow', id: this.id, fd, paused: false })
      },
    })
  }

  data(fd: 1 | 2, data: Uint8Array): void {
    const stream = fd === 1 ? this.stdout : this.stderr
    if (!stream || stream.destroyed) return
    if (!stream.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength)) && !this.paused.has(fd)) {
      this.paused.add(fd)
      this.launcher.post({ type: 'flow', id: this.id, fd, paused: true })
    }
  }

  eof(fd: 1 | 2): void {
    const stream = fd === 1 ? this.stdout : this.stderr
    if (stream && !stream.readableEnded && !stream.destroyed) stream.push(null)
  }

  exit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exited) return
    this.exited = true
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }

  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    if (this.exited) return false
    this.killed = true
    this.launcher.post({ type: 'kill', id: this.id, signal })
    return true
  }
}

/** One thread that starts every provider process and reads its output; it starts with the first and stays. */
class SpawnWorker {
  private readonly worker: Worker
  private readonly children = new Map<number, WorkerChild>()
  private next = 0
  closed = false

  constructor(name: string) {
    this.worker = new Worker(WORKER_SOURCE, { eval: true, name })
    this.worker.on('message', (message: FromWorker) => this.receive(message))
    this.worker.on('error', (error) => this.fail(error instanceof Error ? error : new Error(String(error))))
    this.worker.on('exit', () => this.fail(new Error(`The thread that runs ${name} stopped.`)))
    this.worker.unref()
  }

  spawn(command: string, args: readonly string[], options: ProviderSpawnOptions): WorkerChild {
    const id = ++this.next
    const child = new WorkerChild(this, id, options.stderr)
    const { signal, ...rest } = options
    // A signal cannot cross threads, so this one kills on abort as `spawn` would.
    if (signal) {
      const abort = () => child.kill()
      if (signal.aborted) queueMicrotask(abort)
      else {
        signal.addEventListener('abort', abort, { once: true })
        child.once('exit', () => signal.removeEventListener('abort', abort))
      }
    }
    this.children.set(id, child)
    this.sync()
    // The thread's own environment is a copy from when it started; a process gets this one's as it is now.
    this.post({
      type: 'spawn',
      id,
      command,
      args: [...args],
      options: { ...rest, env: rest.env ?? { ...process.env } },
    })
    return child
  }

  post(message: ToWorker, transfer?: ArrayBuffer[]): void {
    if (!this.closed) this.worker.postMessage(message, transfer)
  }

  private receive(message: FromWorker): void {
    const child = this.children.get(message.id)
    if (!child) return
    switch (message.type) {
      case 'spawn':
        child.pid = message.pid
        child.emit('spawn')
        return
      case 'error':
        // One that never started sends nothing more.
        if (child.pid === undefined) {
          this.children.delete(message.id)
          this.sync()
          child.exited = true
          child.eof(1)
          child.eof(2)
        }
        child.emit('error', Object.assign(new Error(message.error.message), message.error))
        return
      case 'data':
        return child.data(message.fd, message.data)
      case 'eof':
        return child.eof(message.fd)
      case 'exit':
        return child.exit(message.code, message.signal)
      case 'close':
        this.children.delete(message.id)
        this.sync()
        child.emit('close', child.exitCode, child.signalCode)
    }
  }

  /** Running processes keep the host alive, as they would if it had started them itself. */
  private sync(): void {
    if (this.closed) return
    if (this.children.size) this.worker.ref()
    else this.worker.unref()
  }

  /** The thread held the only handles to its processes: they are ended, and each reports its exit. */
  private fail(error: Error): void {
    if (this.closed) return
    this.closed = true
    void this.worker.terminate()
    console.error(`[ramu] ${error.message}`)
    for (const child of this.children.values()) {
      if (child.pid !== undefined)
        try {
          process.kill(child.pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      child.exit(null, 'SIGKILL')
      child.eof(1)
      child.eof(2)
      child.emit('close', child.exitCode, child.signalCode)
    }
    this.children.clear()
  }
}

type Launcher = 'provider processes' | 'short commands'
const launchers = new Map<Launcher, SpawnWorker>()

function launch(on: Launcher, command: string, args: readonly string[], options: ProviderSpawnOptions): ProviderChild {
  let launcher = launchers.get(on)
  if (!launcher || launcher.closed)
    try {
      launcher = new SpawnWorker(on)
      launchers.set(on, launcher)
    } catch {
      return spawnHere(command, args, options)
    }
  return launcher.spawn(command, args, options)
}

/**
 * Starts a provider's process on a thread of its own that reads its output the moment it is written, as T3 Code does
 * on Windows, so a burst of large output (several screenshots at once) never makes the process wait while this thread
 * records and sends what came before. Where no thread can be started it is started here instead.
 */
export function spawnProvider(command: string, args: readonly string[], options: ProviderSpawnOptions): ProviderChild {
  const child = launch('provider processes', command, args, options)
  child.once('spawn', () => lowerPriority(child.pid))
  return child
}

/**
 * Starts a short command such as `git status`. Starting a process holds the thread that does it, longer the busier the
 * computer is, and lists start dozens at once: another thread starts them, apart from the one providers wait on.
 */
export function spawnCommand(command: string, args: readonly string[], options: ProviderSpawnOptions): ProviderChild {
  return launch('short commands', command, args, options)
}

function spawnHere(command: string, args: readonly string[], options: ProviderSpawnOptions): ProviderChild {
  const { stderr, ...rest } = options
  const child = spawn(command, [...args], { ...rest, stdio: ['pipe', 'pipe', stderr ? 'pipe' : 'ignore'] })
  return child as typeof child & ProviderChild
}
