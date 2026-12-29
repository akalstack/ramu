import { randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  PROBLEM_STACK_MAX,
  PROBLEMS_KEPT,
  redactDiagnostics,
  sortProblems,
  stackHash,
  type Problem,
  type ProblemClient,
  type ProblemCrashInput,
  type ProblemDiagnostics,
  type ProblemReportInput,
  type ProblemSource,
  type ProblemStatus,
  type ProblemSummary,
  type ProblemVersions,
} from '@ramu/shared/problems'
import { redactSecrets } from '@ramu/shared/secrets'

const LOG_LINES = 500
/** How much of the end of the log is read for its last lines. */
const LOG_BYTES = 256 * 1024
const ERRORS_KEPT = 50
/** Longest string kept in a diagnostic section; a tool's whole output would bury the rest. */
const STRING_MAX = 4000

/** What the host knows now, each read on its own so one that fails never loses the others. */
export interface ProblemReaders {
  resources(): Promise<unknown> | unknown
  disk(): Promise<unknown> | unknown
  thread(taskId: string): Promise<unknown> | unknown
  runningThreads(): Promise<unknown> | unknown
  queuedCommands(): Promise<unknown> | unknown
}

export interface ProblemLogDeps {
  /** The folder entries live in, under the host's data folder. */
  dir: string
  /** The service's own log, whose end each entry keeps. */
  logPath: string
  versions(): Omit<ProblemVersions, 'client'>
  readers: ProblemReaders
  threadTitle(taskId: string): string | undefined
  now?: () => number
}

/** Cuts long strings in a JSON-like value, so a section stays readable. */
export function clipStrings<T>(value: T, max = STRING_MAX): T {
  const walk = (item: unknown, depth: number): unknown => {
    if (typeof item === 'string') return item.length > max ? `${item.slice(0, max)}… (${item.length - max} more)` : item
    if (!item || typeof item !== 'object' || depth > 30) return item
    if (Array.isArray(item)) return item.map((entry) => walk(entry, depth + 1))
    return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, walk(entry, depth + 1)]))
  }
  return walk(value, 0) as T
}

