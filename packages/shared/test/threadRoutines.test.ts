import { expect, it, vi } from 'vitest'
import {
  askToArchive,
  deleteRoutineLines,
  offerResume,
  reopensLine,
  type HostCall,
  type RoutineQuestion,
  type ThreadRoutine,
  type ThreadRoutines,
} from '../src/chat/threadRoutines'
import { english } from '../src/timingWords'

const routine = (name: string, extra: Partial<ThreadRoutine> = {}): ThreadRoutine => ({
  id: name,
  name,
  taskId: 'a',
  nextRunAt: null,
  ...extra,
})
/** A host that knows these routines, and what it was called with. */
function host(found: ThreadRoutines | Error) {
  const calls: unknown[][] = []
  const call = (async (...args: unknown[]) => {
    calls.push(args)
    if (args[0] !== 'routines.ofThreads') return
    if (found instanceof Error) throw found
    return found
  }) as unknown as HostCall
  return { call, calls, changes: () => calls.filter(([method]) => method !== 'routines.ofThreads') }
}
const answer = (agreed: boolean) => vi.fn(async (_question: RoutineQuestion) => agreed)

it('archives without asking when nothing that sends into the thread stops', async () => {
  for (const found of [
    { routines: [], reminders: 2 },
    { routines: [routine('Digest', { answers: true })], reminders: 0 },
    { routines: [routine('Old', { pausedByArchive: true })], reminders: 0 },
    new Error('Unknown method: routines.ofThreads'),
  ]) {
    const { call, changes } = host(found)
    const ask = answer(false)
    const archiving = await askToArchive([{ call, taskId: 'a' }], ask, english)
    await archiving!.archive({ call, taskId: 'a' })
    await archiving!.undo({ call, taskId: 'a' })
    expect(ask).not.toHaveBeenCalled()
    expect(changes()).toEqual([
      ['tasks.archive', 'a', true],
      ['tasks.archive', 'a', false],
    ])
  }
})

it('does not archive when the host cannot say what depends on the thread', async () => {
  const { call } = host(new Error('Connection lost'))
  await expect(askToArchive([{ call, taskId: 'a' }], answer(true), english)).rejects.toThrow('Connection lost')
})

it('asks one question for threads on several hosts and pauses only where something sends in', async () => {
  const one = host({
    routines: [
      routine('Brief', { messages: true }),
      routine('Tests'),
      routine('Triage'),
      routine('Notes'),
      routine('Merged', { wait: true }),
      routine('Digest', { answers: true, taskId: 'b' }),
    ],
    reminders: 1,
  })
  const two = host({ routines: [], reminders: 1 })
  const ask = answer(true)
  const threads = [
    { call: one.call, taskId: 'a' },
    { call: one.call, taskId: 'b' },
    { call: two.call, taskId: 'c' },
  ]
  const archiving = (await askToArchive(threads, ask, english))!
  expect(ask).toHaveBeenCalledOnce()
  expect(ask.mock.calls[0]![0]).toEqual({
    title: 'Archive and pause routines?',
    lines: [
      'Routines that pause: Brief, Tests, Triage and 1 more.',
      'Their messages to you stop too: Brief.',
      'Waits that end: Merged.',
      'Still running, with results sent to the chat app: Digest.',
      '2 reminders will still arrive.',
      'Unarchiving offers to resume the paused ones.',
    ],
    confirm: 'Archive and pause',
    cancel: 'Cancel',
  })
  expect(one.calls).toEqual([['routines.ofThreads', ['a', 'b']]])
  for (const thread of threads) await archiving.archive(thread)
  for (const thread of threads) await archiving.undo(thread)
  expect(one.changes()).toEqual([
    ['tasks.archivePausing', 'a'],
    ['tasks.archive', 'b', true],
    ['tasks.undoArchive', 'a'],
    ['tasks.archive', 'b', false],
  ])
  expect(two.changes()).toEqual([
    ['tasks.archive', 'c', true],
    ['tasks.archive', 'c', false],
  ])
})

it('changes nothing when the person cancels, and names waits alone as ending', async () => {
  const { call, changes } = host({ routines: [routine('Merged', { wait: true })], reminders: 0 })
  const ask = answer(false)
  expect(await askToArchive([{ call, taskId: 'a' }], ask, english)).toBeNull()
  expect(ask.mock.calls[0]![0]).toMatchObject({ title: 'Archive and end waits?', confirm: 'Archive and end' })
  expect(changes()).toEqual([])
})

it('offers to resume only what archiving paused', async () => {
  const { call, changes } = host({
    routines: [routine('Brief', { pausedByArchive: true }), routine('Tests')],
    reminders: 0,
  })
  const ask = answer(true)
  await offerResume([{ call, taskId: 'a' }], ask, english)
  expect(ask.mock.calls[0]![0].lines[0]).toBe('Archiving paused: Brief.')
  expect(changes()).toEqual([['routines.pause', 'Brief', false]])

  const kept = host({ routines: [routine('Brief', { pausedByArchive: true })], reminders: 0 })
  await offerResume([{ call: kept.call, taskId: 'a' }], answer(false), english)
  expect(kept.changes()).toEqual([])
  const none = answer(true)
  await offerResume([{ call: host({ routines: [routine('Tests')], reminders: 0 }).call, taskId: 'a' }], none, english)
  expect(none).not.toHaveBeenCalled()
})

it('says when the next routine reopens a done thread', async () => {
  const soon = Date.now() + 60 * 60_000
  const line = (routines: ThreadRoutine[]) =>
    reopensLine([{ call: host({ routines, reminders: 3 }).call, taskId: 'a' }], english, 'en')
  expect(await line([])).toBe('')
  expect(await line([routine('Digest', { answers: true, nextRunAt: soon })])).toBe('')
  expect(await line([routine('Late', { nextRunAt: soon + 1000 }), routine('Brief', { nextRunAt: soon })])).toMatch(
    /^Reopens \w+day .+ for “Brief”$/,
  )
  expect(await line([routine('Merged', { wait: true })])).toBe('Reopens when “Merged” runs')
})

it('lists what a delete stops, and says nothing when no routine depends on the thread', () => {
  expect(deleteRoutineLines({ routines: [], reminders: 2 }, english)).toEqual([])
  expect(
    deleteRoutineLines({ routines: [routine('Brief'), routine('Digest', { answers: true })], reminders: 0 }, english),
  ).toEqual([
    'Routines that pause: Brief.',
    'Still running, but their results no longer reach the chat app: Digest.',
    'Edit a paused routine to choose another place.',
  ])
})
