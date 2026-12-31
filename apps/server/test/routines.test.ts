import { pauseKey } from '../src/workspace/chatPause'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { AdmissionQueue } from '../src/background/admission'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import {
  nextOccurrence,
  previewOccurrences,
  routineMatches,
  RoutineService,
  routineSchema,
} from '../src/background/routines'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type RoutineInput } from '@ramu/shared/types'
import { AgentService } from '../src/agent'
import { fakeQuery } from '../src/providers/fakeAgent'
import { ChannelNotReady } from '../src/connectors/channels/transport'

// The fake agent's command reads the workspace, which no longer asks; these runs need it to wait on an approval.
vi.mock('../src/agent/permissions', async (original) => ({
  ...(await original<typeof import('../src/agent/permissions')>()),
  readsInWorkspace: () => false,
}))
import { isReadOnlyThread } from '../src/agent/readOnlyThreads'
import { markConversationThread } from '../src/workspace/channelThreads'
import { crowdedRoom } from './testRoom'

const at = (s: string) => Date.parse(s)
describe('timezone-aware recurrence', () => {
  it('defaults a new routine to the OS timezone and preserves an explicit existing zone', () => {
    const value = input({ kind: 'daily', time: '09:00' })
    const { timezone: _timezone, ...withoutZone } = value
    expect(routineSchema.parse(withoutZone).timezone).toBe(systemTimezone())
    expect(routineSchema.parse(value).timezone).toBe('Asia/Jakarta')
  })
  it('executes a one-time timestamp once', () => {
    const rule = { kind: 'once' as const, at: '2026-10-11T09:00:00+07:00' }
    expect(previewOccurrences(rule, 'Asia/Jakarta', at('2026-10-10T00:00:00Z'))).toEqual([at('2026-10-11T02:00:00Z')])
    expect(nextOccurrence(rule, 'Asia/Jakarta', at(rule.at))).toBeNull()
  })
  it('keeps weekday wall-clock time and skips weekends', () => {
    expect(
      nextOccurrence(
        { kind: 'weekly', time: '09:00', weekdays: [1, 2, 3, 4, 5] },
        'Asia/Jakarta',
        at('2026-10-09T02:00:00Z'),
      ),
    ).toBe(at('2026-10-12T02:00:00Z'))
  })
  it('skips months without the selected day', () => {
    expect(
      nextOccurrence({ kind: 'monthly', time: '09:00', day: 31 }, 'Asia/Jakarta', at('2026-01-31T02:00:00Z')),
    ).toBe(at('2026-03-31T02:00:00Z'))
  })
  it('shifts DST gaps forward and executes a repeated wall-clock time only once', () => {
    expect(nextOccurrence({ kind: 'daily', time: '02:30' }, 'America/New_York', at('2026-03-08T00:00:00Z'))).toBe(
      at('2026-03-08T07:30:00Z'),
    )
    expect(nextOccurrence({ kind: 'daily', time: '01:30' }, 'America/New_York', at('2026-11-01T00:00:00Z'))).toBe(
      at('2026-11-01T05:30:00Z'),
    )
    expect(nextOccurrence({ kind: 'daily', time: '01:30' }, 'America/New_York', at('2026-11-01T05:30:00Z'))).toBe(
      at('2026-11-02T06:30:00Z'),
    )
  })
  it('uses the persisted anchor rather than drifting with worker ticks', () => {
    expect(
      nextOccurrence(
        { kind: 'interval', minutes: 60, anchor: '2026-10-10T00:00:00Z' },
        'Asia/Jakarta',
        at('2026-10-10T02:19:00Z'),
      ),
    ).toBe(at('2026-10-10T03:00:00Z'))
  })
})
let db: Db, dir: string, ws: Workspace, service: RoutineService
let state: string
// The run thread's goal, if any, and the messages waiting to be sent to it.
let goal: { status: string; reason: string; pausedBy?: string } | null, queuedMessages: unknown[]
// A run held at a usage limit, and whether the thread continues by itself.
let limited: boolean, autoResume: boolean
let start: ReturnType<typeof vi.fn>
// Messages a routine set on a thread sent into it.
let submit: ReturnType<typeof vi.fn>
// Told when a run gives up before any thread exists.
let startFailed: ReturnType<typeof vi.fn>
const input = (rule: RoutineInput['rule']): RoutineInput => ({
  name: 'Check',
  prompt: 'Review work',
  projectId: NO_PROJECT,
  timezone: 'Asia/Jakarta',
  rule,
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
})
beforeEach(() => {
  db = openDb(':memory:')
  dir = mkdtempSync(join(tmpdir(), 'ramu-routines-'))
  ws = new Workspace(db, join(dir, 'worktrees'))
  state = 'running'
  limited = false
  autoResume = true
  goal = null
  queuedMessages = []
  start = vi.fn(() => ({ id: 'session' }))
  submit = vi.fn(async () => {})
  startFailed = vi.fn()
  const agents = {
    validateSettings: async () => {},
    startReviewed: start,
    isRecoveryPending: () => false,
    providerWait: () => (limited ? { retryAt: 1 } : null),
    autoResumeOf: () => autoResume,
    getGoal: () => goal,
    queued: () => queuedMessages,
    pausedMessages: () => null,
    get: () => ({ id: 'session', state }),
    list: () => [{ id: 'thread-session', parentId: null, state, createdAt: 0, settings: DEFAULT_AGENT_SETTINGS }],
    context: () => null,
    submit,
  } as unknown as AgentService
  service = new RoutineService(db, ws, agents, () => {}, startFailed as unknown as () => void)
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})
describe('durable dispatch', () => {
  it('sends each run of a routine set on a thread into that thread instead of starting a new one', async () => {
    const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Release', mode: 'current' })
    const s = service.save(
      { ...input({ kind: 'daily', time: '09:00' }), targetTaskId: thread.id },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-10T03:00:00Z'))
    expect(start).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith('thread-session', 'Review work', 'queue', [], undefined, true, {
      kind: 'ramu',
      title: 'Scheduled message: {0}',
      values: { 0: 'Check' },
      routine: { id: s.id, name: 'Check' },
      detail: 'Review work',
    })
    expect(service.runs(s.id)[0]).toMatchObject({ taskId: thread.id, sessionId: 'thread-session', status: 'running' })
    state = 'idle'
    await service.tick(at('2026-10-10T04:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
    // A deleted thread fails the run rather than starting a new thread in its place.
    await ws.deleteTask(thread.id, false)
    await service.tick(at('2026-10-11T03:00:00Z'))
    expect(start).not.toHaveBeenCalled()
    expect(service.runs(s.id)[0]?.error).toContain('deleted')
  })
  it('holds runs for a paused chat’s thread, then sends only the latest on Resume', async () => {
    const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Release', mode: 'current' })
    const s = service.save(
      { ...input({ kind: 'daily', time: '09:00' }), targetTaskId: thread.id },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    ws.setAppState(pauseKey(thread.id), { at: 1 })
    await service.tick(at('2026-10-10T03:00:00Z'))
    await service.tick(at('2026-10-11T03:00:00Z'))
    await service.tick(at('2026-10-11T03:01:00Z'))
    expect(submit).not.toHaveBeenCalled()
    expect(service.runs(s.id).map((run) => run.status)).toEqual(['queued', 'missed', 'missed'])
    db.prepare('DELETE FROM app_state WHERE key = ?').run(pauseKey(thread.id))
    await service.tick(at('2026-10-11T03:02:00Z'))
    expect(submit).toHaveBeenCalledTimes(1)
  })
  it('holds a run while the host has no room, keeping its thread, and starts it once there is room', async () => {
    const room = crowdedRoom()
    const admission = new AdmissionQueue({ room })
    service.admission = admission
    const s = service.save(input({ kind: 'daily', time: '09:00' }), undefined, at('2026-10-09T00:00:00Z'))
    await service.tick(at('2026-10-10T03:00:00Z'))
    expect(start).not.toHaveBeenCalled()
    const [run] = service.runs(s.id)
    expect(run).toMatchObject({ status: 'queued', taskId: expect.any(String) })
    expect(admission.waitOf(run!.taskId!)).toEqual({ position: 1, why: 'memory', since: expect.any(Number) })
    // A later tick neither starts it nor makes a second thread or a second place in line.
    await service.tick(at('2026-10-10T03:05:00Z'))
    expect(start).not.toHaveBeenCalled()
    expect(admission.queued()).toEqual([run!.taskId])
    room.now = null
    admission.pump()
    await service.tick(at('2026-10-10T03:06:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0]![0]).toBe(run!.taskId)
    // The thread opens with the routine's message, not one the person typed.
    expect(start.mock.calls[0]![5]).toMatchObject({ kind: 'ramu', title: 'Routine: {0}', values: { 0: s.name } })
    expect(service.runs(s.id)[0]).toMatchObject({ status: 'running', taskId: run!.taskId })
    admission.stop()
  })
  it('refuses a thread from another project', () => {
    db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('other', 'Other', 0);
             INSERT INTO tasks (id, project_id, title, mode, status, created_at)
             VALUES ('elsewhere', 'other', 'Elsewhere', 'current', 'idle', 0);`)
    expect(() => service.save({ ...input({ kind: 'daily', time: '09:00' }), targetTaskId: 'elsewhere' })).toThrow(
      'another repository',
    )
  })
  const onThread = async (title = 'Release') => {
    const thread = await ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    const routine = service.save(
      { ...input({ kind: 'daily', time: '09:00' }), targetTaskId: thread.id, sourceTaskId: thread.id },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    return { thread, routine }
  }
  it('pauses a routine whose thread was archived or deleted, says why, and does not retry', async () => {
    const lost = vi.fn()
    service.targetLost = lost
    const archived = await onThread()
    ws.setArchived(archived.thread.id, true)
    const deleted = await onThread('Standup')
    await ws.deleteTask(deleted.thread.id, false)
    expect(service.get(deleted.routine.id).destination).toEqual({ kind: 'thread', title: 'Standup', state: 'deleted' })
    await service.tick(at('2026-10-10T03:00:00Z'))
    expect(submit).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
    for (const { routine } of [archived, deleted]) {
      expect(service.get(routine.id).state).toBe('paused')
      expect(service.runs(routine.id)[0]).toMatchObject({ status: 'failed', attempts: 0 })
    }
    expect(service.get(archived.routine.id).pausedReason).toContain('“Release” is archived')
    expect(service.get(deleted.routine.id).pausedReason).toContain('“Standup” was deleted')
    expect(lost).toHaveBeenCalledTimes(2)
  })
  describe('when the person archives its thread', () => {
    const now = at('2026-10-09T12:00:00Z')
    const wait = (taskId: string) =>
      service.save(
        {
          ...input({ kind: 'connector', event: 'mail-received' }),
          name: 'PR merged',
          prompt: '',
          targetTaskId: taskId,
          once: true,
          by: 'in 3 days',
        },
        undefined,
        now,
      )
    const archive = (thread: { id: string; title: string }, when = now) => {
      service.pauseForArchive(thread.id, thread.title, when)
      ws.setArchived(thread.id, true)
    }

    it('says what depends on it, and leaves out paused routines and ones with threads of their own', async () => {
      const { thread, routine } = await onThread()
      const paused = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      service.pause(paused.id, true)
      service.save({ ...input({ kind: 'daily', time: '10:00' }), sourceTaskId: thread.id })
      service.save({
        ...input({ kind: 'daily', time: '10:00' }),
        prompt: '',
        message: 'Water',
        sourceTaskId: thread.id,
      })
      const waiting = wait(thread.id)
      const told = service.save({
        ...input({ kind: 'daily', time: '10:00' }),
        message: 'Look',
        targetTaskId: thread.id,
      })
      const found = service.ofThreads([thread.id])
      expect(found.reminders).toBe(1)
      expect(found.routines.map((entry) => entry.id).sort()).toEqual([routine.id, waiting.id, told.id].sort())
      expect(found.routines.find((entry) => entry.id === waiting.id)).toMatchObject({ wait: true, nextRunAt: null })
      expect(found.routines.find((entry) => entry.id === told.id)).toMatchObject({ messages: true })
      expect(service.ofThreads(['another'])).toEqual({ routines: [], reminders: 0 })
    })
    it('pauses at once without a notice, and Undo restores exactly that with its waits', async () => {
      service.targetLost = vi.fn()
      service.waitEnded = vi.fn()
      const { thread, routine } = await onThread()
      const before = await onThread('Other')
      const earlier = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      service.pause(earlier.id, true)
      const waiting = wait(thread.id)
      const kept = service.get(waiting.id)
      const next = service.get(routine.id).nextRunAt
      archive(thread)
      expect(service.get(routine.id)).toMatchObject({ state: 'paused' })
      expect(service.get(routine.id).pausedReason).toContain('“Release” is archived')
      expect(service.find(waiting.id)).toBeNull()
      expect(service.get(before.routine.id).state).toBe('active')
      expect(service.targetLost).not.toHaveBeenCalled()
      expect(service.waitEnded).not.toHaveBeenCalled()

      service.undoArchivePause(thread.id)
      ws.setArchived(thread.id, false)
      expect(service.get(routine.id)).toMatchObject({ state: 'active', nextRunAt: next })
      expect(service.get(routine.id).pausedReason).toBeUndefined()
      expect(service.get(waiting.id)).toEqual(kept)
      expect(service.get(earlier.id).state).toBe('paused')
    })
    it('brings a run that was waiting back with Undo', async () => {
      const { thread, routine } = await onThread()
      db.prepare(
        "INSERT INTO routine_runs (id,routine_id,due_at,status,created_at) VALUES ('waiting', ?, 1, 'queued', 1)",
      ).run(routine.id)
      archive(thread)
      expect(service.runs(routine.id)[0]!.status).toBe('missed')
      service.undoArchivePause(thread.id)
      expect(service.runs(routine.id)[0]).toMatchObject({ status: 'queued', error: null })
    })
    it('keeps an edit made in between, and leaves one sent elsewhere paused', async () => {
      const { thread, routine } = await onThread()
      const moved = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Other', mode: 'current' })
      archive(thread)
      const edited = service.save(
        { ...input({ kind: 'daily', time: '11:00' }), name: 'Renamed', targetTaskId: thread.id },
        routine.id,
        now,
      )
      service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: other.id }, moved.id, now)
      service.undoArchivePause(thread.id)
      expect(service.get(routine.id)).toMatchObject({ state: 'active', name: 'Renamed', nextRunAt: edited.nextRunAt })
      expect(service.get(moved.id).state).toBe('paused')
    })
    it('offers to resume only what archiving paused, and missed times never run', async () => {
      const { thread, routine } = await onThread()
      const earlier = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      service.pause(earlier.id, true)
      const resumed = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      archive(thread)
      service.pause(resumed.id, false)
      service.pause(resumed.id, true)
      ws.setArchived(thread.id, false)
      service.forgetArchive(thread.id)
      expect(service.ofThreads([thread.id]).routines).toEqual([
        expect.objectContaining({ id: routine.id, pausedByArchive: true }),
      ])
      service.pause(routine.id, false)
      expect(service.get(routine.id).nextRunAt).toBeGreaterThan(Date.now())
      expect(service.ofThreads([thread.id]).routines).toEqual([expect.not.objectContaining({ pausedByArchive: true })])
      expect(service.runs(routine.id)).toEqual([])
    })
    it('takes back only the latest archiving', async () => {
      const { thread, routine } = await onThread()
      archive(thread)
      ws.setArchived(thread.id, false)
      service.forgetArchive(thread.id)
      const later = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      archive(thread, now + 1)
      service.undoArchivePause(thread.id)
      expect(service.get(later.id).state).toBe('active')
      expect(service.get(routine.id).state).toBe('paused')
    })
    it('asks for another place once the thread is deleted, and ends its waits', async () => {
      const lost = vi.fn()
      service.targetLost = lost
      const { thread, routine } = await onThread()
      archive(thread)
      const after = service.save({ ...input({ kind: 'daily', time: '10:00' }), targetTaskId: thread.id })
      const waiting = wait(thread.id)
      await ws.deleteTask(thread.id, false)
      service.threadDeleted(thread.id, thread.title)
      for (const id of [routine.id, after.id]) {
        expect(service.get(id).state).toBe('paused')
        expect(service.get(id).pausedReason).toContain('“Release” was deleted')
      }
      expect(service.find(waiting.id)).toBeNull()
      // The one archiving paused was already the person's choice.
      expect(lost).toHaveBeenCalledTimes(1)
    })
  })
  it('reopens a done thread to send into it', async () => {
    const { thread } = await onThread()
    ws.setDone(thread.id, true)
    await service.tick(at('2026-10-10T03:00:00Z'))
    expect(ws.getTask(thread.id).doneAt).toBeNull()
    expect(submit).toHaveBeenCalledTimes(1)
  })
  it('stays editable after the chat it was asked in is deleted', async () => {
    const { thread, routine } = await onThread()
    await ws.deleteTask(thread.id, false)
    const { destination: _gone, ...saved } = service.get(routine.id)
    const edited = service.save({ ...saved, targetTaskId: null, name: 'Renamed' }, routine.id)
    expect(edited.name).toBe('Renamed')
    expect(edited.sourceTaskId).toBeUndefined()
    expect(edited.destination).toBeUndefined()
  })
  it('coalesces missed daily runs and prevents duplicate dispatch', async () => {
    const s = service.save(input({ kind: 'daily', time: '09:00' }), undefined, at('2026-10-01T00:00:00Z'))
    await Promise.all([service.tick(at('2026-10-10T03:00:00Z')), service.tick(at('2026-10-10T03:00:00Z'))])
    expect(start).toHaveBeenCalledTimes(1)
    // The latest time runs; the nine before it, while the host was off, are one missed run on the record.
    const runs = service.runs(s.id)
    expect(runs.find((run) => run.status !== 'missed')?.dueAt).toBe(at('2026-10-10T02:00:00Z'))
    expect(runs.filter((run) => run.status === 'missed')).toEqual([
      expect.objectContaining({
        dueAt: at('2026-10-01T02:00:00Z'),
        error: expect.stringContaining('Missed 9 times'),
      }),
    ])
    expect(service.get(s.id).nextRunAt).toBe(at('2026-10-11T02:00:00Z'))
  })
  it('runs again after the thread of a run still marked running is deleted', async () => {
    const s = service.save(input({ kind: 'daily', time: '09:00' }), undefined, at('2026-10-09T00:00:00Z'))
    await service.tick(at('2026-10-10T03:00:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    await ws.deleteTask(service.runs(s.id)[0]!.taskId!, false)
    await service.tick(at('2026-10-11T03:00:00Z'))
    expect(start).toHaveBeenCalledTimes(2)
    expect(service.runs(s.id).find((run) => run.error === 'Thread deleted')?.status).toBe('cancelled')
  })
  it('catches up a one-time run and completes its routine permanently', async () => {
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-11T00:00:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    expect(service.get(s.id).state).toBe('completed')
    expect(ws.getTask(service.runs(s.id)[0]!.taskId!).routineId).toBe(s.id)
    state = 'idle'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
    expect(start).toHaveBeenCalledTimes(1)
  })
  it('keeps a run held at a usage limit running instead of completed, and completes it after it continues', async () => {
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-11T00:00:00Z'))
    // The thread is idle because it is waiting for the reset, not because it finished.
    state = 'idle'
    limited = true
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    limited = false
    await service.tick(at('2026-10-12T00:01:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
  })
  it('stops a run at its usage limit with the reason when auto-resume is off, and never marks it failed', async () => {
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-11T00:00:00Z'))
    state = 'idle'
    limited = true
    autoResume = false
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({
      status: 'interrupted',
      error: expect.stringContaining('Usage limit'),
    })
  })
  it('records a skipped missed occurrence without launching an agent', async () => {
    const s = service.save(
      { ...input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }), missedPolicy: 'skip' },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-11T00:00:00Z'))
    expect(start).not.toHaveBeenCalled()
    expect(service.runs(s.id)[0]?.status).toBe('missed')
  })
  it('starts an occurrence once, on time, whatever else works in the checkout', async () => {
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-10T02:00:00Z'))
    await service.tick(at('2026-10-10T02:01:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    expect(service.runs(s.id)).toHaveLength(1)
  })
  it('does not replay an interrupted agent after service recovery', async () => {
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-10T02:00:00Z'))
    service.recover()
    await service.tick(at('2026-10-11T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('interrupted')
    expect(start).toHaveBeenCalledTimes(1)
  })
  it('continues the existing scheduled thread after restart without creating another occurrence', async () => {
    const original = new AgentService(db, () => {}, fakeQuery)
    vi.spyOn(original, 'validateSettings').mockResolvedValue()
    const originalRoutines = new RoutineService(db, ws, original, () => {})
    const scheduled = originalRoutines.save(
      {
        ...input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
        settings: { ...DEFAULT_AGENT_SETTINGS, access: 'edits' },
      },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await originalRoutines.tick(at('2026-10-10T02:00:00Z'))
    const run = originalRoutines.runs(scheduled.id)[0]!
    const waitForInput = async (agents: AgentService) => {
      for (let i = 0; i < 100; i++) {
        if (agents.get(run.sessionId!).state === 'needs-input') return
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      throw new Error('Expected pending approval')
    }
    await waitForInput(original)
    original.prepareForRestart()
    original.stopAll(true)
    const restored = new AgentService(db, () => {}, fakeQuery)
    restored.markRestoredOnBoot()
    const restoredRoutines = new RoutineService(db, ws, restored, () => {})
    restoredRoutines.recover()
    await restoredRoutines.tick(at('2026-10-11T00:00:00Z'))
    expect(restoredRoutines.runs(scheduled.id)[0]?.status).toBe('running')
    await restored.resumeInterruptedChats()
    await waitForInput(restored)
    await restoredRoutines.tick(at('2026-10-11T00:00:00Z'))
    expect(restoredRoutines.runs(scheduled.id)).toHaveLength(1)
    expect(restoredRoutines.runs(scheduled.id)[0]).toMatchObject({
      id: run.id,
      sessionId: run.sessionId,
      taskId: run.taskId,
      status: 'needs-input',
    })
    expect(restored.events(run.sessionId!).filter((e) => e.kind === 'user')).toHaveLength(1)
    restored.stopAll()
  })
  it('bounds retries before an agent starts', async () => {
    start.mockImplementation(() => {
      throw new Error('Temporary startup failure')
    })
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-10T02:00:00Z'))
    await service.tick(at('2026-10-10T02:02:00Z'))
    await service.tick(at('2026-10-10T02:10:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({ attempts: 3, status: 'failed', retryAt: null })
  })
  it('tells the phone once, and only when the third start fails before any thread exists', async () => {
    start.mockImplementation(() => {
      throw new Error('Temporary startup failure')
    })
    const s = service.save(
      input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
    await service.tick(at('2026-10-10T02:00:00Z'))
    await service.tick(at('2026-10-10T02:02:00Z'))
    expect(startFailed).not.toHaveBeenCalled()
    await service.tick(at('2026-10-10T02:10:00Z'))
    expect(startFailed).toHaveBeenCalledTimes(1)
    expect(startFailed.mock.calls[0]![0]).toMatchObject({ routineId: s.id, status: 'failed', attempts: 3 })
    await service.tick(at('2026-10-10T02:30:00Z'))
    expect(startFailed).toHaveBeenCalledTimes(1)
  })
  it('does not use the start-failure hook for a run whose thread failed later', async () => {
    service.save(input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }), undefined, at('2026-10-09T00:00:00Z'))
    await service.tick(at('2026-10-10T02:00:00Z'))
    state = 'failed'
    await service.tick(at('2026-10-10T02:05:00Z'))
    expect(startFailed).not.toHaveBeenCalled()
  })
})

const recordResult = (isError: boolean, text: string, seq = 1) => {
  const taskId = service.runs()[0]!.taskId!
  db.prepare(
    "INSERT OR IGNORE INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('session',?,'codex','/tmp','idle',1)",
  ).run(taskId)
  db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
    'session',
    seq,
    JSON.stringify({ kind: 'result', isError, text, costUsd: null }),
  )
}
const onceRun = async () => {
  const s = service.save(
    input({ kind: 'once', at: '2026-10-10T09:00:00+07:00' }),
    undefined,
    at('2026-10-09T00:00:00Z'),
  )
  await service.tick(at('2026-10-11T00:00:00Z'))
  return s
}
describe('run outcomes', () => {
  it('records a failed thread with its last error, not as a finished run', async () => {
    const s = await onceRun()
    recordResult(true, 'Tests failed:\n  3 errors')
    state = 'failed'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({ status: 'failed', error: 'Tests failed: 3 errors' })
  })
  it('does not read an idle thread whose last result was an error as a success', async () => {
    const s = await onceRun()
    recordResult(true, 'Provider returned an error')
    state = 'idle'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({ status: 'failed', error: 'Provider returned an error' })
  })
  it('still succeeds when a later turn recovered, and when an idle thread has no error', async () => {
    const s = await onceRun()
    recordResult(true, 'Flaky first attempt', 1)
    recordResult(false, 'Done', 2)
    state = 'idle'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({ status: 'completed', error: null })
  })
  it('records a stop by the user as cancelled, and a restart as interrupted', async () => {
    const s = await onceRun()
    state = 'stopped'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('cancelled')
    db.prepare("UPDATE routine_runs SET status='running'").run()
    // Restart recovery records the turn that was still running when the host stopped.
    db.prepare(
      "INSERT OR IGNORE INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('session',?,'codex','/tmp','restored',1)",
    ).run(service.runs()[0]!.taskId!)
    db.prepare("INSERT INTO agent_interrupted_turns (session_id, at) VALUES ('session', 1)").run()
    state = 'restored'
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('interrupted')
  })
  it('keeps a run going while its goal continues or messages are queued', async () => {
    const s = await onceRun()
    state = 'idle'
    goal = { status: 'active', reason: '' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    goal = { status: 'paused', pausedBy: 'provider-limit', reason: '' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    // The merged shape of the same hold: paused by a usage limit still runs; paused by the user does not.
    goal = { status: 'paused', pausedBy: 'provider-limit', reason: '' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    goal = null
    queuedMessages = [{ id: 'm' }]
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    queuedMessages = []
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
  })
  it('does not keep a run going for a goal the user paused', async () => {
    const s = await onceRun()
    state = 'idle'
    goal = { status: 'paused', pausedBy: 'user', reason: '' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
  })
  it('records a blocked or out-of-turns goal as needing input, with the reason', async () => {
    const s = await onceRun()
    state = 'idle'
    goal = { status: 'blocked', reason: 'Need the production API token' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({ status: 'needs-input', error: 'Need the production API token' })
    goal = { status: 'completed', reason: 'Evidence' }
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('completed')
  })
  it('does not treat the error result of a usage limit as a failure', async () => {
    const s = await onceRun()
    recordResult(true, 'usage_limit_reached')
    state = 'idle'
    limited = true
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    autoResume = false
    await service.tick(at('2026-10-12T00:00:00Z'))
    expect(service.runs(s.id)[0]).toMatchObject({
      status: 'interrupted',
      error: expect.stringContaining('Usage limit'),
    })
  })
})
describe('repeated failure', () => {
  const hourly = () =>
    service.save(
      input({ kind: 'interval', minutes: 60, anchor: '2026-10-10T00:00:00Z' }),
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
  const runAt = async (hour: number, ending: string) => {
    state = ending
    await service.tick(at('2026-10-10T00:00:00Z') + hour * 3600_000)
  }
  it('pauses the routine after three failed runs in a row and keeps the reason', async () => {
    const s = hourly()
    await runAt(1, 'failed')
    recordResult(true, 'Build is broken')
    await runAt(2, 'failed')
    expect(service.get(s.id).state).toBe('active')
    await runAt(3, 'failed')
    expect(service.get(s.id)).toMatchObject({
      state: 'paused',
      pausedReason: expect.stringMatching(/Paused after 3 failed runs in a row\..*Build is broken/),
    })
    await runAt(4, 'failed')
    expect(start).toHaveBeenCalledTimes(3)
  })
  it('does not pause when a success or an unfinished run breaks the streak', async () => {
    const s = hourly()
    await runAt(1, 'failed')
    await runAt(2, 'idle')
    await runAt(3, 'failed')
    await runAt(4, 'stopped')
    await runAt(5, 'failed')
    expect(service.get(s.id).state).toBe('active')
    expect(
      service
        .runs(s.id)
        // The hours before the first run, when nothing ran, are one missed run on the record; it breaks no streak.
        .filter((r) => r.status !== 'missed')
        .sort((a, b) => a.dueAt - b.dueAt)
        .map((r) => r.status),
    ).toEqual(['failed', 'completed', 'failed', 'cancelled', 'failed'])
  })
  it('counts again from zero after a resume, and drops the reason', async () => {
    const s = hourly()
    for (const hour of [1, 2, 3]) await runAt(hour, 'failed')
    expect(service.get(s.id).state).toBe('paused')
    service.pause(s.id, false)
    expect(service.get(s.id)).toMatchObject({ state: 'active' })
    expect(service.get(s.id).pausedReason).toBeUndefined()
    // After the resume the routine is due again from now on.
    const later = async (hour: number) => {
      state = 'failed'
      await service.tick(Date.now() + hour * 3600_000)
    }
    await later(1)
    await later(2)
    expect(service.get(s.id).state).toBe('active')
    await later(3)
    expect(service.get(s.id).state).toBe('paused')
  })
  it('keeps a pause reason through an edit while paused, and pauses when startup keeps failing', async () => {
    start.mockImplementation(() => {
      throw new Error('Cannot start')
    })
    const s = hourly()
    for (const hour of [1, 2, 3]) {
      const base = at('2026-10-10T00:00:00Z') + hour * 3600_000
      await service.tick(base)
      await service.tick(base + 2 * 60_000)
      await service.tick(base + 10 * 60_000)
    }
    expect(service.get(s.id)).toMatchObject({ state: 'paused', pausedReason: expect.stringContaining('Cannot start') })
    const reason = service.get(s.id).pausedReason
    service.save({ ...input({ kind: 'interval', minutes: 60, anchor: '2026-10-10T00:00:00Z' }), name: 'Renamed' }, s.id)
    expect(service.get(s.id)).toMatchObject({ state: 'paused', name: 'Renamed', pausedReason: reason })
  })
})

describe('run history pages', () => {
  it('reads one routine’s whole history a page at a time, past what the recent list keeps', () => {
    const s = service.save(input({ kind: 'daily', time: '09:00' }), undefined, at('2026-10-09T00:00:00Z'))
    const other = service.save(input({ kind: 'daily', time: '10:00' }), undefined, at('2026-10-09T00:00:00Z'))
    const insert = db.prepare(
      "INSERT INTO routine_runs (id,routine_id,due_at,status,created_at) VALUES (?,?,?,'completed',?)",
    )
    // Two runs share a time, so the cursor must tell them apart by id.
    for (let index = 0; index < 205; index++)
      insert.run(`r${String(index).padStart(3, '0')}`, s.id, index, index === 1 ? 0 : index)
    for (let index = 0; index < 5; index++) insert.run(`o${index}`, other.id, index, 1000 + index)
    const seen: string[] = []
    let cursor: string | null = null
    do {
      const page = service.runsPage(s.id, cursor, 100)
      seen.push(...page.items.map((run) => run.id))
      cursor = page.next
    } while (cursor)
    expect(seen).toHaveLength(205)
    expect(new Set(seen).size).toBe(205)
    expect(seen[0]).toBe('r204')
    expect(seen.slice(-2)).toEqual(['r001', 'r000'])
    expect(() => service.runsPage(s.id, 'not-a-cursor', 10)).toThrow('This list changed')
  })
})

describe('reminders', () => {
  const timing = (fields: Record<string, unknown> = {}) =>
    ({
      kind: 'timing',
      every: { unit: 'day', count: 1 },
      start: '2026-12-01T00:00:00+07:00',
      times: ['09:00'],
      ...fields,
    }) as RoutineInput['rule']
  const reminder = (rule: RoutineInput['rule']): RoutineInput => ({
    ...input(rule),
    prompt: '',
    message: 'Review #491',
  })

  const deliver = {
    channel: 'whatsapp' as const,
    chatId: '1203-99@g.us',
    kind: 'group' as const,
    name: 'Rumah Tangga',
  }
  const posted = (rule: RoutineInput['rule']): RoutineInput => ({ ...reminder(rule), deliver })

  it('posts each time to its group as a run, and not as a reminder for the person', async () => {
    const post = vi.fn(async () => {})
    const remind = vi.fn()
    service.post = post
    service.remind = remind
    const s = service.save(posted(timing({ headsUp: [60], limit: 2 })), undefined, at('2026-11-30T00:00:00Z'))
    await service.tick(at('2026-12-01T01:00:00Z'))
    expect(post).toHaveBeenLastCalledWith(deliver, 'Review #491 (Tue 1 Dec, 09:00)')
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(post).toHaveBeenLastCalledWith(deliver, 'Review #491')
    expect(remind).not.toHaveBeenCalled()
    expect(service.runs(s.id).map((run) => run.status)).toEqual(['completed', 'completed'])
    service.runNow(s.id)
    await service.tick(at('2026-12-01T03:00:00Z'))
    expect(post).toHaveBeenCalledTimes(3)
  })

  it('records a post that cannot reach the group as a failed run', async () => {
    service.post = async () => {
      throw new Error('WhatsApp cannot post in the group')
    }
    const s = service.save(posted(timing()), undefined, at('2026-12-01T00:00:00Z'))
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(service.runs(s.id)).toMatchObject([{ status: 'failed', error: 'WhatsApp cannot post in the group' }])
    expect(startFailed).toHaveBeenCalledTimes(1)
  })

  it('waits for the chat app to connect, then gives up', async () => {
    let calls = 0
    service.post = async () => {
      calls++
      throw new ChannelNotReady('WhatsApp is not connected right now.')
    }
    const s = service.save(posted(timing()), undefined, at('2026-12-01T00:00:00Z'))
    let now = at('2026-12-01T02:00:00Z')
    await service.tick(now)
    expect(service.runs(s.id)).toMatchObject([{ status: 'queued' }])
    expect(startFailed).not.toHaveBeenCalled()
    for (const minutes of [1, 2, 4, 8]) await service.tick((now += minutes * 60_000))
    expect(calls).toBe(5)
    expect(service.runs(s.id)).toMatchObject([{ status: 'failed', attempts: 5 }])
    expect(startFailed).toHaveBeenCalledTimes(1)
  })

  it('does not post again after the host stopped mid-send', async () => {
    let calls = 0
    service.post = () => {
      calls++
      return new Promise(() => {})
    }
    const s = service.save(posted(timing()), undefined, at('2026-12-01T00:00:00Z'))
    void service.tick(at('2026-12-01T02:00:00Z'))
    service.recover()
    expect(service.runs(s.id)).toMatchObject([{ status: 'failed' }])
    expect(calls).toBe(1)
  })

  it('takes a group only for a routine with a message and no prompt', () => {
    expect(() => service.save({ ...posted(timing()), prompt: 'Review' })).toThrow('message only')
    expect(() => service.save({ ...posted(timing()), message: '', prompt: 'x' })).toThrow('message only')
    expect(() => service.save({ ...posted(timing()), deliver: { ...deliver, chatId: '628@s.whatsapp.net' } })).toThrow(
      'not a chat id',
    )
  })

  it('sends a message-only reminder at its time with no thread and no model call', async () => {
    const sent: { occurrence: number; headsUp: number | null }[] = []
    service.remind = (_s, reminderAt) => sent.push(reminderAt)
    const s = service.save(reminder(timing({ limit: 1 })), undefined, at('2026-12-01T00:00:00Z'))
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(sent).toEqual([{ occurrence: at('2026-12-01T02:00:00Z'), headsUp: null }])
    expect(service.runs(s.id)).toMatchObject([{ status: 'completed', taskId: null, sessionId: null }])
    expect(ws.listTasks()).toHaveLength(0)
    expect(service.get(s.id).state).toBe('completed')
  })

  it('sends heads-ups before the time, then the time itself', async () => {
    const sent: (number | null)[] = []
    service.remind = (_s, { headsUp }) => sent.push(headsUp)
    const s = service.save(reminder(timing({ headsUp: [60], limit: 1 })), undefined, at('2026-11-30T00:00:00Z'))
    expect(service.get(s.id).nextRunAt).toBe(at('2026-12-01T01:00:00Z'))
    await service.tick(at('2026-12-01T01:00:00Z'))
    expect(service.runs(s.id)).toHaveLength(0)
    expect(service.get(s.id).nextRunAt).toBe(at('2026-12-01T02:00:00Z'))
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(sent).toEqual([60, null])
  })

  it('sends a snoozed reminder again, and Done ends one that repeats until done', async () => {
    const sent: number[] = []
    service.remind = () => sent.push(1)
    const s = service.save(
      reminder(timing({ every: { unit: 'minute', count: 30 }, untilDone: true, start: '2026-12-01T09:00:00+07:00' })),
      undefined,
      at('2026-12-01T01:00:00Z'),
    )
    await service.tick(at('2026-12-01T02:00:00Z'))
    service.snooze(s.id, at('2026-12-01T02:10:00Z'), at('2026-12-01T02:01:00Z'))
    expect(service.get(s.id).nextRunAt).toBe(at('2026-12-01T02:10:00Z'))
    await service.tick(at('2026-12-01T02:10:00Z'))
    expect(sent).toHaveLength(2)
    expect(service.get(s.id).nextRunAt).toBe(at('2026-12-01T02:30:00Z'))
    expect(service.markDone(s.id).state).toBe('completed')
  })

  it('still sends the message when the run with a prompt is queued', async () => {
    const sent: number[] = []
    service.remind = () => sent.push(1)
    const s = service.save(
      { ...input(timing({ limit: 1 })), message: 'Release notes are ready' },
      undefined,
      at('2026-12-01T00:00:00Z'),
    )
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(sent).toHaveLength(1)
    expect(service.runs(s.id)[0]?.taskId).not.toBeNull()
  })

  it('says a routine back in words with its next times, and skips only the next one', () => {
    const s = service.save(reminder(timing({ workingDays: true })), undefined, at('2026-12-01T00:00:00Z'))
    const said = service.said(s, at('2026-12-01T00:00:00Z'))
    expect(said.timing).toBe('Every working day at 09:00')
    expect(said.nextTimes).toEqual(['Tue 1 Dec 2026 09:00', 'Wed 2 Dec 2026 09:00', 'Thu 3 Dec 2026 09:00'])
    service.skipNext(s.id, at('2026-12-01T00:00:00Z'))
    expect(service.said(service.get(s.id), at('2026-12-01T00:00:00Z')).nextTimes[0]).toBe('Wed 2 Dec 2026 09:00')
  })

  it('pauses a routine whose results nobody opened for 14 days, and not one that is read', async () => {
    const paused: string[] = []
    service.unreadPaused = (routine) => paused.push(routine.id)
    const daily = (name: string) => service.save({ ...reminder(timing()), name }, undefined, at('2026-12-01T00:00:00Z'))
    const unread = daily('Unread')
    const read = daily('Read')
    for (let day = 1; day <= 15; day++) {
      const now = at('2026-12-01T02:00:00Z') + (day - 1) * 86400000
      await service.tick(now)
      service.opened(read.id, now)
    }
    await service.tick(at('2026-12-16T03:00:00Z'))
    expect(service.get(unread.id)).toMatchObject({ state: 'paused', pausedReason: expect.stringContaining('14 days') })
    expect(service.get(read.id).state).toBe('active')
    expect(paused).toEqual([unread.id])
    // Resuming counts afresh.
    expect(service.pause(unread.id, false).state).toBe('active')
  })

  it('moves only the next time of a repeating reminder, also one made with a plain daily time', () => {
    const s = service.save(
      { ...input({ kind: 'daily', time: '09:00' }), prompt: '', message: 'Standup' },
      undefined,
      at('2026-12-01T00:00:00Z'),
    )
    const moved = service.moveNext(s.id, at('2026-12-01T03:00:00Z'), at('2026-12-01T00:00:00Z'))
    expect(moved.snoozedUntil).toBe(at('2026-12-01T03:00:00Z'))
    const said = service.said(moved, at('2026-12-01T00:00:00Z'))
    // Today's 09:00 is skipped; tomorrow's stays.
    expect(said.nextTimes[0]).toBe('Wed 2 Dec 2026 09:00')
    expect(moved.nextRunAt).toBe(at('2026-12-01T03:00:00Z'))
    const work = service.save(input({ kind: 'daily', time: '09:00' }))
    expect(() => service.moveNext(work.id, at('2026-12-01T03:00:00Z'))).toThrow(/message/)
  })

  it('refuses a routine with neither a prompt nor a message', () => {
    expect(() => service.save({ ...input(timing()), prompt: '' })).toThrow(/prompt, a message/)
  })
})

describe('monthly limits', () => {
  afterEach(() => vi.restoreAllMocks())
  const daily = { kind: 'daily', time: '09:00' } as const
  it('refuses a start at the limit before any spend, pauses the routine and still sends its message', async () => {
    const reached: string[] = []
    const sent: string[] = []
    service.limitReached = (routine) => reached.push(routine.id)
    service.remind = (routine) => sent.push(routine.id)
    service.meter = { usd: () => 12, billed: () => true, planPercent: () => null }
    const s = service.save(
      { ...input(daily), message: 'Nightly check', limit: { usd: 10 } },
      undefined,
      at('2026-12-01T00:00:00Z'),
    )
    // A first run must exist this month for its threads to count.
    db.prepare(
      "INSERT INTO routine_runs (id,routine_id,due_at,status,created_at,session_id) VALUES ('old',?,?,'completed',?,'s1')",
    ).run(s.id, at('2026-12-01T00:30:00Z'), at('2026-12-01T00:30:00Z'))
    await service.tick(at('2026-12-01T02:00:00Z'))
    const run = service.runs(s.id).find((r) => r.id !== 'old')
    expect(run).toMatchObject({ status: 'missed', error: 'Monthly limit reached', taskId: null })
    expect(service.get(s.id)).toMatchObject({ state: 'paused', pausedReason: expect.stringContaining('monthly limit') })
    expect(reached).toEqual([s.id])
    expect(sent).toEqual([s.id])
    expect(service.spent(service.get(s.id), at('2026-12-01T02:00:00Z'))).toEqual({
      usd: 12,
      planPercent: 0,
      billed: true,
    })
  })

  it("counts a run's share of the plan's weekly window from start to end", async () => {
    // The run is filed under the month it started in.
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-01T00:00:00Z') })
    onTestFinished(() => void vi.useRealTimers())
    let percent = 10
    // A run is stamped with the clock, which has to be in the month this counts.
    vi.spyOn(Date, 'now').mockReturnValue(at('2026-12-01T02:00:00Z'))
    service.meter = { usd: () => 0, billed: () => false, planPercent: () => percent }
    const s = service.save({ ...input(daily), limit: { planPercent: 3 } }, undefined, at('2026-12-01T00:00:00Z'))
    await service.tick(at('2026-12-01T02:00:00Z'))
    expect(service.runs(s.id)[0]?.status).toBe('running')
    percent = 14
    expect(service.spent(service.get(s.id), at('2026-12-01T03:00:00Z')).planPercent).toBe(4)
    // A month later the count starts again.
    expect(service.spent(service.get(s.id), at('2027-01-02T03:00:00Z')).planPercent).toBe(0)
  })
})

describe('monthly estimate', () => {
  it('counts the times in the next 30 days and averages what its runs used', async () => {
    service.meter = { usd: () => 6, billed: () => true, planPercent: () => null }
    const value = input({ kind: 'weekly', time: '09:00', weekdays: [1, 2, 3, 4, 5] })
    expect(service.estimate(value, undefined, at('2026-12-01T00:00:00Z'))).toEqual({
      runsPerMonth: 22,
      billed: true,
      perRun: null,
      free: false,
    })
    const s = service.save(value, undefined, at('2026-12-01T00:00:00Z'))
    for (const n of [1, 2, 3])
      db.prepare(
        "INSERT INTO routine_runs (id,routine_id,due_at,status,created_at,session_id) VALUES (?,?,?,'completed',?,?)",
      ).run(`r${n}`, s.id, at('2026-11-20T02:00:00Z') + n, at('2026-11-20T02:00:00Z') + n, `s${n}`)
    expect(service.estimate(value, s.id, at('2026-12-01T00:00:00Z')).perRun).toEqual({ usd: 2, planPercent: 0 })
  })

  it('has no count for an event trigger, and a message alone costs nothing', () => {
    expect(
      service.estimate({ ...input({ kind: 'connector', event: 'review-requested' }), prompt: '', message: 'Review' }),
    ).toMatchObject({ runsPerMonth: null, free: true })
  })
})

describe('routine scope', () => {
  it("makes a read-only routine's threads read-only", async () => {
    const s = service.save(
      { ...input({ kind: 'daily', time: '09:00' }), readOnly: true },
      undefined,
      at('2026-12-01T00:00:00Z'),
    )
    await service.tick(at('2026-12-01T02:00:00Z'))
    const taskId = service.runs(s.id)[0]!.taskId!
    expect(isReadOnlyThread(db, taskId)).toBe(true)
  })

  it("keeps a routine limited to an identity out of other identities' projects", async () => {
    mkdirSync(join(dir, 'api'))
    const { project } = await ws.addProjectFromFolder(join(dir, 'api'))
    service.identityOf = () => 'work'
    const base = { ...input({ kind: 'daily', time: '09:00' }), projectId: project.id }
    expect(() => service.save({ ...base, identityId: 'personal' })).toThrow(/another identity/)
    expect(service.save({ ...base, identityId: 'work' }).identityId).toBe('work')
  })
})

describe('choosing the thread for each run', () => {
  const hourlyRoutine = (thread?: 'new') =>
    service.save(
      { ...input({ kind: 'interval', minutes: 60, anchor: '2026-10-10T00:00:00Z' }), ...(thread ? { thread } : {}) },
      undefined,
      at('2026-10-09T00:00:00Z'),
    )
  const warm = (agents: AgentService, now: number) =>
    Object.assign(agents, {
      context: () => ({ used: 1, max: 100, percent: 10, at: now, lastRequestAt: now, cacheTtlMs: 3_600_000 }),
    })

  it("continues the last run's thread while its prompt cache is warm, and starts fresh once it is cold", async () => {
    const s = hourlyRoutine()
    state = 'idle'
    await service.tick(at('2026-10-10T01:00:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    await service.tick(at('2026-10-10T01:01:00Z'))
    warm((service as unknown as { agents: AgentService }).agents, at('2026-10-10T01:30:00Z'))
    await service.tick(at('2026-10-10T02:00:00Z'))
    expect(start).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(service.runs(s.id).find((run) => run.dueAt === at('2026-10-10T02:00:00Z'))?.sessionId).toBe('thread-session')
    await service.tick(at('2026-10-10T02:01:00Z'))
    await service.tick(at('2026-10-10T04:00:00Z'))
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('always starts a new thread when the routine says so', async () => {
    hourlyRoutine('new')
    state = 'idle'
    await service.tick(at('2026-10-10T01:00:00Z'))
    await service.tick(at('2026-10-10T01:01:00Z'))
    warm((service as unknown as { agents: AgentService }).agents, at('2026-10-10T01:59:00Z'))
    await service.tick(at('2026-10-10T02:00:00Z'))
    expect(start).toHaveBeenCalledTimes(2)
  })
})

it('keeps the routines routine_list is asked for by words, project and whether they are on', () => {
  const routine = {
    ...input({ kind: 'daily', time: '09:00' }),
    id: 'r',
    state: 'active',
    nextRunAt: null,
    createdAt: 1,
  } as const
  const reminder = {
    ...routine,
    name: 'Standup',
    prompt: '',
    message: 'Join the CALL',
    state: 'paused',
    projectId: 'p',
  } as const
  const kept = (filter: Parameters<typeof routineMatches>[1]) =>
    [routine, reminder].filter((entry) => routineMatches(entry as never, filter)).map((entry) => entry.name)
  expect(kept({})).toEqual(['Check', 'Standup'])
  expect(kept({ query: 'review' })).toEqual(['Check'])
  expect(kept({ query: 'call' })).toEqual(['Standup'])
  expect(kept({ projectIds: new Set(['p']) })).toEqual(['Standup'])
  expect(kept({ projectIds: new Set() })).toEqual([])
  expect(kept({ enabled: true })).toEqual(['Check'])
  expect(kept({ enabled: false })).toEqual(['Standup'])
})

describe('results for the chat app that asked', () => {
  const noon = at('2026-12-05T12:00:00Z')
  let chat: string
  let answer: ReturnType<typeof vi.fn>
  beforeEach(async () => {
    chat = (await ws.createTask({ projectId: NO_PROJECT, title: 'WhatsApp · Garden', mode: 'current' })).id
    const place = { channelId: 'wa', conversationId: '1203@g.us', thread: '' }
    markConversationThread(db, chat, { id: 'wa', name: 'WhatsApp' }, place, false)
    service.chatAppOf = () => 'whatsapp'
    answer = vi.fn(async () => {})
    service.answer = answer as unknown as RoutineService['answer']
  })
  const once = { kind: 'once' as const, at: '2026-12-05T12:00:00Z' }
  const save = (more: Partial<RoutineInput> = {}) =>
    service.save({ ...input(once), name: 'Walks', answerTaskId: chat, ...more }, undefined, noon - 60_000)

  it('posts the final answer once, after the run ends', async () => {
    const s = save()
    await service.tick(noon)
    expect(start).toHaveBeenCalledTimes(1)
    expect(service.answersTo('session')).toBe(chat)
    expect(answer).not.toHaveBeenCalled()
    state = 'idle'
    await service.tick(noon + 1000)
    await service.tick(noon + 2000)
    expect(answer.mock.calls).toEqual([[chat, { sessionId: 'session', after: 0 }]])
    expect(service.answersTo('session')).toBeNull()
    expect(service.runs(s.id)).toMatchObject([{ status: 'completed' }])
  })
  it('says once that a run failed, and nothing for one that was stopped', async () => {
    save()
    await service.tick(noon)
    state = 'failed'
    await service.tick(noon + 1000)
    expect(answer.mock.calls).toEqual([[chat, { failed: 'Walks', error: 'The agent failed.' }]])
    answer.mockClear()
    state = 'running'
    save()
    await service.tick(noon + 2000)
    state = 'stopped'
    await service.tick(noon + 3000)
    expect(answer).not.toHaveBeenCalled()
  })
  it('still posts the answer of a failed run once its thread goes on and ends well', async () => {
    const s = save()
    await service.tick(noon)
    state = 'failed'
    await service.tick(noon + 1000)
    await service.tick(noon + 2000)
    expect(answer).toHaveBeenCalledTimes(1)
    vi.spyOn(service as unknown as { lastSeq(id: string): number }, 'lastSeq').mockReturnValue(7)
    state = 'idle'
    await service.tick(noon + 3000)
    await service.tick(noon + 4000)
    expect(answer.mock.calls.slice(1)).toEqual([[chat, { sessionId: 'session', after: 0 }]])
    expect(service.runs(s.id)).toMatchObject([{ status: 'failed' }])
  })
  it('says that a run which never started failed', async () => {
    start.mockImplementation(() => {
      throw new Error('No login')
    })
    save()
    for (const minutes of [0, 2, 10, 30]) await service.tick(noon + minutes * 60_000)
    expect(answer.mock.calls).toEqual([[chat, { failed: 'Walks', error: 'Error: No login' }]])
  })
  it('tries again while the app is away, and tells the person when it cannot be sent', async () => {
    const lost = vi.fn()
    service.answerLost = lost
    answer.mockRejectedValueOnce(new ChannelNotReady('away'))
    save()
    await service.tick(noon)
    state = 'idle'
    await service.tick(noon + 1000)
    await service.tick(noon + 2000)
    expect(answer).toHaveBeenCalledTimes(1)
    answer.mockRejectedValueOnce(new Error('unlinked'))
    await service.tick(noon + 120_000)
    expect(answer).toHaveBeenCalledTimes(2)
    expect(lost).toHaveBeenCalledWith(expect.objectContaining({ name: 'Walks', error: 'unlinked' }))
    await service.tick(noon + 600_000)
    expect(answer).toHaveBeenCalledTimes(2)
  })
  it('answers for a wait, which deletes itself as it starts', async () => {
    const s = save({ rule: { kind: 'connector', event: 'issue-assigned' }, once: true, by: '2026-12-06T12:00:00Z' })
    // Nothing happened by its deadline, which starts its one run.
    const deadline = at('2026-12-06T12:00:00Z')
    await service.tick(deadline)
    expect(service.find(s.id)).toBeNull()
    state = 'idle'
    await service.tick(deadline + 1000)
    expect(answer).toHaveBeenCalledWith(chat, { sessionId: 'session', after: 0 })
  })
  it('posts a message there as a run, without a reminder', async () => {
    const remind = vi.fn()
    service.remind = remind
    const s = save({ prompt: '', message: 'Water the plants' })
    await service.tick(noon)
    expect(answer.mock.calls).toEqual([[chat, { text: 'Water the plants' }]])
    expect(remind).not.toHaveBeenCalled()
    expect(service.runs(s.id)).toMatchObject([{ status: 'completed' }])
  })
  it('says in words where results arrive, from what was saved', () => {
    const arrives = (more: Partial<RoutineInput>, here?: string) => service.said(save(more), noon, here).arrives
    expect(arrives({ answerTaskId: null, targetTaskId: chat }, chat)).toBe('on WhatsApp, in this conversation')
    expect(arrives({})).toMatch(/own thread, and its final answer is sent to WhatsApp, .*Garden/)
    expect(arrives({ answerTaskId: null })).toBe('only in Ramu, in a thread of its own')
    expect(arrives({ answerTaskId: null, prompt: '', message: 'Hi' })).toMatch(/^only in Ramu: a notification/)
  })
  it('answers only in a linked chat app conversation', async () => {
    const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Notes', mode: 'current' })
    expect(save({ answerTaskId: other.id }).answerTaskId).toBeUndefined()
    expect(save({ targetTaskId: chat }).answerTaskId).toBeUndefined()
  })
  it('does not pause a routine whose results are read in the chat app', async () => {
    const weekly = { kind: 'weekly' as const, time: '19:00', weekdays: [6] }
    const s = save({ rule: weekly, answerTaskId: null, targetTaskId: chat })
    state = 'idle'
    for (let week = 0; week < 4; week++) await service.tick(noon + week * 7 * 86_400_000 + 1000)
    expect(service.get(s.id).state).toBe('active')
  })
  it('offers once to send the results of an older routine, and moves it only when accepted', () => {
    const older = () => save({ answerTaskId: null, sourceTaskId: chat })
    const s = older()
    expect(s.chatOffer).toBe('whatsapp')
    expect(s.targetTaskId ?? null).toBeNull()
    const moved = service.answerChatOffer(s.id, true)
    expect(moved).toMatchObject({ targetTaskId: chat, destination: { app: 'whatsapp', title: 'WhatsApp · Garden' } })
    expect(moved.chatOffer).toBeUndefined()
    const dismissed = service.answerChatOffer(older().id, false)
    expect([dismissed.chatOffer, dismissed.targetTaskId ?? null]).toEqual([undefined, null])
    expect(service.save(dismissed, dismissed.id, noon - 60_000).chatOffer).toBeUndefined()
    expect(
      service.answerChatOffer(save({ answerTaskId: null, sourceTaskId: chat, readOnly: true }).id, true),
    ).toMatchObject({ answerTaskId: chat })
    expect(save({ answerTaskId: null }).chatOffer).toBeUndefined()
  })
})
