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

/** A host whose threads and Git state the test sets, recording what cleanup does to them. */
function fakeHost(
  tasks: Task[],
  options: { unsaved?: Record<string, HeldThread['reason']>; lasting?: string[]; open?: string[] } = {},
) {
  const state = new Map<string, unknown>()
  const unsaved = { ...options.unsaved }
  const done: string[] = []
  const reasons: string[] = []
  const open = new Set(options.open)
  const archived: string[] = []
  const removed: { id: string; discard: boolean }[] = []
  const pushed: string[] = []
  const archivedAt = new Map<string, number>()
  const host: ThreadCleanupHost = {
    threads: async () => tasks,
    marks: () =>
      new Map(tasks.map((entry) => [entry.id, { openedAt: null, archivedAt: archivedAt.get(entry.id) ?? null }])),
    results: () => new Map(tasks.map((entry) => [entry.id, 1])),
    commandsLive: () => false,
    lasting: (id) => !!options.lasting?.includes(id),
    unsaved: async (id) => unsaved[id] ?? null,
    staysOpen: async (id) => open.has(id),
    markDone: (id, reason) => {
      done.push(id)
      reasons.push(reason)
      tasks = tasks.map((entry) => (entry.id === id ? { ...entry, doneAt: NOW } : entry))
    },
    archive: (id, value) => {
      archived.push(`${value ? '' : 'un'}archive:${id}`)
      tasks = tasks.map((entry) => (entry.id === id ? { ...entry, status: value ? 'archived' : 'idle' } : entry))
    },
    remove: async (id, discard) => {
      removed.push({ id, discard })
      tasks = tasks.filter((entry) => entry.id !== id)
    },
    push: async (id) => {
      pushed.push(id)
      delete unsaved[id]
    },
    days: () => ({ done: 7, archived: 30 }),
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    changed: () => void changes.push(1),
  }
  const changes: number[] = []
  /** A person or the thread itself changes a thread between passes. */
  const update = (id: string, fields: Partial<Task>) =>
    (tasks = tasks.map((entry) => (entry.id === id ? { ...entry, ...fields } : entry)))
  return {
    host,
    done,
    reasons,
    open,
    archived,
    removed,
    pushed,
    archivedAt,
    unsaved,
    changes,
    update,
    tasks: () => tasks,
  }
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

  it('leaves a thread that stays open alone, and those it started, and says why it marked each other one done', async () => {
    const child = (id: string, taskId: string) => task(id, { startedFrom: { groupId: 'g', taskId, title: null } })
    const merged = {
      repoId: 'r',
      number: 1,
      title: 'x',
      url: 'u',
      state: 'merged',
      draft: false,
      stage: 'merged',
    } as const
    const fake = fakeHost(
      [
        // Its goal was paused when its pull request merged, then the person cleared the goal.
        task('cleared', { pullRequest: merged }),
        child('its-child', 'cleared'),
        task('merged', { pullRequest: merged }),
        child('review', 'merged'),
        child('reopened', 'merged'),
        child('its-review', 'reopened'),
      ],
      { open: ['cleared', 'reopened'] },
    )
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect(fake.done).toEqual(['merged', 'review'])
    expect(fake.reasons).toEqual(['pull-request', 'parent'])
    // Given more work and finished again, it is like any other.
    fake.open.clear()
    await cleanup.run(NOW + 1)
    expect(fake.done.slice(2).sort()).toEqual(['cleared', 'its-child', 'its-review', 'reopened'])
  })

  it('leaves a chat app conversation’s thread alone, as it lasts as long as the conversation', async () => {
    const fake = fakeHost([task('telegram', { doneAt: NOW - 8 * DAY })], { lasting: ['telegram'] })
    await new ThreadCleanup(fake.host).run(NOW)
    expect(fake.archived).toEqual([])
    expect(fake.done).toEqual([])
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
    expect((await cleanup.held(NOW)).map((held) => [held.taskId, held.reason, held.due])).toEqual([
      ['dirty', 'uncommitted', 'archive'],
      ['ahead', 'unpushed', 'delete'],
    ])

    await cleanup.push('ahead')
    expect(fake.pushed).toEqual(['ahead'])
    expect((await cleanup.held(NOW)).map((held) => held.taskId)).toEqual(['dirty'])

    cleanup.keep('dirty')
    expect(await cleanup.held(NOW)).toEqual([])
    await cleanup.run(NOW + DAY)
    // Kept for good; the pushed one is now cleaned.
    expect(await cleanup.held(NOW + DAY)).toEqual([])
    expect(fake.removed.map((entry) => entry.id)).toEqual(['clean', 'ahead'])
    await expect(cleanup.discard('dirty')).rejects.toThrow(/not holding/)
  })

  it('drops a held thread once it is archived, reopened, marked done again or deleted, without waiting for a pass', async () => {
    const done = { doneAt: NOW - 8 * DAY }
    const fake = fakeHost([task('archived', done), task('reopened', done), task('redone', done), task('gone', done)], {
      unsaved: { archived: 'unpushed', reopened: 'unpushed', redone: 'unpushed', gone: 'uncommitted' },
    })
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    expect((await cleanup.held(NOW)).map((held) => held.taskId)).toEqual(['archived', 'reopened', 'redone', 'gone'])
    const changes = fake.changes.length

    // One was archived (by the person or another thread); the person reopened one and marked one done.
    fake.update('archived', { status: 'archived' })
    fake.update('reopened', { doneAt: null })
    fake.update('redone', { doneAt: NOW })
    await fake.host.remove('gone', false)
    expect(await cleanup.held(NOW)).toEqual([])
    // Every device is told, so the rows go everywhere at once.
    expect(fake.changes.length).toBe(changes + 1)
    expect(fake.archived).toEqual([])
  })

  it('drops a held thread once its commits are pushed, and follows changes that were committed', async () => {
    const done = { doneAt: NOW - 8 * DAY }
    const fake = fakeHost([task('ahead', done), task('dirty', done)], {
      unsaved: { ahead: 'unpushed', dirty: 'uncommitted' },
    })
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)

    // Pushed from the thread itself or a terminal, not through Push: the remote branch now holds the commits.
    delete fake.unsaved.ahead
    fake.unsaved.dirty = 'unpushed'
    expect((await cleanup.held(NOW)).map((held) => [held.taskId, held.reason])).toEqual([['dirty', 'unpushed']])
    delete fake.unsaved.dirty
    expect(await cleanup.held(NOW)).toEqual([])
    // Nothing is left to hold, so the next pass archives both.
    await cleanup.run(NOW + 1000)
    expect(fake.archived).toEqual(['archive:ahead', 'archive:dirty'])
  })

  it('keeps a held thread when Git cannot be read, rather than taking that as saved work', async () => {
    const fake = fakeHost([task('dirty', { doneAt: NOW - 8 * DAY })], { unsaved: { dirty: 'uncommitted' } })
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    fake.host.unsaved = async () => {
      throw new Error('git refused')
    }
    expect((await cleanup.held(NOW)).map((held) => held.taskId)).toEqual(['dirty'])
  })

  it('discards a held thread with its changes', async () => {
    const fake = fakeHost([task('dirty', { doneAt: NOW - 8 * DAY })], { unsaved: { dirty: 'uncommitted' } })
    const cleanup = new ThreadCleanup(fake.host)
    await cleanup.run(NOW)
    await cleanup.discard('dirty')
    expect(fake.removed).toEqual([{ id: 'dirty', discard: true }])
    expect(await cleanup.held(NOW)).toEqual([])
  })

  it('never takes a finished thread before its time', async () => {
    const fake = fakeHost([
      // A thread another one started, done the moment it reported back.
      task('just-reported', { doneAt: NOW }),
      task('archived-yesterday', { status: 'archived', lastActiveAt: NOW - DAY }),
    ])
    await new ThreadCleanup(fake.host).run(NOW)
    expect(fake.archived).toEqual([])
    expect(fake.removed).toEqual([])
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
