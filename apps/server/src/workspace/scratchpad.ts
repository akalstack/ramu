import { chmodSync, existsSync, mkdirSync, realpathSync } from 'node:fs'
import { cp, lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import {
  SCRATCHPAD_LIST_LIMIT,
  scratchpadCapBytes,
  scratchpadFull,
  scratchpadFullMessage,
  type ScratchpadFile,
  type ScratchpadListing,
} from '@ramu/shared/workspace/scratchpad'
import { resolveEntryInRoot, resolveInRoot } from './files'
import { claimOf, writeOwner, type Claim } from './ownership'

/** Owner only: the agent runs as the host's user, and nobody else on the host reads what it keeps there. */
const PRIVATE = 0o700
/** Entries a measurement reads before it stops, so a runaway folder cannot stall the host. */
const WALK_LIMIT = 50_000

/** A thread id as a folder name: ids are UUIDs, and anything else is made safe rather than trusted. */
const folderName = (taskId: string) => taskId.replace(/[^\w.-]/g, '-').replace(/^\.+/, '_') || '_'

/**
 * Every thread's scratchpad on this host, one folder per thread under `root` (`~/.ramu/scratch` beside the worktrees):
 * outside every project checkout, so Git never sees it, and outside the Ramu folder the person browses. A folder is made
 * the first time an agent works in its thread, so threads from before it existed get theirs on their next turn.
 */
export class Scratchpads {
  constructor(
    readonly root: string,
    /** The per-thread cap in MB from the person's settings; 0 is none. */
    private readonly capMb: () => number,
    /** This copy's name, written beside each folder it makes. */
    private readonly owner = '',
  ) {}

  /**
   * The thread's folder with links in the root resolved, as agents and the file calls see it (macOS's `/var` is a link
   * to `/private/var`, a home folder may be one too), so a path written there is always found inside it.
   */
  pathOf(taskId: string): string {
    let root = resolve(this.root)
    try {
      root = realpathSync(root)
    } catch {
      // Not made yet: the first `ensure` makes it, and later calls resolve it.
    }
    return join(root, folderName(taskId))
  }

  /** The thread's folder, made now if it is not there yet, readable and writable only by the host's user. */
  ensure(taskId: string): string {
    mkdirSync(this.root, { recursive: true, mode: PRIVATE })
    const path = this.pathOf(taskId)
    // Only a folder made just now is this copy's to name; one already there may be another copy's.
    if (mkdirSync(path, { recursive: true, mode: PRIVATE })) writeOwner(this.markOf(taskId), this.owner)
    // mkdir's mode is reduced by the umask and leaves an existing folder as it was.
    chmodSync(this.root, PRIVATE)
    chmodSync(path, PRIVATE)
    return path
  }

  /** Beside the folder, where emptying the scratchpad cannot take it. */
  private markOf(taskId: string): string {
    return `${this.pathOf(taskId)}.owner`
  }

  /** Who made the folder, by its mark. */
  claim(taskId: string): Claim {
    return claimOf(this.markOf(taskId), this.owner)
  }

  capBytes(): number {
    return scratchpadCapBytes(this.capMb())
  }

  /** Its files, newest first, with the count and size of all of them. Never makes the folder. */
  async list(taskId: string): Promise<ScratchpadListing> {
    const path = this.pathOf(taskId)
    const capBytes = this.capBytes()
    const files = existsSync(path) ? await walk(path) : []
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0)
    files.sort((a, b) => b.modifiedAt - a.modifiedAt || (a.path < b.path ? -1 : 1))
    return {
      path,
      exists: existsSync(path),
      files: files.slice(0, SCRATCHPAD_LIST_LIMIT),
      count: files.length,
      bytes,
      capBytes: Number.isFinite(capBytes) ? capBytes : 0,
      full: scratchpadFull(bytes, capBytes),
    }
  }

  /** Bytes the thread's scratchpad holds; 0 when it has none. */
  async bytes(taskId: string): Promise<number> {
    const path = this.pathOf(taskId)
    if (!existsSync(path)) return 0
    return (await walk(path)).reduce((sum, file) => sum + file.bytes, 0)
  }

  /** The agent-facing message once the thread's scratchpad is at its cap, or null while there is room. */
  async fullMessage(taskId: string): Promise<string | null> {
    const cap = this.capBytes()
    if (!Number.isFinite(cap)) return null
    const bytes = await this.bytes(taskId)
    return scratchpadFull(bytes, cap) ? scratchpadFullMessage(this.pathOf(taskId), bytes, cap) : null
  }

  /** Thread ids that have a scratchpad on disk. */
  async threads(): Promise<string[]> {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(() => [])
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  }

  /** Deletes one file or folder inside the scratchpad. */
  async deleteEntry(taskId: string, path: string): Promise<void> {
    const root = this.pathOf(taskId)
    const absolute = await resolveEntryInRoot(root, path)
    if (absolute === root) throw new Error('Use Clear scratchpad to empty the whole scratchpad.')
    await rm(absolute, { recursive: true, force: true })
  }

  /** Empties the scratchpad and keeps its folder, so an agent that was told its path can go on using it. */
  async clear(taskId: string): Promise<void> {
    const root = this.pathOf(taskId)
    for (const name of await readdir(root).catch(() => [] as string[]))
      await rm(join(root, name), { recursive: true, force: true })
  }

  /**
   * Removes the scratchpad with everything in it, unless another copy of Ramu made it. Callers make sure nothing runs
   * from it, and that it is this copy's to remove.
   */
  async remove(taskId: string): Promise<void> {
    if (this.claim(taskId) === 'other') return
    await rm(this.pathOf(taskId), { recursive: true, force: true })
    await rm(this.markOf(taskId), { force: true })
  }

  /**
   * Moves a scratchpad file or folder to `target` inside `destination` (a thread's working folder), never over
   * something already there, and across disks when the two are on different ones. Returns the path it landed at.
   */
  async moveTo(taskId: string, path: string, destination: string, target: string): Promise<string> {
    const root = this.pathOf(taskId)
    const source = await resolveEntryInRoot(root, path)
    if (source === root) throw new Error('Choose a file or folder in the scratchpad.')
    const landed = await resolveInRoot(destination, target)
    if (landed === destination) throw new Error('Choose a name for it in the working folder.')
    if (await lstat(landed).catch(() => null)) throw new Error('A file or folder already exists there.')
    await mkdir(dirname(landed), { recursive: true })
    try {
      await rename(source, landed)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      await cp(source, landed, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
      await rm(source, { recursive: true, force: true })
    }
    return relative(destination, landed).split(sep).join('/')
  }
}

/** Every file under `root`, without following links; a link counts as a file of its own size. */
async function walk(root: string): Promise<ScratchpadFile[]> {
  const files: ScratchpadFile[] = []
  const stack = [root]
  let seen = 0
  while (stack.length && seen < WALK_LIMIT) {
    const dir = stack.pop()!
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (++seen > WALK_LIMIT) break
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
        continue
      }
      const info = await lstat(full).catch(() => null)
      if (info)
        files.push({ path: relative(root, full).split(sep).join('/'), bytes: info.size, modifiedAt: info.mtimeMs })
    }
  }
  return files
}
