import { randomUUID } from 'node:crypto'
import { constants, existsSync, lstatSync } from 'node:fs'
import { access, cp, lstat, mkdir, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, parse, resolve } from 'node:path'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RestoredFolder, TrashedFolder } from '@ramu/shared/projectFolder'
import type { ChoreStep } from '@ramu/shared/types'
import type { Db } from '../db'
import { driveAway, isInside, ramuFolder } from '../workspace/ramuFolder'
import type { SystemTrash } from '../workspace/systemTrash'

/** Moving more than this many files at once asks the person first, outside Full access. */
const ASK_ABOVE = 20
const STEP_KEY = 'chore-step:'
const DAY = 86_400_000

interface Entry {
  original: string
  stored: string
  /** It is in the computer's own trash, which only the person empties. */
  system?: true
}
/** `folder` marks a step of the host's own that took whole folders of the Ramu folder, which the person can restore. */
type StepRecord = ChoreStep & { dir: string; folder?: true }
/** How such steps were told apart before they were marked. */
const FOLDER_WHY = 'Folder of the deleted thread "'
/** Asks the person about a large step; resolves false when they decline. */
type Confirm = (count: number, detail: string) => Promise<boolean>

const day = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Files and folders in `paths`, counted until `stop`, so a huge folder is not walked just to learn it is large. */
async function countEntries(paths: string[], stop: number): Promise<number> {
  let count = 0
  const walk = async (path: string): Promise<void> => {
    if (count >= stop) return
    count++
    const info = await lstat(path)
    if (!info.isDirectory()) return
    for (const name of await readdir(path)) {
      if (count >= stop) return
      await walk(join(path, name))
    }
  }
  for (const path of paths) await walk(path)
  return count
}

/** Moves across disks by copying, since a rename cannot leave its file system. */
async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    await cp(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true })
    await rm(from, { recursive: true, force: true })
  }
}

async function sameFile(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([lstat(a), lstat(b)])
  if (!left.isFile() || !right.isFile() || left.size !== right.size) return false
  return (await readFile(a)).equals(await readFile(b))
}

/** A link whose target is missing, which `existsSync` calls absent. */
const isLink = (path: string) => !!lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()

const denied = (error: unknown) => ['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')

/**
 * Undo for chores: files an agent deletes go to the computer's own trash instead of away, or to
 * `~/Ramu/.trash/<date>/<step>/` where it has none, and originals it is about to change are copied there first. Each
 * step keeps a manifest of original paths in that folder, for the person browsing the trash, and a record in app state,
 * for listing and undoing it.
 */
export class ChoreTrash {
  /** Days trash is kept before the host's periodic cleanup removes it; 0 keeps it. The host sets the person's. */
  keepDays = () => 30

  /** The computer's own trash; the host sets it, and null keeps everything in Ramu's. */
  system: SystemTrash | null = null

  constructor(private readonly db: Db) {}

  private get root(): string {
    return join(ramuFolder(), '.trash')
  }

  /** Absolute, distinct, existing paths that are safe to take; the filesystem root, home and the Ramu folder are not. */
  private async targets(paths: string[]): Promise<string[]> {
    if (!paths.length) throw new Error('Name at least one file or folder.')
    const ramu = ramuFolder()
    const targets = [...new Set(paths.map((path) => resolve(path)))]
    for (const target of targets) {
      if (target === parse(target).root || target === homedir() || isInside(target, ramu))
        throw new Error(`${target} holds the Ramu folder or the whole disk, so it cannot go to the trash.`)
      if (isInside(this.root, target)) throw new Error(`${target} is already in Ramu's trash.`)
      if (this.system && isInside(join(homedir(), '.Trash'), target))
        throw new Error(`${target} is already in the Trash. Only the person empties it.`)
      if (targets.some((other) => other !== target && isInside(other, target)))
        throw new Error(`${target} is inside another path in this step. Name only the outer folder.`)
      try {
        await lstat(target)
      } catch {
        throw new Error(`${target} does not exist.`)
      }
    }
    return targets
  }

  private async begin(taskId: string, kind: ChoreStep['kind'], why: string): Promise<StepRecord> {
    const at = Date.now()
    const id = randomUUID()
    const dir = join(this.root, day(at), id)
    await mkdir(dir, { recursive: true })
    return { id, taskId, at, why: why.trim().slice(0, 500), kind, count: 0, undone: false, dir }
  }

