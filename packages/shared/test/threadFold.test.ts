import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types/workspace'
import { chatThreadList, chatThreadsUnder } from '../src/chat/threadFold'

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  projectId: 'project',
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  createdAt: 1,
  lastActiveAt: 1000,
  pinnedAt: null,
  executionState: 'idle',
  ...extra,
})

const rest = { filtering: false, selected: null, moreLive: false, doneOpen: false, moreDone: false }
const ids = (tasks: Task[]) => tasks.map((entry) => entry.id)
const done = (id: string, at: number) => task(id, { doneAt: at, lastActiveAt: at })

describe('chatThreadList', () => {
  it('lists live work and keeps done threads behind one row', () => {
    const list = chatThreadList(
      [done('old', 10), task('working', { status: 'running' }), task('question', { status: 'needs-input' })],
      rest,
    )
    expect(ids(list.live)).toEqual(['question', 'working'])
    expect(list.doneCount).toBe(1)
    expect(list.doneOpen).toBe(false)
    expect(list.done).toEqual([])
  })

  it('shows a chat with only done threads as just its done row', () => {
    const list = chatThreadList([done('a', 10), done('b', 20)], rest)
    expect(list.live).toEqual([])
    expect(list.doneCount).toBe(2)
    expect(list.done).toEqual([])
  })

  it('opens done threads newest first, five at a time', () => {
    const threads = Array.from({ length: 7 }, (_, index) => done(`d${index}`, index + 1))
    const open = chatThreadList(threads, { ...rest, doneOpen: true })
    expect(ids(open.done)).toEqual(['d6', 'd5', 'd4', 'd3', 'd2'])
    expect(open.doneHidden).toBe(2)
    const all = chatThreadList(threads, { ...rest, doneOpen: true, moreDone: true })
    expect(all.done).toHaveLength(7)
    expect(all.doneHidden).toBe(0)
    expect(all.doneFolds).toBe(true)
  })

  it('caps live threads at five behind Show more', () => {
    const threads = Array.from({ length: 7 }, (_, index) => task(`r${index}`, { status: 'running' }))
    expect(chatThreadList(threads, rest).liveHidden).toBe(2)
    expect(chatThreadList(threads, rest).live).toHaveLength(5)
    const more = chatThreadList(threads, { ...rest, moreLive: true })
    expect(more.live).toHaveLength(7)
    expect(more.liveFolds).toBe(true)
  })

  it('lists every match while filtering, done ones included', () => {
    const list = chatThreadList([done('a', 10), task('b', { status: 'running' })], { ...rest, filtering: true })
    expect(list.doneOpen).toBe(true)
    expect(ids(list.done)).toEqual(['a'])
    expect(list.liveFolds).toBe(false)
  })

  it('keeps the thread on screen in the list when it is done or far down', () => {
    const threads = Array.from({ length: 7 }, (_, index) => done(`d${index}`, index + 1))
    const list = chatThreadList(threads, { ...rest, selected: 'd0' })
    expect(list.doneOpen).toBe(true)
    expect(ids(list.done)).toContain('d0')
  })

  it('leaves archived threads out', () => {
    const list = chatThreadList([task('gone', { status: 'archived' }), done('a', 1)], rest)
    expect(list.doneCount).toBe(1)
  })
})

describe('pinned threads', () => {
  const many = Array.from({ length: 6 }, (_, index) =>
    task(`run${index}`, { status: 'running', lastActiveAt: 9000 - index }),
  )

  it('lead the list, newest pin first, and never wait behind Show more', () => {
    const list = chatThreadList(
      [...many, task('old', { pinnedAt: 1, lastActiveAt: 1 }), task('new', { pinnedAt: 2, lastActiveAt: 2 })],
      rest,
    )
    expect(ids(list.live).slice(0, 3)).toEqual(['new', 'old', 'run0'])
    expect(list.live).toHaveLength(5)
  })

  it('lead the threads under a chat and are not folded with the quiet ones', () => {
    const list = chatThreadsUnder([...many, task('kept', { pinnedAt: 1, lastActiveAt: 1 })], {
      folded: false,
      filtering: false,
      selected: null,
      doneOpen: false,
      allOpen: false,
    })
    expect(list.live.map((row) => row.task.id)).toEqual(['kept'])
  })
})

