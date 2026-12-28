// Files of other hosts saved to this computer's Downloads. They run here rather than in a tab, so closing the tab or
// reloading the window does not stop one.
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, open, rename, rm, stat, statfs } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileParts, type ReadPart } from '@ramu/client-runtime/hostFiles'
import type { HostDownload } from '@ramu/shared/hostDownload'
import { systemErrorCode, systemErrorKind, systemErrorMessage } from '@ramu/shared/systemErrors'
import { suggestedName } from './attachmentActions'

type Source = Pick<HostDownload, 'hostId' | 'taskId' | 'repoId' | 'path'>
interface Held extends HostDownload {
  partial: string
  /** The finished file, known only here: the window asks for it by the download's id. */
  target?: string
  modifiedAt?: number
  stop: AbortController
  running?: Promise<void>
}

/** Between tries while the host is out of reach; the last one repeats. */
const WAITS_MS = [1000, 2000, 5000, 10_000, 30_000]
/** A host out of reach this long is asked again only when the person says so. */
const GIVE_UP_MS = 30 * 60_000
/** Finished and failed ones kept for their notice. */
const KEPT = 20
const FULL = 'This computer’s disk is full. Free some space, then try again.'
const CHANGED = 'The file changed while it was being read. Try again.'

export class HostDownloads {
  private readonly held = new Map<string, Held>()
  private told = 0

  constructor(
    private readonly deps: {
      folder: () => string
      read: (source: Source) => ReadPart
      changed: () => void
      text: (message: string) => string
      waits?: readonly number[]
      giveUpMs?: number
      room?: (folder: string) => Promise<number>
    },
  ) {}

  list(): HostDownload[] {
    return [...this.held.values()].map((item) => ({
      id: item.id,
      hostId: item.hostId,
      taskId: item.taskId,
      repoId: item.repoId,
      path: item.path,
      name: item.name,
      size: item.size,
      received: item.received,
      state: item.state,
      ...(item.error ? { error: item.error } : {}),
    }))
  }

  /** Starts saving a file, or returns the download of it already under way. */
  start(source: Source): string {
    for (const item of this.held.values())
      if ((item.state === 'running' || item.state === 'waiting') && sameFile(item, source)) return item.id
    for (const item of [...this.held.values()])
      if (sameFile(item, source) || this.held.size >= KEPT)
        if (item.state === 'done' || item.state === 'failed') this.dismiss(item.id)
    const id = randomUUID()
    const name = suggestedName(source.path)
    const item: Held = {
      ...source,
      id,
      name,
      size: 0,
      received: 0,
      state: 'running',
      partial: join(this.deps.folder(), `.${name}.${id.slice(0, 8)}.partial`),
      stop: new AbortController(),
    }
    this.held.set(id, item)
    item.running = this.run(item)
    return id
  }

  /** Goes on with one that failed, from where it stopped. */
  retry(id: string): void {
    const item = this.held.get(id)
    if (item?.state !== 'failed') return
    delete item.error
    item.state = 'running'
    item.running = this.run(item)
  }

  /** Stops one and removes what it had saved so far. */
  async cancel(id: string): Promise<void> {
    const item = this.held.get(id)
    if (!item || item.state === 'done') return
    this.dismiss(id)
    // Written to once more by the part on its way, unless the file is closed first.
    await item.running
    await rm(item.partial, { force: true })
  }

  /** Forgets a finished or failed one. The finished file stays. */
  dismiss(id: string): void {
    const item = this.held.get(id)
    if (!item) return
    this.held.delete(id)
    item.stop.abort()
    if (item.state === 'failed') void rm(item.partial, { force: true })
    this.deps.changed()
  }

  /** The finished file, for the person to open or show. */
  file(id: string): string {
    const target = this.held.get(id)?.target
    if (!target) throw new Error('This download is no longer here.')
    return target
  }