  private async save(step: StepRecord, entries: Entry[]): Promise<void> {
    const { dir: _, ...visible } = step
    await writeFile(join(step.dir, 'manifest.json'), `${JSON.stringify({ ...visible, entries }, null, 2)}\n`)
    this.db
      .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(STEP_KEY + step.id, JSON.stringify(step))
  }

  /**
   * Moves files and folders into the trash and returns the step. More than {@link ASK_ABOVE} files ask the person
   * through `confirm`; `null` asks nobody.
   */
  async trash(taskId: string, paths: string[], why: string, confirm: Confirm | null): Promise<ChoreStep> {
    return this.visible(await this.take(taskId, paths, why, confirm))
  }

  /** The host's own step: whole folders of the Ramu folder, listed by {@link folders} until they go for good. */
  async trashFolders(taskId: string, paths: string[], why: string): Promise<ChoreStep> {
    return this.visible(await this.take(taskId, paths, why, null, true))
  }

  private async take(
    taskId: string,
    paths: string[],
    why: string,
    confirm: Confirm | null,
    folder = false,
  ): Promise<StepRecord> {
    const targets = await this.targets(paths)
    if (confirm) {
      const count = await countEntries(targets, ASK_ABOVE + 1)
      if (count > ASK_ABOVE) {
        const listed = targets.slice(0, 10).join('\n')
        const detail = `Move more than ${ASK_ABOVE} files to ${this.system ? 'the trash' : `Ramu's trash`} (${!this.system && this.keepDays() ? `kept ${this.keepDays()} days, ` : ''}with Undo): ${why}\n${listed}${targets.length > 10 ? `\n…and ${targets.length - 10} more` : ''}`
        if (!(await confirm(count, detail)))
          throw new Error('The person chose not to move these files to the trash. Do not retry.')
      }
    }
    const step: StepRecord = { ...(await this.begin(taskId, 'trash', why)), ...(folder ? { folder } : {}) }
    const entries: Entry[] = []
    try {
      const places = this.system ? await this.system.put(targets) : []
      for (const [index, target] of targets.entries()) {
        const place = places[index]
        if (place) {
          entries.push({ original: target, stored: place, system: true })
          continue
        }
        const stored = join(step.dir, 'items', `${index + 1}-${basename(target)}`)
        await move(target, stored)
        entries.push({ original: target, stored })
      }
    } catch (error) {
      await this.save({ ...step, count: entries.length }, entries)
      throw new Error(
        `Moved ${entries.length} of ${targets.length} to the trash (step ${step.id} can undo them), then stopped: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    const done = { ...step, count: entries.length }
    await this.save(done, entries)
    return done
  }

  /** Copies originals into the trash before they are changed; undoing the step copies them back. */
  async backup(taskId: string, paths: string[], why: string): Promise<ChoreStep> {
    const targets = await this.targets(paths)
    for (const target of targets)
      try {
        await access(target, constants.R_OK)
      } catch {
        throw new Error(`${target} is not readable by this user, so it cannot be backed up. Nothing was copied.`)
      }
    const step = await this.begin(taskId, 'backup', why)
    const entries: Entry[] = []
    try {
      for (const [index, target] of targets.entries()) {
        const stored = join(step.dir, 'items', `${index + 1}-${basename(target)}`)
        await cp(target, stored, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
        entries.push({ original: target, stored })
      }
    } catch (error) {
      await rm(step.dir, { recursive: true, force: true })
      throw new Error(
        denied(error)
          ? `Part of ${targets[entries.length]} is not readable by this user, so it cannot be backed up. Nothing was copied.`
          : `Backing up ${targets[entries.length]} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    const done = { ...step, count: entries.length }
    await this.save(done, entries)
    return this.visible(done)
  }

  /**
   * Restores a step: trashed files move back, backed-up files are copied over the current ones. A trashed file whose
   * place is taken again by something different stops the whole undo before anything moves.
   */
  async undo(stepId: string): Promise<ChoreStep> {
    const step = this.record(stepId)
    if (!step) throw new Error('That step is no longer in the trash.')
    if (step.undone) throw new Error('That step was already undone.')
    const entries = await this.entries(step)
    if (step.kind === 'trash') {
      const gone = entries.filter((entry) => !existsSync(entry.stored) && !isLink(entry.stored))
      if (gone.length)
        throw new Error(
          `Not undone: ${gone.map((entry) => entry.original).join(', ')} ${gone.length > 1 ? 'are' : 'is'} no longer in the trash. Nothing was changed.`,
        )
      const taken: string[] = []
      for (const entry of entries)
        if (existsSync(entry.original) && !(await sameFile(entry.original, entry.stored))) taken.push(entry.original)
      if (taken.length)
        throw new Error(
          `Not undone: ${taken.join(', ')} ${taken.length > 1 ? 'exist' : 'exists'} again with different contents. Move or rename ${taken.length > 1 ? 'them' : 'it'} first.`,
        )
      for (const entry of entries)
        if (existsSync(entry.original)) {
          // The same file is back already. What is in the computer's trash is the person's to remove.
          if (!entry.system) await rm(entry.stored, { force: true })
        } else {
          await move(entry.stored, entry.original)
          if (entry.system) await this.system?.taken(entry.stored)
        }
    } else
      for (const entry of entries)
        try {
          await cp(entry.stored, entry.original, {
            recursive: true,
            force: true,
            preserveTimestamps: true,
            verbatimSymlinks: true,
          })
        } catch (error) {
          if (!denied(error)) throw error
          throw new Error(
            `Restoring ${entry.original} needs administrator rights. Run: sudo cp -Rp "${entry.stored}" "${entry.original}"`,
            { cause: error },
          )
        }
    const undone = { ...step, undone: true }
    await this.save(undone, entries)
    if (step.kind === 'trash') await rm(join(step.dir, 'items'), { recursive: true, force: true })
    return this.visible(undone)
  }

  /** A thread's recent steps, newest first. */
  steps(taskId: string, limit = 50): ChoreStep[] {
    const rows = this.db
      .prepare(
        `SELECT value FROM app_state WHERE key LIKE '${STEP_KEY}%' AND json_extract(value, '$.taskId') = ?
         ORDER BY json_extract(value, '$.at') DESC LIMIT ?`,
      )
      .all(taskId, limit) as { value: string }[]
    return rows.map((row) => this.visible(JSON.parse(row.value) as StepRecord))
  }

  /** Folders of deleted projects and leftovers the person can still restore, newest first. */
  async folders(limit = 200): Promise<TrashedFolder[]> {
    const rows = this.db
      .prepare(
        `SELECT value FROM app_state WHERE key LIKE '${STEP_KEY}%' AND json_extract(value, '$.kind') = 'trash'
         AND json_extract(value, '$.undone') = 0
         AND (json_extract(value, '$.folder') = 1 OR substr(json_extract(value, '$.why'), 1, ?) = ?)
         ORDER BY json_extract(value, '$.at') DESC LIMIT ?`,
      )
      .all(FOLDER_WHY.length, FOLDER_WHY, limit) as { value: string }[]
    const days = this.keepDays()
    const found: TrashedFolder[] = []
    for (const { value } of rows) {
      const step = JSON.parse(value) as StepRecord
      const [first, ...more] = await this.entries(step).catch(() => [])
      // Its files may be gone without Ramu: the trash is a folder the person can open.
      if (!first || !existsSync(first.stored)) continue
      found.push({
        stepId: step.id,
        name: basename(first.original),
        path: first.original,
        count: more.length + 1,
        at: step.at,
        goesAt: days && ![first, ...more].some((entry) => entry.system) ? step.at + days * DAY : null,
      })
    }
    return found
  }

  /** Puts folders that {@link folders} lists back where they were; an agent's own steps are not restored from here. */
  async restoreFolder(stepId: string): Promise<RestoredFolder> {
    const step = this.record(stepId)
    if (!step || step.undone || !(step.folder || step.why.startsWith(FOLDER_WHY)))
      throw new Error('That folder is no longer in the trash.')
    const entries = await this.entries(step)
    const taken = entries.find((entry) => existsSync(entry.original))
    if (taken) return { state: 'taken', path: taken.original }
    await this.undo(stepId)
    return { state: 'restored', path: entries[0]!.original }
  }

  /**
   * Removes Ramu's own trash older than `days` and the records of its steps. A step in the computer's trash keeps its
   * record for as long as its files are there: only the person empties that one.
   */
  async sweep(now = Date.now(), days = this.keepDays()): Promise<void> {
    if (!days) return
    const cutoff = now - days * DAY
    const old = this.db
      .prepare(`SELECT key, value FROM app_state WHERE key LIKE '${STEP_KEY}%' AND json_extract(value, '$.at') < ?`)
      .all(cutoff) as { key: string; value: string }[]
    for (const row of old) {
      const step = JSON.parse(row.value) as StepRecord
      const waits =
        !step.undone &&
        (await this.entries(step).catch(() => [])).some(
          ({ stored, system }) => system && (existsSync(stored) || isLink(stored) || driveAway(stored)),
        )
      if (waits) {
        await rm(join(step.dir, 'items'), { recursive: true, force: true })
        continue
      }
      await rm(step.dir, { recursive: true, force: true })
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(row.key)
    }
    // Only empty folders go without a record: one holding files may be another copy's trash in a shared folder.
    const dates = await readdir(this.root).catch(() => [])
    for (const name of dates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) continue
      const path = join(this.root, name)
      // rmdir refuses a folder with anything in it.
      for (const step of await readdir(path).catch(() => [])) await rmdir(join(path, step)).catch(() => {})
      await rmdir(path).catch(() => {})
    }
  }

  private async entries(step: StepRecord): Promise<Entry[]> {
    try {
      return (JSON.parse(await readFile(join(step.dir, 'manifest.json'), 'utf8')) as { entries: Entry[] }).entries
    } catch (error) {
      throw new Error('That step’s files are no longer in the trash.', { cause: error })
    }
  }

  private record(stepId: string): StepRecord | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(STEP_KEY + stepId) as
      { value: string } | undefined
    return row ? (JSON.parse(row.value) as StepRecord) : null
  }

