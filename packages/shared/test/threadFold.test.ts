import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types/workspace'
import { chatsShown, chatThreadList, chatThreadsUnder, foldText, pickedThreadList } from '../src/chat/threadFold'
import { startedGroup } from '../src/chat/startedThreads'
import { threadLifecycle } from '../src/chat/threadLifecycle'
import { threadStatus } from '../src/chat/threadStatus'
import { workGroup } from '../src/workGroups'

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

const rest = { filtering: false, selected: null }
const ids = (tasks: Task[]) => tasks.map((entry) => entry.id)
const done = (id: string, at: number) => task(id, { doneAt: at, lastActiveAt: at })

describe('chatThreadList', () => {
  it('lists live work, shows a single done thread directly, and folds multiple done threads behind one row', () => {
    const single = chatThreadList(
      [done('old', 10), task('working', { status: 'running' }), task('question', { status: 'needs-input' })],
      rest,
    )
    expect(ids(single.live)).toEqual(['question', 'working'])
    expect(single.doneCount).toBe(1)
    expect(single.fold).toBeNull()
    expect(ids(single.done)).toEqual(['old'])

    const multiple = chatThreadList(
      [
        done('older', 10),
        done('newer', 20),
        task('working', { status: 'running' }),
        task('question', { status: 'needs-input' }),
      ],
      rest,
    )
    expect(ids(multiple.live)).toEqual(['question', 'working'])
    expect(multiple.fold).toEqual({ more: null, done: { count: 2, open: false } })
    expect(multiple.done).toEqual([])
  })

  it('shows a chat with only done threads as just its line', () => {
    const list = chatThreadList([done('a', 10), done('b', 20)], rest)
    expect(list.live).toEqual([])
    expect(list.doneCount).toBe(2)
    expect(list.done).toEqual([])
  })

  it('opens done threads newest first, ten at a time', () => {
    const threads = Array.from({ length: 12 }, (_, index) => done(`d${index}`, index + 1))
    const open = chatThreadList(threads, { ...rest, doneOpen: true })
    expect(ids(open.done)).toEqual(['d11', 'd10', 'd9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2'])
    expect(open.doneHidden).toBe(2)
    const all = chatThreadList(threads, { ...rest, doneOpen: true, doneShown: 20 })
    expect(all.done).toHaveLength(12)
    expect(all.doneHidden).toBe(0)
    expect(all.fold?.done).toEqual({ count: 12, open: true })
    // One left over would cost its own line, so it shows with the step before it.
    expect(chatThreadList(threads.slice(1), { ...rest, doneOpen: true }).done).toHaveLength(11)
  })

  it('caps live threads at five and says how many more there are and that they work', () => {
    const threads = Array.from({ length: 7 }, (_, index) => task(`r${index}`, { status: 'running' }))
    const closed = chatThreadList(threads, rest)
    expect(closed.live).toHaveLength(5)
    expect(closed.fold).toEqual({ more: { count: 2, working: 2, open: false }, done: null })
    const more = chatThreadList(threads, { ...rest, moreLive: true })
    expect(more.live).toHaveLength(7)
    expect(more.fold?.more?.open).toBe(true)
    expect(chatThreadList(threads.slice(1), rest)).toMatchObject({ live: { length: 6 }, fold: null })
  })

  it('shows what needs the person however far down the person’s own order has it', () => {
    const threads = Array.from({ length: 9 }, (_, index) =>
      task(`t${index}`, { position: index, ...(index === 8 ? { status: 'needs-input' as const } : {}) }),
    )
    const list = chatThreadList(threads, { ...rest, sort: 'manual' })
    expect(ids(list.live)).toEqual(['t0', 't1', 't2', 't3', 't4', 't8'])
    expect(list.fold?.more).toEqual({ count: 3, working: 0, open: false })
  })

  it('keeps the line and every row in place when a row of an open part is selected', () => {
    const threads = [...Array.from({ length: 7 }, (_, index) => task(`o${index}`)), done('a', 1), done('b', 2)]
    const open = { ...rest, moreLive: true, doneOpen: true }
    const before = chatThreadList(threads, open)
    for (const selected of ['o6', 'a', 'b']) expect(chatThreadList(threads, { ...open, selected })).toEqual(before)
  })

  it('lists every match while filtering, done ones included', () => {
    const list = chatThreadList([done('a', 10), task('b', { status: 'running' })], { ...rest, filtering: true })
    expect(ids(list.done)).toEqual(['a'])
    expect(list.fold).toBeNull()
  })

  it('holds the thread on screen with its closed group and says it is in there', () => {
    const threads = Array.from({ length: 7 }, (_, index) => done(`d${index}`, index + 1))
    const list = chatThreadList(threads, { ...rest, doneOpen: false, selected: 'd0' })
    expect(list.done).toEqual([])
    expect(list.fold?.done).toEqual({ count: 7, open: false, current: true })
    const live = Array.from({ length: 9 }, (_, index) => task(`o${index}`))
    const far = chatThreadList(live, { ...rest, moreLive: false, selected: 'o8' })
    expect(ids(far.live)).not.toContain('o8')
    expect(far.fold?.more).toEqual({ count: 4, working: 0, open: false, current: true })
    // The same whether they closed it or never opened it, and gone once another thread is on screen.
    expect(chatThreadList(threads, { ...rest, selected: 'd0' })).toEqual(list)
    expect(chatThreadList(threads, { ...rest, selected: 'elsewhere' }).fold?.done).toEqual({ count: 7, open: false })
  })

  it('keeps a group closed whatever happens to its rows, down to a single one', () => {
    const closed = { ...rest, doneOpen: false, moreLive: false, selected: 'd1' }
    const read = [
      [done('d1', 1), done('d2', 2)],
      // A message arrives in one, another is marked done, then most are archived.
      [task('d1', { doneAt: 1, lastActiveAt: 9000 }), done('d2', 2), done('d3', 3)],
      [done('d1', 1), task('d2', { status: 'archived' }), task('d3', { status: 'archived' })],
    ]
    for (const threads of read) {
      const list = chatThreadList(threads, closed)
      expect(list.done).toEqual([])
      expect(list.fold?.done).toMatchObject({ open: false, current: true })
    }
  })

  it('keeps an opened group open as rows come and go, and shows the thread on screen past its first step', () => {
    const open = { ...rest, doneOpen: true, moreLive: true }
    const many = Array.from({ length: 30 }, (_, index) => done(`d${index}`, index + 1))
    expect(chatThreadList(many.slice(0, 2), open).fold?.done).toEqual({ count: 2, open: true })
    expect(chatThreadList(many, open).fold?.done).toEqual({ count: 30, open: true })
    expect(ids(chatThreadList(many, { ...open, selected: 'd0' }).done)).toContain('d0')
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
    })
    expect(list.live.map((row) => row.task.id)).toEqual(['kept'])
  })
})

