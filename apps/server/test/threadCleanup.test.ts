import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Task } from '@ramu/shared/types'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { folderBytes, ThreadCleanup, type ThreadCleanupHost } from '../src/background/threadCleanup'

const DAY = 86_400_000
const NOW = 400 * DAY

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id,
  projectId: 'p',
  title: id,
  mode: 'worktree',
  workspaceId: null,
  status: 'idle',
  createdAt: 0,
  pinnedAt: null,
  lastActiveAt: 0,
  executionState: 'idle',
  ...fields,
})

/** A host whose threads, disk and Git state the test sets, recording what cleanup does to them. */
function fakeHost(
  tasks: Task[],
  options: { unsaved?: Record<string, HeldThread['reason']>; diskFree?: number[] } = {},
) {
  const state = new Map<string, unknown>()
  const unsaved = { ...options.unsaved }
  const disk = [...(options.diskFree ?? [])]
  const done: string[] = []
  const archived: string[] = []
  const removed: { id: string; discard: boolean }[] = []
  const pushed: string[] = []
  const archivedAt = new Map<string, number>()
  const host: ThreadCleanupHost = {
    threads: async () => tasks,
    archived: () => new Set(tasks.filter((entry) => entry.status === 'archived').map((entry) => entry.id)),
    marks: () =>
      new Map(tasks.map((entry) => [entry.id, { openedAt: null, archivedAt: archivedAt.get(entry.id) ?? null }])),
    results: () => new Map(tasks.map((entry) => [entry.id, 1])),
    commandsLive: () => false,
    unsaved: async (id) => unsaved[id] ?? null,
    markDone: (id) => {
      done.push(id)
      tasks = tasks.map((entry) => (entry.id === id ? { ...entry, doneAt: NOW } : entry))
    },
    archive: (id, value) => {
      archived.push(`${value ? '' : 'un'}archive:${id}`)
      tasks = tasks.map((entry) => (entry.id === id ? { ...entry, status: value ? 'archived' : 'idle' } : entry))
    },
    remove: async (id, discard) => {
      removed.push({ id, discard })
      tasks = tasks.filter((entry) => entry.id !== id)
      return { worktrees: 1, bytes: 100 }
    },
    push: async (id) => {
      pushed.push(id)
      delete unsaved[id]
    },
    disk: async () => {
      const free = disk.length > 1 ? disk.shift()! : (disk[0] ?? 50)
      return { free, total: 100 }
    },
    archivedDays: () => 30,
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    changed: () => {},
  }
  return { host, done, archived, removed, pushed, archivedAt, tasks: () => tasks }
}

describe('cleanup without asking', () => {
  it('marks threads done by themselves and archives one done a week ago, never a pinned or running one', async () => {
    const fake = fakeHost([
      task('merged', {
        pullRequest: { repoId: 'r', number: 1, title: 'x', url: 'u', state: 'merged', draft: false, stage: 'merged' },
      }),
      task('old-done', { doneAt: NOW - 8 * DAY }),
      task('pinned', { doneAt: NOW - 8 * DAY, pinnedAt: 1 }),
      task('running', { doneAt: NOW - 8 * DAY, executionState: 'running' }),
    ])
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect(fake.done).toEqual(['merged'])
    expect(fake.archived).toEqual(['archive:old-done'])
    // A person who reopens it is not overruled on the next pass.
    await cleanup.run(NOW + DAY)
    expect(fake.done).toEqual(['merged'])
  })

  it('holds a thread with unsaved work for Keep, Push or Discard instead of cleaning it', async () => {
    const fake = fakeHost(
      [
        task('dirty', { doneAt: NOW - 8 * DAY }),
        task('ahead', { status: 'archived', lastActiveAt: NOW - 40 * DAY }),
        task('clean', { status: 'archived', lastActiveAt: NOW - 40 * DAY }),
      ],
      { unsaved: { dirty: 'uncommitted', ahead: 'unpushed' } },
    )
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect(fake.archived).toEqual([])
    expect(fake.removed).toEqual([{ id: 'clean', discard: false }])
    expect(cleanup.held().map((held) => [held.taskId, held.reason, held.due])).toEqual([
      ['dirty', 'uncommitted', 'archive'],
      ['ahead', 'unpushed', 'delete'],
    ])

    await cleanup.push('ahead')
    expect(fake.pushed).toEqual(['ahead'])
    expect(cleanup.held().map((held) => held.taskId)).toEqual(['dirty'])

    cleanup.keep('dirty')
    expect(cleanup.held()).toEqual([])
    await cleanup.run(NOW + DAY)
    // Kept for good; the pushed one is now cleaned.
    expect(cleanup.held()).toEqual([])
    expect(fake.removed.map((entry) => entry.id)).toEqual(['clean', 'ahead'])
    await expect(cleanup.discard('dirty')).rejects.toThrow(/not holding/)
  })

  it('discards a held thread with its changes', async () => {
    const fake = fakeHost([task('dirty', { doneAt: NOW - 8 * DAY })], { unsaved: { dirty: 'uncommitted' } })
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    await cleanup.discard('dirty', NOW)
    expect(fake.removed).toEqual([{ id: 'dirty', discard: true }])
    expect(cleanup.held()).toEqual([])
    expect(cleanup.week(NOW)).toMatchObject({ deleted: 1, worktrees: 1, bytes: 100 })
  })

  it('archives and deletes finished threads oldest first while the disk is below a tenth free', async () => {
    const fake = fakeHost(
      [
        task('newer', { doneAt: NOW - DAY }),
        task('newest', { doneAt: NOW - 1000 }),
        task('open'),
        task('older', { status: 'archived', lastActiveAt: NOW - 2 * DAY }),
      ],
      // Low until the two oldest have gone, then fine again.
      { diskFree: [5, 5, 5, 20] },
    )
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect(fake.removed.map((entry) => entry.id)).toEqual(['older', 'newer'])
    expect(fake.archived).toEqual(['archive:newer'])
    expect(fake.tasks().map((entry) => entry.id)).toEqual(['newest', 'open'])
    expect(cleanup.week(NOW)).toMatchObject({ lowDisk: true, deleted: 2 })
  })

  it('counts the week and brings archived threads back with Undo, leaving them alone afterwards', async () => {
    const fake = fakeHost([task('a', { doneAt: NOW - 8 * DAY }), task('b', { doneAt: NOW - 9 * DAY })])
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect(cleanup.week(NOW)).toMatchObject({ archived: 2, undoable: 2 })
    expect(cleanup.undo(NOW)).toBe(2)
    expect(fake.archived.slice(2)).toEqual(['unarchive:a', 'unarchive:b'])
    expect(cleanup.week(NOW)).toMatchObject({ undoable: 0 })
    await cleanup.run(NOW + 30 * DAY)
    expect(fake.archived).toHaveLength(4)
  })
})

describe('folder sizes', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('adds up the files under a worktree', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-cleanup-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'a'), 'x'.repeat(10))
    mkdtempSync(join(dir, 'sub-'))
    expect(await folderBytes(dir)).toBe(10)
  })
})
