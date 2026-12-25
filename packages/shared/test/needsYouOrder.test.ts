import { describe, expect, it } from 'vitest'
import type { BriefRow, NeedsYouChat } from '../src/needsYou'
import { briefRows, isHostRow } from '../src/needsYou'
import {
  NEEDS_YOU_ORDER,
  needsYouCount,
  nextWaiting,
  nextWaitingCompactPhrase,
  nextWaitingPhrase,
  placeOfRow,
  rowsByPlace,
  waitingThreads,
} from '../src/needsYouOrder'

const chat = (taskId: string, fields: Partial<NeedsYouChat> = {}): NeedsYouChat => ({
  id: taskId,
  taskId,
  computerId: 'mac',
  status: 'needs-input',
  lastActiveAt: 1,
  sessionId: 's',
  ...fields,
})
const asks = (kind: 'question' | 'approval', taskId: string, at = 1) =>
  chat(taskId, {
    lastActiveAt: at,
    inputSummary: { count: 1, approvals: kind === 'approval' ? 1 : 0, connectors: 0, requests: [] },
  })

describe('Needs you order', () => {
  it('lists questions before approvals, then failures and pull requests', () => {
    const rows = briefRows({
      waiting: [asks('approval', 'allow', 3), asks('question', 'ask', 1)],
      failed: [chat('broke', { status: 'failed', lastActiveAt: 9 })],
      pullRequests: [],
      lowMemory: [],
    })
    expect(rows.map((row) => (isHostRow(row) ? '' : row.chat.taskId))).toEqual(['ask', 'allow', 'broke'])
    expect(rows.map(placeOfRow)).toEqual(['questions', 'approvals', 'failed'])
  })

  it('groups rows in the drawn order', () => {
    const rows: BriefRow[] = [
      { kind: 'failure', chat: chat('f', { status: 'failed' }) },
      { kind: 'low-memory', memory: { computerId: 'mac', low: {} as never } },
      { kind: 'blocker', chat: chat('stuck'), blocker: { kind: 'turn-limit' } },
      { kind: 'blocker', chat: chat('spent'), blocker: { kind: 'turn-limit' } },
    ]
    const groups = rowsByPlace(rows)
    expect(Object.keys(groups)).toEqual([...NEEDS_YOU_ORDER])
    expect(groups.failed).toHaveLength(1)
    expect(groups.other).toHaveLength(1)
    // A stopped goal is named as one, not filed under Other.
    expect(groups.goals).toHaveLength(2)
  })

  it('counts every urgent item once, whatever its kind', () => {
    expect(
      needsYouCount({ questions: 1, approvals: 2, held: 1, learning: 1, stranded: 1, failed: 1, reminders: 2 }),
    ).toBe(9)
    expect(needsYouCount({})).toBe(0)
  })
})

describe('Next waiting', () => {
  const at = (host: string, taskId: string) => ({ host, taskId })
  // Needs you draws Decide (questions, held), then Failed, then Ready for review, whatever order the items arrive in.
  const order = waitingThreads([
    { ...at('mac', 'review'), place: 'reviews' },
    { ...at('mac', 'broke'), place: 'failed' },
    { ...at('mac', 'ask'), place: 'questions' },
    { ...at('studio', 'held'), place: 'held' },
    // A thread listed twice counts once, under its most urgent item.
    { ...at('mac', 'ask'), place: 'reviews' },
  ])

  it("lists each waiting thread once, in Waiting's order across hosts", () => {
    expect(order).toEqual([at('mac', 'ask'), at('studio', 'held'), at('mac', 'broke'), at('mac', 'review')])
  })

  it('counts the other waiting threads and picks the one after the thread on screen', () => {
    expect(nextWaiting(order, at('studio', 'held'))).toEqual({
      waits: true,
      others: 3,
      chats: 0,
      next: at('mac', 'broke'),
    })
    // A thread that never waited starts at the most urgent.
    expect(nextWaiting(order, at('mac', 'idle'))).toEqual({ waits: false, others: 4, chats: 0, next: at('mac', 'ask') })
    expect(nextWaiting(order, null).next).toEqual(at('mac', 'ask'))
  })

  it('moves on to the thread that took the place of the one just answered', () => {
    const answered = order.filter((thread) => thread.taskId !== 'held')
    expect(nextWaiting(answered, at('studio', 'held'), 1)).toEqual({
      waits: false,
      others: 3,
      chats: 0,
      next: at('mac', 'broke'),
    })
  })

  it('names what waits as chats, threads or both, and keeps which of them is next', () => {
    const mixed = waitingThreads([
      { ...at('mac', 'trip'), chat: true, place: 'questions' },
      { ...at('mac', 'fix'), place: 'failed' },
    ])
    const step = nextWaiting(mixed, at('mac', 'idle'))
    expect(step).toMatchObject({ others: 2, chats: 1, next: { taskId: 'trip', chat: true } })
    expect(nextWaitingPhrase(step.others, step.chats).text).toBe('Next: {0} projects and threads need you')
    expect(nextWaitingPhrase(1, 1).text).toBe('Next: 1 project needs you')
    expect(nextWaitingPhrase(2, 2)).toEqual({ text: 'Next: {0} projects need you', values: { 0: 2 } })
    expect(nextWaitingPhrase(1, 0).text).toBe('Next: 1 thread needs you')
    expect(nextWaitingPhrase(2, 0).text).toBe('Next: {0} threads need you')
  })

  it('has nowhere to go when nothing else waits', () => {
    expect(nextWaiting([at('mac', 'ask')], at('mac', 'ask'))).toEqual({ waits: true, others: 0, chats: 0, next: null })
    expect(nextWaiting([], at('mac', 'ask'))).toEqual({ waits: false, others: 0, chats: 0, next: null })
  })

  it('orders oldest waiting first within each urgency group, preserves titles, skips the current thread and wraps around', () => {
    const timed = waitingThreads([
      { ...at('mac', 'newer'), place: 'questions', title: 'Newer question', waitingSince: 300 },
      { ...at('mac', 'oldest'), place: 'questions', title: 'Oldest question', waitingSince: 100 },
      { ...at('studio', 'middle'), place: 'questions', title: 'Middle question', waitingSince: 200 },
      { ...at('mac', 'failed'), place: 'failed', title: 'Old failure', waitingSince: 50 },
    ])
    expect(timed.map((entry) => entry.taskId)).toEqual(['oldest', 'middle', 'newer', 'failed'])
    expect(timed[0]?.title).toBe('Oldest question')

    // From an idle thread, picks the oldest waiting thread.
    expect(nextWaiting(timed, at('mac', 'idle'))).toMatchObject({
      waits: false,
      others: 4,
      next: { host: 'mac', taskId: 'oldest', title: 'Oldest question' },
    })
    // From the oldest waiting thread, skips it and moves to the next oldest.
    expect(nextWaiting(timed, at('mac', 'oldest'))).toMatchObject({
      waits: true,
      others: 3,
      next: { host: 'studio', taskId: 'middle', title: 'Middle question' },
    })
    // From the last waiting thread, wraps back to the oldest waiting thread.
    expect(nextWaiting(timed, at('mac', 'failed'))).toMatchObject({
      waits: true,
      others: 3,
      next: { host: 'mac', taskId: 'oldest', title: 'Oldest question' },
    })
    // Compact pill copy.
    expect(nextWaitingCompactPhrase(1)).toEqual({ text: '1 needs you · Next' })
    expect(nextWaitingCompactPhrase(3)).toEqual({ text: '{0} need you · Next', values: { 0: 3 } })
  })
})