/** The last `lines` lines of a file, reading only its end. */
function logTail(path: string, lines: number): string[] {
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const size = fstatSync(fd).size
    const length = Math.min(size, LOG_BYTES)
    const buffer = Buffer.alloc(length)
    readSync(fd, buffer, 0, length, size - length)
    const text = buffer.toString('utf8').split('\n')
    // A read that starts mid-file starts mid-line.
    if (length < size) text.shift()
    while (text.length && !text.at(-1)) text.pop()
    return text.slice(-lines)
  } catch {
    return []
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

const errorText = (value: unknown): string => {
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/**
 * The problem log on this host: an index of entries in `index.jsonl` and each entry's diagnostics beside it, with its
 * screenshot. Reports come from the person; crashes from the service, the desktop and the phone, counted by stack hash.
 * Nothing leaves the host.
 */
export class ProblemLog {
  private entries: ProblemSummary[]
  private readonly errors: { at: number; text: string }[] = []
  private readonly now: () => number

  constructor(private readonly deps: ProblemLogDeps) {
    this.now = deps.now ?? Date.now
    mkdirSync(deps.dir, { recursive: true, mode: 0o700 })
    this.entries = this.load()
  }

  private get indexPath() {
    return join(this.deps.dir, 'index.jsonl')
  }

  private load(): ProblemSummary[] {
    try {
      return readFileSync(this.indexPath, 'utf8')
        .split('\n')
        .flatMap((line) => {
          if (!line.trim()) return []
          try {
            const entry = JSON.parse(line) as ProblemSummary
            return typeof entry.id === 'string' && typeof entry.at === 'number' ? [entry] : []
          } catch {
            // One damaged line costs that entry, not the log.
            return []
          }
        })
    } catch {
      return []
    }
  }

  private save() {
    const temporary = `${this.indexPath}.${process.pid}.tmp`
    writeFileSync(temporary, this.entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n', { mode: 0o600 })
    renameSync(temporary, this.indexPath)
  }

  private file(id: string, extension: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Unknown problem.')
    return join(this.deps.dir, `${id}.${extension}`)
  }

  private prune() {
    if (this.entries.length <= PROBLEMS_KEPT) return
    const order = [...this.entries].sort((a, b) =>
      a.status === b.status ? a.lastAt - b.lastAt : a.status === 'fixed' ? -1 : 1,
    )
    this.drop(new Set(order.slice(0, this.entries.length - PROBLEMS_KEPT).map((entry) => entry.id)))
  }

  /** Takes entries off the log, with their diagnostics and screenshots. */
  private drop(gone: ReadonlySet<string>) {
    const dropped = this.entries.filter((entry) => gone.has(entry.id))
    this.entries = this.entries.filter((entry) => !gone.has(entry.id))
    for (const { id } of dropped)
      for (const extension of ['json', 'png', 'jpg']) rmSync(this.file(id, extension), { force: true })
  }

  private add(entry: ProblemSummary, diagnostics: ProblemDiagnostics) {
    writeFileSync(this.file(entry.id, 'json'), JSON.stringify(diagnostics), { mode: 0o600 })
    this.entries.push(entry)
    this.prune()
    this.save()
  }

  /** An error the service printed, kept for the next entry's diagnostics. */
  noteError(value: unknown) {
    this.errors.push({ at: this.now(), text: redactSecrets(errorText(value)).slice(0, STRING_MAX) })
    if (this.errors.length > ERRORS_KEPT) this.errors.splice(0, this.errors.length - ERRORS_KEPT)
  }

  /** Keeps what the service prints with console.error, as it still prints it. */
  watchConsole() {
    const original = console.error.bind(console)
    console.error = (...args: unknown[]) => {
      try {
        this.noteError(args.map(errorText).join(' '))
      } catch {
        /* Keeping an error must never stop it being printed. */
      }
      original(...args)
    }
  }

  /** What can be read at once, without waiting: enough for a crash the service may not outlive. */
  private quick(client: ProblemClient | undefined, stack?: string): ProblemDiagnostics {
    return redactDiagnostics({
      collectedAt: this.now(),
      versions: { ...this.deps.versions(), ...(client ? { client } : {}) },
      log: logTail(this.deps.logPath, LOG_LINES),
      errors: [...this.errors],
      ...(stack ? { stack: stack.slice(0, PROBLEM_STACK_MAX) } : {}),
    })
  }

  private async full(client: ProblemClient | undefined, threadId?: string, stack?: string) {
    const read = async (reader: () => unknown) => {
      try {
        return clipStrings(await reader())
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) }
      }
    }
    const { readers } = this.deps
    const [resources, disk, thread, runningThreads, queuedCommands] = await Promise.all([
      read(() => readers.resources()),
      read(() => readers.disk()),
      threadId ? read(() => readers.thread(threadId)) : Promise.resolve(undefined),
      read(() => readers.runningThreads()),
      read(() => readers.queuedCommands()),
    ])
    return redactDiagnostics({
      ...this.quick(client, stack),
      resources,
      disk,
      ...(thread !== undefined ? { thread } : {}),
      runningThreads,
      queuedCommands,
    })
  }

  /** Report a problem: the person's note, with what the host knows now. */
  async report(input: ProblemReportInput): Promise<ProblemSummary> {
    const id = randomUUID()
    const at = this.now()
    const diagnostics = await this.full(input.client, input.threadId)
    if (input.outbox?.length) diagnostics.outbox = redactDiagnostics(input.outbox)
    if (input.openings?.length) diagnostics.openings = redactDiagnostics(input.openings)
    if (input.screenshot)
      writeFileSync(
        this.file(id, input.screenshot.type === 'image/png' ? 'png' : 'jpg'),
        Buffer.from(input.screenshot.data, 'base64'),
        { mode: 0o600 },
      )
    const entry: ProblemSummary = {
      id,
      at,
      lastAt: at,
      category: input.category,
      note: redactSecrets(input.note.trim()),
      status: 'open',
      source: 'person',
      count: 1,
      ...(input.threadId ? { threadId: input.threadId } : {}),
      ...(input.threadId && this.deps.threadTitle(input.threadId)
        ? { threadTitle: this.deps.threadTitle(input.threadId) }
        : {}),
      screenshot: !!input.screenshot,
    }
    this.add(entry, diagnostics)
    return entry
  }

  /**
   * A crash: counted on the open entry with the same stack hash, or a new entry. Written at once, since the service may
   * be about to exit; a crash in an app the service outlives gets the rest of the diagnostics read after.
   */
  crash(source: ProblemSource, message: string, stack: string, client?: ProblemClient): ProblemSummary {
    const cleanMessage = redactSecrets(message.trim() || 'Uncaught error').slice(0, 500)
    const hash = stackHash(cleanMessage, stack)
    const at = this.now()
    const same = this.entries.find((entry) => entry.stackHash === hash && entry.status === 'open')
    if (same) {
      same.count += 1
      same.lastAt = at
      this.save()
      return same
    }
    const entry: ProblemSummary = {
      id: randomUUID(),
      at,
      lastAt: at,
      category: 'crash',
      note: `${source}: ${cleanMessage}`,
      status: 'open',
      source,
      count: 1,
      screenshot: false,
      stackHash: hash,
    }
    this.add(entry, this.quick(client, stack))
    if (source !== 'server')
      void this.full(client, undefined, stack)
        .then((diagnostics) => {
          if (this.entries.some((kept) => kept.id === entry.id))
            writeFileSync(this.file(entry.id, 'json'), JSON.stringify(diagnostics), { mode: 0o600 })
        })
        .catch(() => {})
    return entry
  }

  /** A crash an app reported. */
  clientCrash(input: ProblemCrashInput): ProblemSummary {
    return this.crash(input.source, input.message, input.stack, input.client)
  }

  /** The service's own uncaught error. Never throws: it runs while the service is already failing. */
  serviceCrash(error: unknown) {
    try {
      const text = errorText(error)
      const message = error instanceof Error ? `${error.name}: ${error.message}` : text.split('\n')[0]!
      this.crash('server', message, text)
    } catch {
      /* The crash itself is what matters; a failed record must not replace it. */
    }
  }

  /** Every entry, newest first. */
  list(): ProblemSummary[] {
    return sortProblems(this.entries)
  }

  private summary(id: string): ProblemSummary {
    const entry = this.entries.find((item) => item.id === id)
    if (!entry) throw new Error(`There is no problem ${id}. problems_list lists them.`)
    return entry
  }

  /**
   * The person clears entries, by id so that one added since they looked stays. One already gone is no error. Returns
   * what is left, newest first.
   */
  remove(ids: readonly string[]): ProblemSummary[] {
    this.drop(new Set(ids))
    this.save()
    return this.list()
  }

  read(id: string): Problem {
    const entry = this.summary(id)
    let diagnostics: ProblemDiagnostics
    try {
      diagnostics = JSON.parse(readFileSync(this.file(id, 'json'), 'utf8')) as ProblemDiagnostics
    } catch {
      diagnostics = { collectedAt: entry.at, versions: { ...this.deps.versions() }, log: [], errors: [] }
    }
    return { ...entry, diagnostics }
  }

  screenshot(id: string): { data: string; type: 'image/png' | 'image/jpeg' } | null {
    if (!this.summary(id).screenshot) return null
    for (const [extension, type] of [
      ['png', 'image/png'],
      ['jpg', 'image/jpeg'],
    ] as const) {
      const path = this.file(id, extension)
      if (existsSync(path)) return { data: readFileSync(path).toString('base64'), type }
    }
    return null
  }

  setStatus(id: string, status: ProblemStatus, fixedIn?: string): ProblemSummary {
    const entry = this.summary(id)
    entry.status = status
    if (status === 'fixed') {
      entry.fixedAt = this.now()
      if (fixedIn?.trim()) entry.fixedIn = fixedIn.trim()
      else delete entry.fixedIn
    } else {
      delete entry.fixedAt
      delete entry.fixedIn
    }
    this.save()
    return entry
  }
}
