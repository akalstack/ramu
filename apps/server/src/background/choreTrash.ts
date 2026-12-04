import { randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { access, cp, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, parse, resolve } from 'node:path'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ChoreStep } from '@ramu/shared/types'
import type { Db } from '../db'
import { isInside, ramuFolder } from '../workspace/ramuFolder'

/** Trash is kept this long, then removed by the host's periodic cleanup. */
const KEEP_DAYS = 30
/** Moving more than this many files at once asks the person first, in every access mode. */
const ASK_ABOVE = 20
const STEP_KEY = 'chore-step:'
const DAY = 86_400_000

interface Entry {
  original: string
  stored: string
}
type StepRecord = ChoreStep & { dir: string }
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

const denied = (error: unknown) => ['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')

/**
 * Undo for chores: files an agent deletes go to `~/Ramu/.trash/<date>/<step>/` instead of away, and originals it is
 * about to change are copied there first. Each step keeps a manifest of original paths beside the files, for the
 * person browsing the trash, and a record in app state, for listing and undoing it.
 */
export class ChoreTrash {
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
   * through `confirm`; `null` is the host's own step (a deleted thread's folder), which asks nobody.
   */
  async trash(taskId: string, paths: string[], why: string, confirm: Confirm | null): Promise<ChoreStep> {
    const targets = await this.targets(paths)
    if (confirm) {
      const count = await countEntries(targets, ASK_ABOVE + 1)
      if (count > ASK_ABOVE) {
        const listed = targets.slice(0, 10).join('\n')
        const detail = `Move more than ${ASK_ABOVE} files to Ramu's trash (kept ${KEEP_DAYS} days, with Undo): ${why}\n${listed}${targets.length > 10 ? `\n…and ${targets.length - 10} more` : ''}`
        if (!(await confirm(count, detail)))
          throw new Error('The person chose not to move these files to the trash. Do not retry.')
      }
    }
    const step = await this.begin(taskId, 'trash', why)
    const entries: Entry[] = []
    try {
      for (const [index, target] of targets.entries()) {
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
    return this.visible(done)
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
    let entries: Entry[]
    try {
      entries = (JSON.parse(await readFile(join(step.dir, 'manifest.json'), 'utf8')) as { entries: Entry[] }).entries
    } catch (error) {
      throw new Error('That step’s files are no longer in the trash.', { cause: error })
    }
    if (step.kind === 'trash') {
      const taken: string[] = []
      for (const entry of entries)
        if (existsSync(entry.original) && !(await sameFile(entry.original, entry.stored))) taken.push(entry.original)
      if (taken.length)
        throw new Error(
          `Not undone: ${taken.join(', ')} ${taken.length > 1 ? 'exist' : 'exists'} again with different contents. Move or rename ${taken.length > 1 ? 'them' : 'it'} first.`,
        )
      for (const entry of entries)
        if (existsSync(entry.original)) await rm(entry.stored, { force: true })
        else await move(entry.stored, entry.original)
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

  /** Removes trash older than {@link KEEP_DAYS} days and the records of its steps. */
  async sweep(now = Date.now()): Promise<void> {
    const cutoff = now - KEEP_DAYS * DAY
    const old = this.db
      .prepare(`SELECT key, value FROM app_state WHERE key LIKE '${STEP_KEY}%' AND json_extract(value, '$.at') < ?`)
      .all(cutoff) as { key: string; value: string }[]
    for (const row of old) {
      await rm((JSON.parse(row.value) as StepRecord).dir, { recursive: true, force: true })
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(row.key)
    }
    // Date folders whose records are gone, such as after the profile was reset, are still the person's disk space.
    const dates = await readdir(this.root).catch(() => [])
    for (const name of dates) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(name)
      if (!match) continue
      const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1).getTime()
      const path = join(this.root, name)
      if (end <= cutoff || !(await readdir(path).catch(() => ['?'])).length)
        await rm(path, { recursive: true, force: true })
    }
  }

  private record(stepId: string): StepRecord | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(STEP_KEY + stepId) as
      { value: string } | undefined
    return row ? (JSON.parse(row.value) as StepRecord) : null
  }

  private visible({ dir: _, ...step }: StepRecord): ChoreStep {
    return step
  }
}

/** What the chore tools need from the session that calls them. */
export interface ChoreToolHost {
  taskId: string
  /** The folder relative paths are read from. */
  cwd(): string
  /** Why the agent may not take this path, or null; Ramu's chat leaves project folders to their own threads. */
  refusal(path: string): string | null
  ask(detail: string, signal: AbortSignal): Promise<boolean>
}

const PATHS = z
  .array(z.string().min(1).max(4096))
  .min(1)
  .max(200)
  .describe('Files or folders, absolute or relative to your working folder.')
const WHY = z.string().min(1).max(500).describe('One line the person reads beside Undo, such as "Old installers".')

/** files_trash, files_backup and files_undo for Ramu's chat and threads with no project. */
export function registerChoreTools(server: McpServer, trash: ChoreTrash, host: ChoreToolHost): void {
  const result = async (work: () => Promise<unknown>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
    }
  }
  const absolute = (paths: string[]) => {
    const resolved = paths.map((path) => resolve(host.cwd(), path))
    for (const path of resolved) {
      const refusal = host.refusal(path)
      if (refusal) throw new Error(refusal)
    }
    return resolved
  }
  server.registerTool(
    'files_trash',
    {
      description: `Delete files or folders by moving them to Ramu's trash (~/Ramu/.trash, kept ${KEEP_DAYS} days), where the person can undo it. Use this instead of rm whenever you delete something the person may want back. More than ${ASK_ABOVE} files at once ask the person first; if they decline, do not retry. Returns the step id that files_undo takes.`,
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
        'Undo a files_trash or files_backup step when the person asks: trashed files move back, backed-up files are copied over the current ones. Refuses when a trashed file’s place is taken again by something different.',
      inputSchema: { step: z.string().uuid() },
    },
    ({ step }) =>
      result(async () => {
        const undone = await trash.undo(step)
        return { step: undone.id, undone: true, count: undone.count }
      }),
  )
}
