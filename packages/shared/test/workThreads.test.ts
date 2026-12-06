import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types'
import { groupByState, isRamuChat, threadStarter, type ThreadStateGroup } from '../src/workThreads'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, projectId: 'p', title: id, status: 'idle', lastActiveAt: 0, createdAt: 0, ...extra }) as Task
const from = (taskId: string | null, host?: string) => ({
  groupId: 'g',
  taskId,
  title: null,
  ...(host ? { host } : {}),
})

const chat = task('chat', { kind: 'ramu-chat' })
const mine = task('mine', { lastActiveAt: 5 })
const review = task('review', { startedFrom: from('mine'), lastActiveAt: 9 })
const fromChat = task('fromChat', { startedFrom: from('chat'), lastActiveAt: 7 })
const orphan = task('orphan', { startedFrom: from(null), lastActiveAt: 3 })
const nightly = task('nightly', { routineId: 's1', lastActiveAt: 4 })
const nightlyHelper = task('helper', { startedFrom: from('nightly'), lastActiveAt: 6 })
const otherHost = task('elsewhere', { startedFrom: from('far', 'other'), lastActiveAt: 1 })
const all = [chat, mine, review, fromChat, orphan, nightly, nightlyHelper, otherHost]
const lookup = (id: string) => all.find((entry) => entry.id === id)

describe('who started a thread', () => {
  it('names the person, Ramu or the routine', () => {
    expect(threadStarter(mine, lookup)).toEqual({ kind: 'you' })
    expect(threadStarter(fromChat, lookup)).toEqual({ kind: 'ramu' })
    expect(threadStarter(orphan, lookup)).toEqual({ kind: 'ramu' })
    expect(threadStarter(nightly, lookup)).toEqual({ kind: 'routine', routineId: 's1' })
  })

  it('gives a thread another thread started to whoever started that one', () => {
    expect(threadStarter(review, lookup)).toEqual({ kind: 'you' })
    expect(threadStarter(nightlyHelper, lookup)).toEqual({ kind: 'routine', routineId: 's1' })
  })

  it('stops on a loop of starters instead of running forever', () => {
    const a = task('a', { startedFrom: from('b') })
    const b = task('b', { startedFrom: from('a') })
    expect(threadStarter(a, (id) => (id === 'a' ? a : id === 'b' ? b : undefined))).toEqual({ kind: 'ramu' })
  })

  it('knows the chat itself', () => {
    expect(isRamuChat(chat)).toBe(true)
    expect(isRamuChat(mine)).toBe(false)
  })
})

describe('Work lists open threads by state', () => {
  const thread = (id: string, status: string) => ({ id, status })
  const threads = [
    thread('idle1', 'idle'),
    thread('asks', 'needs-input'),
    thread('review', 'ready-for-review'),
    thread('runs', 'running'),
    thread('broke', 'failed'),
    thread('idle2', 'idle'),
    thread('idle3', 'idle'),
    thread('gone', 'archived'),
  ]
  const shape = (groups: ThreadStateGroup<{ id: string; status: string }>[]) =>
    groups.map((group) => [group.key, group.threads.map((entry) => entry.id), group.hidden])

  it('puts what needs the person first, then work in progress, review and idle, leaving empty states out', () => {
    expect(shape(groupByState(threads))).toEqual([
      ['needs-you', ['asks', 'broke'], 0],
      ['working', ['runs'], 0],
      ['review', ['review'], 0],
      ['idle', ['idle1', 'idle2', 'idle3'], 0],
    ])
    expect(groupByState([thread('a', 'idle')]).map((group) => group.label)).toEqual(['Idle'])
  })

  it('caps the quiet states until expanded, never the ones that need the person or are working', () => {
    const many = [...threads, thread('asks2', 'needs-input'), thread('runs2', 'running')]
    expect(shape(groupByState(many, { limit: 1 }))).toEqual([
      ['needs-you', ['asks', 'broke', 'asks2'], 0],
      ['working', ['runs', 'runs2'], 0],
      ['review', ['review'], 0],
      ['idle', ['idle1'], 2],
    ])
    const open = groupByState(many, { limit: 1, expanded: new Set(['idle']) }).at(-1)!
    expect([open.threads.length, open.total, open.hidden]).toEqual([3, 3, 0])
  })
})

describe('a channel’s Can ask threads', () => {
  const asked = task('asked', { channel: { id: 'c1', name: 'Telegram @ramu_bot' } })
  const lookupAll = (id: string) => [...all, asked].find((entry) => entry.id === id)

  it('belong to the channel', () => {
    expect(threadStarter(asked, lookupAll)).toEqual({ kind: 'channel', channelId: 'c1', name: 'Telegram @ramu_bot' })
  })
})