describe('chatThreadsUnder', () => {
  const under = { folded: false, filtering: false, selected: null }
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
    expect(list.fold).toEqual({ more: { count: 8, working: 6, open: false }, done: null })
    expect(list.doneCount).toBe(1)
    expect(rows(list.done)).toEqual(['landed@1'])
    expect(list.count).toBe(9)
    expect(list.attention).toBe(true)
    expect(list.counts.needsYou).toBe(1)
  })

  it('shows a single done thread under a chat directly and folds multiple done threads behind one row', () => {
    const multiple = chatThreadsUnder([done('a', 10), done('b', 20), task('working', { status: 'running' })], under)
    expect(multiple.doneCount).toBe(2)
    expect(multiple.fold?.done).toEqual({ count: 2, open: false })
    expect(multiple.done).toEqual([])
  })

  it('opened, lists every unfinished thread: needs you, working, waiting, then finished', () => {
    const list = chatThreadsUnder(threads, { ...under, allOpen: true })
    expect(list.live).toHaveLength(9)
    expect(rows(list.live).slice(0, 3)).toEqual(['question@1', 'helper@2', 'working@1'])
    expect(list.live.slice(-2).map((row) => row.task.id)).toEqual(['waiting', 'ready'])
    expect(list.fold?.more?.open).toBe(true)
  })

  it('holds the thread on screen with the rest, and says so on the line or, folded, on the chat', () => {
    const list = chatThreadsUnder(threads, { ...under, selected: 'waiting' })
    expect(rows(list.live)).toEqual(['question@1'])
    expect(list.fold?.more).toEqual({ count: 8, working: 6, open: false, current: true })
    expect(list.current).toBe(false)
    const folded = chatThreadsUnder(threads, { ...under, folded: true, selected: 'waiting' })
    expect(folded.live).toEqual([])
    expect(folded.current).toBe(true)
  })

  it('folds a chat whose threads all wait or stopped into the one line', () => {
    const list = chatThreadsUnder(
      [
        ...Array.from({ length: 4 }, (_, index) => task(`w${index}`, { waitsOn: { threadId: 'o', title: 'O' } })),
        task('halted', { executionState: 'stopped' }),
      ],
      under,
    )
    expect(list.live).toEqual([])
    expect(list.fold?.more).toEqual({ count: 5, working: 0, open: false })
  })

  it('shows a single quiet thread instead of a row that would hold only it', () => {
    const waits = (id: string) => task(id, { waitsOn: { threadId: 'o', title: 'O' } })
    const asks = task('q', { status: 'needs-input' })
    const one = chatThreadsUnder([asks, waits('a')], under)
    expect(one.live).toHaveLength(2)
    expect(one.fold).toBeNull()
    const two = chatThreadsUnder([asks, waits('a'), waits('b')], under)
    expect(rows(two.live)).toEqual(['q@1'])
    expect(two.fold?.more?.count).toBe(2)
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

  it('opens the done threads behind its line, a step at a time', () => {
    const list = chatThreadsUnder(
      Array.from({ length: 8 }, (_, index) => done(`d${index}`, index + 1)),
      { ...under, doneOpen: true },
    )
    expect(list.done).toHaveLength(8)
    const long = Array.from({ length: 32 }, (_, index) => done(`d${index}`, index + 1))
    const step = chatThreadsUnder(long, { ...under, doneOpen: true })
    expect([step.done.length, step.doneHidden]).toEqual([10, 22])
    const next = chatThreadsUnder(long, { ...under, doneOpen: true, doneShown: 20 })
    expect([next.done.length, next.doneHidden]).toEqual([20, 12])
    expect(list.count).toBe(8)
    expect(list.attention).toBe(false)
  })
})

