import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types'
import {
  chatLabel,
  groupByState,
  isMainChat,
  isRamuChat,
  nestUnderParents,
  oneAgentForAll,
  parentThreadId,
  threadStarter,
  threadsOfTopic,
  type ThreadStateGroup,
} from '../src/workThreads'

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

describe('nestUnderParents', () => {
  type Row = { id: string; parent?: string }
  const nest = (rows: Row[], folded: string[] = []) =>
    nestUnderParents(
      rows,
      (row) => row.id,
      (row) => row.parent,
      (id) => folded.includes(id),
    ).map((entry) => `${'-'.repeat(entry.depth)}${entry.thread.id}:${entry.descendants}`)

  it('places a thread under the listed thread that started it, keeping the given order otherwise', () => {
    const rows = [{ id: 'a' }, { id: 'review', parent: 'b' }, { id: 'b' }, { id: 'helper', parent: 'review' }]
    expect(nest(rows)).toEqual(['a:0', 'b:2', '-review:1', '--helper:0'])
  })

  it('keeps a thread whose starter is not listed in its own place', () => {
    expect(nest([{ id: 'x', parent: 'gone' }, { id: 'y' }])).toEqual(['x:0', 'y:0'])
  })

  it('leaves out a folded thread’s descendants but still counts them', () => {
    const rows = [{ id: 'b' }, { id: 'c', parent: 'b' }, { id: 'd', parent: 'c' }]
    expect(nest(rows, ['b'])).toEqual(['b:2'])
    expect(nest(rows, ['c'])).toEqual(['b:2', '-c:1'])
  })

  it('lists threads that only start each other once each', () => {
    expect(
      nest([
        { id: 'p', parent: 'q' },
        { id: 'q', parent: 'p' },
      ]),
    ).toHaveLength(2)
  })
})

describe('parentThreadId', () => {
  it('names a starter on the same host only', () => {
    const origin = { groupId: 'g', taskId: 'parent' }
    expect(parentThreadId({ startedFrom: origin } as Task)).toBe('parent')
    expect(parentThreadId({ startedFrom: { ...origin, host: 'mini' } } as Task)).toBeUndefined()
    expect(parentThreadId({} as Task)).toBeUndefined()
  })
})

describe('oneAgentForAll', () => {
  it('is true only while a single agent worked every thread', () => {
    expect(oneAgentForAll([{ providers: ['claude-code'] }, { providers: ['claude-code'] }, {}] as Task[])).toBe(true)
    expect(oneAgentForAll([{ providers: ['claude-code'] }, { providers: ['codex'] }] as Task[])).toBe(false)
    expect(oneAgentForAll([{ providers: ['claude-code', 'codex'] }] as Task[])).toBe(false)
  })
})

describe('threadsOfTopic', () => {
  const tasks = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('lists every thread for Everything', () => {
    expect(threadsOfTopic(tasks, null).map((task) => task.id)).toEqual(['a', 'b', 'c'])
  })
  it('lists only the threads a topic started or holds, in list order', () => {
    expect(threadsOfTopic(tasks, { threadIds: ['c', 'a', 'gone'] }).map((task) => task.id)).toEqual(['a', 'c'])
  })
  it('lists nothing for a topic with no threads', () => {
    expect(threadsOfTopic(tasks, { threadIds: [] })).toEqual([])
  })
})

describe('chatLabel', () => {
  const main = { kind: 'ramu-chat', title: 'Ramu' } as Task
  const topic = { kind: 'ramu-chat', title: 'Launch', topic: { id: 'tp', title: 'Launch' } } as Task
  const thread = { title: 'Fix login' } as Task
  it('calls the main chat by its name, whatever an older host titled it, and a topic by its topic', () => {
    expect(chatLabel(main, { mainChat: 'Main chat' })).toBe('Main chat')
    expect(chatLabel(topic, { mainChat: 'Main chat' })).toBe('Launch')
    expect(isMainChat(main)).toBe(true)
    expect(isMainChat(topic)).toBe(false)
  })
  it('names the host after a Ramu chat when one is given, and leaves other threads as titled', () => {
    expect(chatLabel(main, { mainChat: 'Main chat', host: 'Ahmads-mini-m4' })).toBe('Main chat · Ahmads-mini-m4')
    expect(chatLabel(topic, { mainChat: 'Main chat', host: 'Studio' })).toBe('Launch · Studio')
    expect(chatLabel(thread, { mainChat: 'Main chat', host: 'Studio' })).toBe('Fix login')
  })
})