  private visible({ dir: _, folder: _folder, ...step }: StepRecord): ChoreStep {
    return step
  }
}

/** What the chore tools need from the session that calls them. */
export interface ChoreToolHost {
  taskId: string
  /** The folder relative paths are read from. */
  cwd(): string
  ask(detail: string, signal: AbortSignal): Promise<boolean>
}

const PATHS = z
  .array(z.string().min(1).max(4096))
  .min(1)
  .max(200)
  .describe('Files or folders, absolute or relative to your working folder.')
const WHY = z.string().min(1).max(500).describe('One line the person reads beside Undo, such as "Old installers".')

/** files_trash, files_backup and files_undo for threads with no project. */
export function registerChoreTools(server: McpServer, trash: ChoreTrash, host: ChoreToolHost): void {
  const result = async (work: () => Promise<unknown>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
    }
  }
  const absolute = (paths: string[]) => paths.map((path) => resolve(host.cwd(), path))
  server.registerTool(
    'files_trash',
    {
      description: `Delete files or folders by moving them to this computer's trash (Trash in Finder, or the desktop's on Linux), or to Ramu's own (~/Ramu/.trash, kept for the days the person chose, 30 by default) where it has none, so the person can undo it. Never empty the computer's trash. Use this instead of rm whenever you delete something the person may want back. More than ${ASK_ABOVE} files at once ask the person first outside Full access; if they decline, do not retry. Returns the step id that files_undo takes.`,
      inputSchema: { paths: PATHS, why: WHY },
    },
    ({ paths, why }, extra) =>
      result(async () => {
        const step = await trash.trash(host.taskId, absolute(paths), why, (_count, detail) =>
          host.ask(detail, extra.signal),
        )
        return { step: step.id, moved: step.count }
      }),
  )
  server.registerTool(
    'files_backup',
    {
      description:
        'Copy files or folders into Ramu’s trash before you change them in place (an edit, a rename inside, a config file such as /etc/hosts), so the person can undo the change. Call it once per step, before the change. A file this user cannot read returns an error; then say so and ask before changing it. Returns the step id that files_undo takes.',
      inputSchema: { paths: PATHS, why: WHY },
    },
    ({ paths, why }) =>
      result(async () => {
        const step = await trash.backup(host.taskId, absolute(paths), why)
        return { step: step.id, copied: step.count }
      }),
  )
  server.registerTool(
    'files_undo',
    {
      description:
        'Undo a files_trash or files_backup step when the person asks: trashed files move back, backed-up files are copied over the current ones. Refuses, changing nothing, when a trashed file is no longer in the trash or its place is taken again by something different.',
      inputSchema: { step: z.string().uuid() },
    },
    ({ step }) =>
      result(async () => {
        const undone = await trash.undo(step)
        return { step: undone.id, undone: true, count: undone.count }
      }),
  )
}