describe('a thread is done only once marked so', () => {
  const finished = (id: string, lastActiveAt: number, extra: Partial<Task> = {}) =>
    task(id, { executionState: 'idle', lastActiveAt, lifecycle: { state: 'running', outcome: 'finished' }, ...extra })
  const marked = [done('d1', 10), done('d2', 20)]

  it('keeps an idle, read thread with no pull request open, through selecting and unselecting it', () => {
    const threads = [finished('older', 50), finished('newer', 60), ...marked]
    for (const selected of [null, 'older', null, 'newer', null]) {
      const list = chatThreadList(threads, { ...rest, selected })
      expect(ids(list.live)).toEqual(['newer', 'older'])
      expect(list.doneCount).toBe(2)
    }
  })

  it('moves a thread marked done, or delivered and marked by the host, to the done ones', () => {
    const delivered = finished('merged', 40, {
      doneAt: 40,
      lifecycle: { state: 'delivered', delivered: { via: 'merged' } },
    })
    const list = chatThreadList([finished('open', 60), delivered, ...marked], { ...rest, doneOpen: true })
    expect(ids(list.live)).toEqual(['open'])
    expect(ids(list.done)).toEqual(['merged', 'd2', 'd1'])
  })

  it('keeps merged or pushed work open until it is marked done, such as a thread reopened after its merge', () => {
    const threads = (['merged', 'pushed'] as const).map((via) =>
      finished(via, 50, { lifecycle: { state: 'delivered', delivered: { via, branch: 'main' } } }),
    )
    expect(chatThreadList(threads, rest).doneCount).toBe(0)
  })

  it('holds a long list of idle threads behind Show more, not behind the done row', () => {
    const threads = Array.from({ length: 7 }, (_, index) => finished(`f${index}`, index + 1))
    const list = chatThreadList(threads, rest)
    expect(list.fold?.more?.count).toBe(2)
    expect(list.doneCount).toBe(0)
    const chat = chatThreadsUnder(threads, {
      folded: false,
      filtering: false,
      selected: null,
      shown: 5,
    })
    expect(chat.fold).toEqual({ more: { count: 2, working: 0, open: false }, done: null })
    expect(chat.doneCount).toBe(0)
  })

  it('counts a selected done thread once, with the rest', () => {
    const list = chatThreadList([task('r', { status: 'running' }), ...marked], { ...rest, selected: 'd1' })
    expect(ids(list.live)).toEqual(['r'])
    expect(list.doneCount).toBe(2)
    expect(list.done).toEqual([])
  })
})