describe('chatThreadsUnder', () => {
  const under = { folded: false, filtering: false, selected: null, doneOpen: false, allOpen: false }
  const threads = [
    task('ready', {
      executionState: 'idle',
      lastActiveAt: 5000,
      lifecycle: { state: 'running', outcome: 'finished' },
    }),
    task('working', { status: 'running', lastActiveAt: 4000 }),
    task('waiting', { waitsOn: { threadId: 'other', title: 'Other' }, executionState: undefined, lastActiveAt: 3000 }),
    task('question', { status: 'needs-input', lastActiveAt: 2000 }),
    task('helper', {
      status: 'running',
      lastActiveAt: 1500,
      startedFrom: { groupId: 'g', taskId: 'question', title: null },
    }),
    ...Array.from({ length: 4 }, (_, index) => task(`more${index}`, { status: 'running', lastActiveAt: 100 + index })),
    done('landed', 6000),
  ]
  const rows = (list: { task: Task; depth: number }[]) => list.map((row) => `${row.task.id}@${row.depth}`)

  it('shows what needs the person and holds every other unfinished thread behind one row', () => {
    const list = chatThreadsUnder(threads, under)
    expect(list.open).toBe(true)
    expect(rows(list.live)).toEqual(['question@1'])
    expect(list.more).toEqual({
      open: false,
      parts: [
        { text: '{0} working', values: { 0: 6 } },
        { text: '{0} waiting', values: { 0: 1 } },
        { text: '{0} finished', values: { 0: 1 } },
      ],
    })
    expect(list.doneCount).toBe(1)
    expect(list.done).toEqual([])
    expect(list.count).toBe(9)
    expect(list.attention).toBe(true)
    expect(list.needing).toEqual(['question'])
    expect(list.counts.needsYou).toBe(1)
  })

  it('opened, lists every unfinished thread: needs you, working, waiting, then finished', () => {
    const list = chatThreadsUnder(threads, { ...under, allOpen: true })
    expect(list.live).toHaveLength(9)
    expect(rows(list.live).slice(0, 3)).toEqual(['question@1', 'helper@2', 'working@1'])
    expect(list.live.slice(-2).map((row) => row.task.id)).toEqual(['waiting', 'ready'])
    expect(list.more?.open).toBe(true)
  })

  it('keeps the thread on screen listed while the rest are held back', () => {
    const list = chatThreadsUnder(threads, { ...under, selected: 'waiting' })
    expect(rows(list.live)).toContain('waiting@1')
    expect(list.more?.parts.map((part) => part.text)).toEqual(['{0} working', '{0} finished'])
  })

  it('folds a chat whose threads all wait into the one row, and counts stopped ones apart', () => {
    const list = chatThreadsUnder(
      [
        ...Array.from({ length: 4 }, (_, index) => task(`w${index}`, { waitsOn: { threadId: 'o', title: 'O' } })),
        task('halted', { executionState: 'stopped' }),
      ],
      under,
    )
    expect(list.live).toEqual([])
    expect(list.more?.parts).toEqual([
      { text: '{0} waiting', values: { 0: 4 } },
      { text: '{0} stopped', values: { 0: 1 } },
    ])
  })

  it('shows a single quiet thread instead of a row that would hold only it', () => {
    const waits = (id: string) => task(id, { waitsOn: { threadId: 'o', title: 'O' } })
    const asks = task('q', { status: 'needs-input' })
    const one = chatThreadsUnder([asks, waits('a')], under)
    expect(one.live).toHaveLength(2)
    expect(one.more).toBeNull()
    const two = chatThreadsUnder([asks, waits('a'), waits('b')], under)
    expect(rows(two.live)).toEqual(['q@1'])
    expect(two.more?.parts).toEqual([{ text: '{0} waiting', values: { 0: 2 } }])
  })

  it('names projects only when the threads span more than one', () => {
    expect(chatThreadsUnder([task('a'), task('b')], under).namesProject).toBe(false)
    expect(chatThreadsUnder([task('a'), task('b', { projectId: 'other' })], under).namesProject).toBe(true)
  })

  it('folded, shows none and keeps the count and the needs-you mark for the chat row', () => {
    const list = chatThreadsUnder(threads, { ...under, folded: true })
    expect(list.open).toBe(false)
    expect(list.live).toEqual([])
    expect(list.count).toBe(9)
    expect(list.attention).toBe(true)
  })

  it('a filter shows the matches of a folded chat, done ones included', () => {
    const list = chatThreadsUnder([done('a', 10), task('b', { status: 'running' })], {
      ...under,
      folded: true,
      filtering: true,
    })
    expect(list.open).toBe(true)
    expect(rows(list.done)).toEqual(['a@1'])
  })

  it('opens every done thread behind its row', () => {
    const list = chatThreadsUnder(
      Array.from({ length: 8 }, (_, index) => done(`d${index}`, index + 1)),
      { ...under, doneOpen: true },
    )
    expect(list.done).toHaveLength(8)
    expect(list.count).toBe(8)
    expect(list.attention).toBe(false)
  })
})