  private async run(item: Held): Promise<void> {
    const { signal } = item.stop
    const waits = this.deps.waits ?? WAITS_MS
    let tries = 0
    let since = Date.now()
    this.deps.changed()
    while (!signal.aborted) {
      const before = item.received
      try {
        await this.fetch(item)
        if (signal.aborted) return
        item.target = await place(item.partial, this.deps.folder(), item.name)
        item.name = parse(item.target).base
        item.state = 'done'
        return this.deps.changed()
      } catch (error) {
        if (signal.aborted) return
        if (item.received > before) {
          tries = 0
          since = Date.now()
        }
        const reachable = systemErrorKind(error) !== 'offline'
        if (reachable || Date.now() - since > (this.deps.giveUpMs ?? GIVE_UP_MS)) {
          item.state = 'failed'
          item.error = this.words(error)
          return this.deps.changed()
        }
        item.state = 'waiting'
        this.deps.changed()
        await sleep(waits[Math.min(tries++, waits.length - 1)], undefined, { signal }).catch(() => {})
      }
    }
  }

  /** Reads what is missing and appends it. What was read before a lost connection is kept when the file is the same. */
  private async fetch(item: Held): Promise<void> {
    const { signal } = item.stop
    const folder = this.deps.folder()
    const read = this.deps.read(item)
    const first = await read(item.received)
    if (signal.aborted) return
    if (item.received && (first.size !== item.size || first.modifiedAt !== item.modifiedAt)) {
      item.received = 0
      await rm(item.partial, { force: true })
      throw new Error(CHANGED)
    }
    item.size = first.size
    item.modifiedAt = first.modifiedAt
    item.state = 'running'
    await mkdir(folder, { recursive: true })
    // Said before an hour of downloading rather than after it.
    const room = await (this.deps.room ?? freeSpace)(folder)
    if (room < item.size - item.received) throw new Error(FULL)
    const file = await open(item.partial, item.received ? 'r+' : 'w')
    try {
      const start = item.received
      const parts = fileParts(
        async (offset) => {
          const part = offset === start ? first : await read(offset)
          if (part.modifiedAt !== item.modifiedAt) throw new Error(CHANGED)
          return part
        },
        { size: item.size, start },
      )
      for await (const bytes of parts) {
        if (signal.aborted) return
        await file.write(bytes, 0, bytes.length, item.received)
        item.received += bytes.length
        this.progressed()
      }
    } catch (error) {
      if (systemErrorMessage(error) === CHANGED) item.received = 0
      throw error
    } finally {
      await file.close()
    }
  }

  /** Parts can land many times a second; a few updates a second read as smooth. */
  private progressed() {
    const now = Date.now()
    if (now - this.told < 200) return
    this.told = now
    this.deps.changed()
  }

  private words(error: unknown): string {
    if (systemErrorCode(error) === 'ENOSPC' || systemErrorCode(error) === 'EDQUOT') return this.deps.text(FULL)
    const kind = systemErrorKind(error)
    if (kind === 'missing') return this.deps.text('This file is no longer on that host.')
    if (kind === 'offline') return this.deps.text('That host has been out of reach for a while.')
    return this.deps.text(systemErrorMessage(error))
  }

  /** The app is closing: what is not whole is removed. */
  close(): void {
    for (const item of this.held.values()) {
      item.stop.abort()
      if (item.state !== 'done') rmSync(item.partial, { force: true })
    }
    this.held.clear()
  }
}

const sameFile = (a: Source, b: Source) =>
  a.hostId === b.hostId && a.taskId === b.taskId && a.repoId === b.repoId && a.path === b.path

async function freeSpace(folder: string): Promise<number> {
  // A disk that does not say how much room it has is found out by writing.
  const disk = await statfs(folder).catch(() => null)
  return disk ? disk.bavail * disk.bsize : Infinity
}

/** Gives a whole file its name, with a number when something here already has it: never over another file. */
async function place(partial: string, folder: string, name: string): Promise<string> {
  const { name: stem, ext } = parse(name)
  for (let number = 0; number < 10_000; number++) {
    const target = join(folder, number ? `${stem} (${number})${ext}` : name)
    try {
      // Taken first, as an empty file, so two downloads finishing together cannot choose the same name.
      await (await open(target, 'wx')).close()
    } catch (error) {
      if (systemErrorCode(error) === 'EEXIST' || (await stat(target).catch(() => null))) continue
      throw error
    }
    await rename(partial, target)
    return target
  }
  throw new Error('Too many files of that name are in Downloads.')
}