describe('chatThreadsUnder with a number shown', () => {
  const under = { folded: false, filtering: false, selected: null, shown: 5 }
  const threads = [
    task('waits', { waitsOn: { threadId: 'o', title: 'O' }, lastActiveAt: 9000 }),
    ...Array.from({ length: 6 }, (_, index) => task(`w${index}`, { status: 'running', lastActiveAt: 100 - index })),
    task('asks', { status: 'needs-input', lastActiveAt: 1 }),
  ]

  it('shows the first five by how they stand and counts the rest on one row', () => {
    const list = chatThreadsUnder(threads, under)
    expect(list.live.map((row) => row.task.id)).toEqual(['asks', 'w0', 'w1', 'w2', 'w3'])
    expect(list.fold?.more).toEqual({ count: 3, working: 2, open: false })
    expect(chatThreadsUnder(threads, { ...under, allOpen: true }).live).toHaveLength(8)
  })

  it('shows one more instead of a row that would hold only it', () => {
    const list = chatThreadsUnder(threads.slice(2), under)
    expect(list.live).toHaveLength(6)
    expect(list.fold).toBeNull()
  })

  it('never holds back what needs the person', () => {
    const asking = Array.from({ length: 7 }, (_, index) => task(`a${index}`, { status: 'needs-input' }))
    const list = chatThreadsUnder([...asking, task('w', { status: 'running' })], under)
    expect(list.live).toHaveLength(8)
  })
})

describe('pickedThreadList', () => {
  const ids = (count: number, name: string) => Array.from({ length: count }, (_, index) => `${name}${index}`)
  const closed = {}

  it('counts the open threads not at rest and every done one, those still on their hosts too', () => {
    const open = ids(20, 'o')
    const lists = { open, atRest: open.slice(0, 10), done: ids(12, 'd'), older: 20 }
    expect(pickedThreadList(lists, closed)).toEqual({
      live: open.slice(0, 10),
      fold: { more: { count: 10, working: 0, open: false }, done: { count: 32, open: false } },
      done: [],
      doneHidden: 0,
    })
    const opened = pickedThreadList(lists, { moreLive: true, doneOpen: true })
    expect(opened.live).toEqual(open)
    expect(opened.fold).toEqual({ more: { count: 0, working: 0, open: true }, done: { count: 32, open: true } })
    expect(opened.done).toHaveLength(10)
    expect(opened.doneHidden).toBe(22)
    const stepped = pickedThreadList(lists, { doneOpen: true, doneShown: 20 })
    expect(stepped.done).toHaveLength(12)
    expect(stepped.doneHidden).toBe(20)
  })

  it('never holds back a single row, and has no line with nothing held', () => {
    const open = ids(11, 'o')
    const list = pickedThreadList({ open, atRest: open.slice(0, 10), done: ['d'], older: 0 }, closed)
    expect(list).toEqual({ live: open, fold: null, done: ['d'], doneHidden: 0 })
    const eleven = pickedThreadList({ open: [], atRest: [], done: ids(11, 'd'), older: 0 }, { doneOpen: true })
    expect(eleven.done).toHaveLength(11)
    expect(eleven.doneHidden).toBe(0)
    // One the person closed stays closed with a single row left in it.
    expect(pickedThreadList({ open, atRest: open, done: ['d'], older: 0 }, { doneOpen: false })).toMatchObject({
      fold: { more: null, done: { count: 1, open: false } },
      done: [],
    })
  })
})

describe('foldText', () => {
  it('says how many a list holds, that some work, and the way back once open', () => {
    expect(foldText.more({ count: 10, working: 0, open: false }, String)).toEqual({
      text: '{0} more',
      values: { 0: '10' },
    })
    expect(foldText.more({ count: 10, working: 3, open: false }, String)).toEqual({
      text: '{0} more, {1} working',
      values: { 0: '10', 1: '3' },
    })
    expect(foldText.more({ count: 0, working: 0, open: true }, String).text).toBe('Show less')
    expect(foldText.done({ count: 1234, open: false }, (n) => n.toLocaleString('en'))).toEqual({
      text: '{0} done',
      values: { 0: '1,234' },
    })
    expect(foldText.done({ count: 32, open: true }, String).text).toBe('Hide done')
    expect(foldText.moreDone(22, String)).toEqual({ text: '{0} more done', values: { 0: '22' } })
  })
})

