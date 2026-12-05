import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types'
import { groupByStarter, isRamuChat, threadStarter, type HostThread } from '../src/workThreads'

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

describe('Work groups threads by starter', () => {
  const listed = (tasks: Task[]): HostThread[] => tasks.map((entry) => ({ host: 'h', task: entry }))
  const group = (tasks: Task[]) =>
    groupByStarter(listed(tasks), {
      lookup: (_host, id) => lookup(id),
      routineName: () => 'Nightly',
      order: (a, b) => b.lastActiveAt - a.lastActiveAt,
    }).map((entry) => ({ key: entry.key, rows: entry.rows.map((row) => `${row.thread.task.id}@${row.depth}`) }))

  it('lists You, Ramu, then each routine, nesting threads under the thread that started them', () => {
    expect(group([mine, review, fromChat, orphan, nightly, nightlyHelper, otherHost])).toEqual([
      { key: 'you', rows: ['mine@0', 'review@1'] },
      { key: 'ramu', rows: ['fromChat@0', 'orphan@0', 'elsewhere@0'] },
      { key: 'routine:h:s1', rows: ['nightly@0', 'helper@1'] },
    ])
  })

  it('keeps a thread with its starter when the thread that started it is not listed', () => {
    expect(group([review, nightlyHelper])).toEqual([
      { key: 'you', rows: ['review@0'] },
      { key: 'routine:h:s1', rows: ['helper@0'] },
    ])
  })
})

describe('a channel’s Can ask threads', () => {
  const asked = task('asked', { channel: { id: 'c1', name: 'Telegram @ramu_bot' } })
  const lookupAll = (id: string) => [...all, asked].find((entry) => entry.id === id)

  it('belong to the channel, grouped after the routines', () => {
    expect(threadStarter(asked, lookupAll)).toEqual({ kind: 'channel', channelId: 'c1', name: 'Telegram @ramu_bot' })
    const groups = groupByStarter(
      [mine, nightly, asked].map((entry) => ({ host: 'h', task: entry })),
      { lookup: (_host, id) => lookupAll(id), routineName: () => 'Nightly', order: () => 0 },
    )
    expect(groups.map((entry) => [entry.key, entry.host])).toEqual([
      ['you', null],
      ['routine:h:s1', 'h'],
      ['channel:h:c1', 'h'],
    ])
  })
})