describe('chatsShown', () => {
  const chat = (id: string, extra: Partial<Task> = {}) => task(id, { projectId: 'no-project', ...extra })
  const rowsOf = (...groups: Task[][]) =>
    groups.flatMap(([head, ...threads]) => [
      { task: head!, depth: 0 },
      ...threads.map((entry) => ({ task: entry, depth: 1 })),
    ])
  const state = { filtering: false, selected: null }
  const heads = (rows: { task: Task; depth: number }[]) => rows.filter((row) => !row.depth).map((row) => row.task.id)

  it('puts chats with work under way first and folds older idle ones behind Show more', () => {
    const idle = Array.from({ length: 12 }, (_, index) => [chat(`idle${index}`)])
    const busy = [chat('busy'), task('helper', { status: 'running' })]
    const shown = chatsShown(rowsOf(...idle, busy), state)
    expect(heads(shown.rows)).toEqual(['busy', ...Array.from({ length: 8 }, (_, index) => `idle${index}`)])
    expect(shown.rows[1]!.task.id).toBe('helper')
    expect(shown.fold?.more).toEqual({ count: 4, working: 0, open: false })
    const all = chatsShown(rowsOf(...idle, busy), { ...state, more: true })
    expect(heads(all.rows)).toHaveLength(13)
    expect(all.fold?.more?.open).toBe(true)
  })

  it('keeps every busy or pinned chat and the chat of the thread on screen', () => {
    const groups = [
      ...Array.from({ length: 6 }, (_, index) => [chat(`b${index}`, { status: 'running' })]),
      [chat('pinned', { pinnedAt: 1 })],
      [chat('old'), task('open')],
      ...Array.from({ length: 10 }, (_, index) => [chat(`x${index}`)]),
    ]
    const shown = chatsShown(rowsOf(...groups), { ...state, selected: 'open' })
    expect(heads(shown.rows)).toEqual([
      'pinned',
      'b0',
      'b1',
      'b2',
      'b3',
      'b4',
      'b5',
      'old',
      'x0',
      'x1',
      'x2',
      'x3',
      'x4',
      'x5',
    ])
    expect(shown.fold?.more).toEqual({ count: 4, working: 0, open: false })
  })

  it('keeps the person’s own order and shows every match while filtering', () => {
    const groups = Array.from({ length: 8 }, (_, index) => [chat(`c${index}`)])
    groups.push([chat('busy', { status: 'running' })])
    expect(heads(chatsShown(rowsOf(...groups), { ...state, sort: 'manual' }).rows).at(-1)).toBe('busy')
    expect(chatsShown(rowsOf(...groups), { ...state, filtering: true }).fold).toBeNull()
  })
})

describe('a thread marked done reads as done everywhere', () => {
  const marked = (extra: Partial<Task>) => task('t', { doneAt: 5, ...extra })
  const goal = { status: 'paused' as const, objective: 'x' }

  it.each<[string, Partial<Task>]>([
    ['waiting for room', { hold: { kind: 'room', host: 'mac', position: 2 } }],
    ['set to start after another thread', { waitsOn: { threadId: 'other', title: 'Other' } }],
    ['waiting out a limit', { waitingUntil: 99 }],
    ['stopped before it started', { executionState: 'stopped' }],
    ['never started', { executionState: undefined }],
    ['failed', { status: 'failed' }],
  ])('%s', (_name, extra) => {
    const own = marked(extra)
    expect(threadStatus(own, false, goal)).toBeNull()
    expect(threadLifecycle(own, goal).waiting).toBeUndefined()
    expect(workGroup(own, goal)).toBe('idle')
    expect(startedGroup(own, goal)).toBe('done')
  })

  it('still shows work going on and a question for the person', () => {
    expect(threadStatus(marked({ status: 'running' }), false)?.kind).toBe('working')
    expect(
      threadStatus(marked({ inputSummary: { count: 1, approvals: 0 } as Task['inputSummary'] }), false)?.kind,
    ).toBe('input')
  })
})
