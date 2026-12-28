import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  doneBase,
  DonePager,
  donePart,
  doneThreadsIn,
  readDonePage,
  startedAway,
  type DoneBase,
  type DoneFilter,
  type DoneRow,
} from '../src/donePages'
import { doneOrder, listedThreads, olderDoneThreads, RECENT_DONE } from '../src/doneThreads'
import type { Task } from '../src/types/workspace'

type Thread = Pick<Task, 'id' | 'title' | 'status' | 'projectId'> & { doneAt: number | null }
const thread = (id: string, doneAt: number | null, projectId = 'p'): Thread => ({
  id,
  title: id,
  status: 'idle',
  projectId,
  doneAt,
})

/** A host with its own threads, and what a device holds of it: its list, single threads it opened and pages it read. */
class Host {
  held: Thread[] = []
  base: DoneBase | undefined
  away = false
  error = false
  slow = false
  calls = 0
  constructor(
    readonly id: string,
    public threads: Thread[],
    readonly opened: string[] = [],
  ) {
    this.list()
  }
  list() {
    this.held = listedThreads(this.threads, {
      recentDone: RECENT_DONE,
      keep: [...this.opened, ...this.held.map((task) => task.id)],
    })
    this.base = doneBase(this.held, this.base)
  }
  /** Marks a thread done, reopens it with null, or removes it; the device's list follows. */
  change(id: string, doneAt: number | null | undefined) {
    this.threads = this.threads.filter((task) => task.id !== id)
    if (doneAt !== undefined) this.threads.push(thread(id, doneAt))
    this.list()
  }
}

/** The list as a person meets it: open it, press the line, read what shows. */
class Screen {
  readonly pager: DonePager<DoneRow>
  constructor(
    readonly hosts: Host[],
    readonly project?: string,
  ) {
    this.pager = new DonePager(async (id, cursor, limit) => {
      const host = this.hosts.find((entry) => entry.id === id)!
      if (host.slow) await new Promise((resolve) => setTimeout(resolve, 60_000))
      await new Promise((resolve) => setTimeout(resolve, 20))
      if (host.error) throw new Error('refused')
      if (limit) host.calls++
      const filter: DoneFilter = { list: 'all', ...(this.project ? { projects: [this.project] } : {}) }
      const { page, remaining } = olderDoneThreads(
        doneThreadsIn(host.threads, filter, () => undefined),
        cursor,
        limit,
      )
      if (page.length) {
        const have = new Set(host.held.map((task) => task.id))
        host.held = [...host.held, ...page.filter((task) => !have.has(task.id))]
        // The app's list draws a moment after the page was read.
        setTimeout(() => this.pager.update(this.input()), 5)
      }
      return { tasks: page.map((task) => ({ id: task.id, doneAt: task.doneAt! })), remaining }
    })
    // The app draws again on each change, with what the device holds by then.
    this.pager.subscribe(() => queueMicrotask(() => this.pager.update(this.input())))
  }
  input() {
    // As an app draws it: rows and what the device holds are of the same moment.
    const held = new Set(this.hosts.flatMap((host) => host.held.map((task) => `${host.id}:${task.id}`)))
    return {
      rows: this.hosts.flatMap((host) =>
        host.held
          .filter((task) => task.doneAt && (!this.project || task.projectId === this.project))
          .map((task) => ({ host: host.id, id: task.id, doneAt: task.doneAt! })),
      ),
      hosts: this.hosts.map((host) => ({ id: host.id, base: host.base, away: host.away, size: host.held.length })),
      holds: (id: string, task: string) => held.has(`${id}:${task}`),
      open: true,
    }
  }
  get view() {
    return this.pager.view(this.input())
  }
  get ids() {
    return this.view.shown.map((row) => row.id)
  }
  async settle(ms = 1000) {
    this.pager.update(this.input())
    await vi.advanceTimersByTimeAsync(ms)
  }
  async press(ms = 1000) {
    this.pager.more()
    await vi.advanceTimersByTimeAsync(ms)
  }
  /** Every done thread the list is about, newest first, whatever the device holds. */
  get truth() {
    return this.hosts
      .flatMap((host) => host.threads)
      .filter((task) => task.doneAt && (!this.project || task.projectId === this.project))
      .sort(doneOrder)
      .map((task) => task.id)
  }
}

const many = (host: string, count: number, at: (index: number) => number, project = (_index: number) => 'p') =>
  Array.from({ length: count }, (_, index) => thread(`${host}${index}`, at(index), project(index)))

/** Presses until the line is gone, checking each press as the person sees it. */
async function pressThrough(screen: Screen) {
  await screen.settle()
  expect(screen.ids).toEqual(screen.truth.slice(0, 10))
  let presses = 0
  while (screen.view.more) {
    const before = screen.ids
    const { left } = screen.view
    expect(left).toBe(screen.truth.length - before.length)
    await screen.press()
    const added = screen.ids.length - before.length
    // The next newest, below the last row, with every row already shown where it was, and the count down by as many.
    expect(screen.ids).toEqual(screen.truth.slice(0, before.length + added))
    expect(added).toBe(left === 11 ? 11 : Math.min(10, left))
    expect(screen.view.left).toBe(left - added)
    expect(++presses).toBeLessThan(50)
  }
  expect(screen.ids).toEqual(screen.truth)
  return presses
}

describe('done threads from several hosts, a step at a time', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('adds exactly the next newest below the last row on every press, with hosts of different sizes and ages', async () => {
    // One host finished many threads lately, the other few and long ago, and the device has two very old ones open.
    const screen = new Screen([
      new Host(
        'a',
        many('a', 90, (index) => 100_000 - index * 10),
        ['a80'],
      ),
      new Host(
        'b',
        many('b', 47, (index) => 99_995 - index * 37),
        ['b46'],
      ),
    ])
    expect(await pressThrough(screen)).toBeGreaterThan(10)
  })

  it('does the same with a filter on, counting only what the filter shows', async () => {
    const screen = new Screen(
      [
        new Host(
          'a',
          many(
            'a',
            120,
            (index) => 100_000 - index * 10,
            (index) => (index % 7 ? 'other' : 'p'),
          ),
        ),
        new Host(
          'b',
          many(
            'b',
            60,
            (index) => 99_995 - index * 11,
            (index) => (index % 3 ? 'other' : 'p'),
          ),
        ),
      ],
      'p',
    )
    await pressThrough(screen)
  })

  it('never skips or repeats threads marked done at the same moment', async () => {
    await pressThrough(
      new Screen([
        new Host(
          'a',
          many('a', 60, (index) => 500 - Math.floor(index / 30)),
        ),
        new Host(
          'b',
          many('b', 40, () => 500),
        ),
      ]),
    )
  })

  it('keeps every row in place while threads finish, reopen and are removed between pages', async () => {
    const a = new Host(
      'a',
      many('a', 80, (index) => 10_000 - index * 10),
    )
    const screen = new Screen([
      a,
      new Host(
        'b',
        many('b', 80, (index) => 9_995 - index * 10),
      ),
    ])
    await screen.settle()
    await screen.press()
    const before = screen.ids
    a.change('new', 20_000)
    a.change('a2', null)
    a.change('a60', undefined)
    a.change('a61', null)
    await screen.settle()
    // The new one on top, the reopened one gone, and nothing else moved in or out below.
    expect(screen.ids).toEqual(['new', ...before.filter((id) => id !== 'a2')])
    while (screen.view.more) {
      const shown = screen.ids
      await screen.press()
      expect(screen.ids.slice(0, shown.length)).toEqual(shown)
    }
    expect(screen.ids).toEqual(screen.truth)
    expect(new Set(screen.ids).size).toBe(screen.ids.length)
  })

  it('closes the gap when more threads finished while away than one list carries', async () => {
    const host = new Host(
      'a',
      many('a', 60, (index) => 1000 - index),
    )
    const screen = new Screen([host])
    await screen.settle()
    await screen.press()
    host.threads.push(...many('late', 40, (index) => 5000 - index))
    host.list()
    await screen.settle()
    await screen.press()
    while (screen.view.more) await screen.press()
    expect(screen.ids).toEqual(screen.truth)
  })

  it('goes on without a host that is away, says so, and fills its rows in once it is back', async () => {
    const a = new Host(
      'a',
      many('a', 60, (index) => 1000 - index * 10),
    )
    const b = new Host(
      'b',
      many('b', 60, (index) => 995 - index * 5),
    )
    b.away = true
    const screen = new Screen([a, b])
    await screen.settle()
    while (screen.view.more) {
      const shown = screen.ids
      await screen.press()
      expect(screen.ids.slice(0, shown.length)).toEqual(shown)
    }
    expect(b.calls).toBe(0)
    expect(screen.view).toMatchObject({ missing: ['b'], left: 0 })
    expect(screen.ids.filter((id) => id.startsWith('a'))).toHaveLength(60)
    b.away = false
    await screen.settle()
    expect(screen.view).toMatchObject({ missing: [], left: 35 })
    while (screen.view.more) await screen.press()
    expect(screen.ids).toEqual(screen.truth)
  })

  it('lists what the device kept of a host not reached yet, and keeps those rows once its list is read', async () => {
    const host = new Host(
      'a',
      many('a', 60, (index) => 1000 - index),
    )
    const base = host.base
    host.held = host.threads.filter((_task, index) => index % 2 === 0)
    host.base = undefined
    host.away = true
    const screen = new Screen([host])
    await screen.settle()
    await screen.press()
    await screen.press()
    const kept = screen.ids
    expect(kept).toHaveLength(30)
    expect(screen.view).toMatchObject({ missing: ['a'], more: false })
    host.away = false
    host.held = [...host.held, ...host.threads.filter((_task, index) => index % 2 && index < 25)]
    host.base = base
    await screen.settle()
    expect(kept.filter((id) => !screen.ids.includes(id))).toEqual([])
    expect(screen.view.total).toBe(60)
    while (screen.view.more) await screen.press()
    expect(screen.ids).toEqual(screen.truth)
  })

  it('stops waiting for a slow host, whose later rows never push in by themselves', async () => {
    const a = new Host(
      'a',
      many('a', 60, (index) => 1000 - index),
    )
    const b = new Host(
      'b',
      many('b', 60, (index) => 1000 - index),
    )
    const screen = new Screen([a, b])
    await screen.settle()
    b.slow = true
    for (let presses = 0; presses < 5; presses++) await screen.press(400)
    expect(screen.view.loading).toBe(true)
    const waiting = screen.ids
    await vi.advanceTimersByTimeAsync(7000)
    expect(screen.view).toMatchObject({ loading: false, missing: ['b'] })
    expect(screen.ids.slice(0, waiting.length)).toEqual(waiting)
    const settled = screen.ids
    expect(settled.length).toBeGreaterThan(waiting.length)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(screen.ids).toEqual(settled)
  })

  it('keeps the rows on a failure and tries again on the next press', async () => {
    const host = new Host(
      'a',
      many('a', 60, (index) => 1000 - index),
    )
    const screen = new Screen([host])
    await screen.settle()
    host.error = true
    while (!screen.view.failed) await screen.press()
    expect(screen.ids).toEqual(screen.truth.slice(0, 25))
    expect(donePart(screen.view, (row) => row).line).toEqual({ state: 'failed', count: 35 })
    host.error = false
    await screen.press()
    expect(screen.ids).toEqual(screen.truth.slice(0, 35))
    expect(screen.view.failed).toBe(false)
  })

  it('takes a double press as one, also while a page is on its way', async () => {
    const screen = new Screen([
      new Host(
        'a',
        many('a', 60, (index) => 1000 - index),
      ),
    ])
    await screen.settle()
    screen.pager.more()
    await screen.press()
    expect(screen.ids).toHaveLength(20)
    screen.pager.more()
    expect(donePart(screen.view, (row) => row).line).toMatchObject({ state: 'loading' })
    await vi.advanceTimersByTimeAsync(5)
    await screen.press()
    expect(screen.ids).toHaveLength(30)
  })

  it('pages a host from before the filtered pages, without a number it cannot know', async () => {
    const calls: unknown[][] = []
    const call = (async (...args: unknown[]) => {
      calls.push(args)
      if (args[0] === 'tasks.donePage') throw new Error('Unknown method tasks.donePage')
      return { tasks: [], remaining: 4 }
    }) as unknown as Parameters<typeof readDonePage>[0]
    const cursor = { doneAt: 1, id: 'x' }
    expect(await readDonePage(call, cursor, 0, { list: 'all' })).toEqual({ tasks: [], remaining: null })
    expect(calls.at(-1)).toEqual(['tasks.olderDone', cursor, 0])

    const pager = new DonePager(async () => ({ tasks: [], remaining: null }))
    const host = new Host(
      'a',
      many('a', 60, (index) => 1000 - index),
    )
    const screen = new Screen([host])
    pager.update({ ...screen.input(), open: false })
    await vi.advanceTimersByTimeAsync(100)
    const view = pager.view(screen.input())
    expect(view).toMatchObject({ exact: false, more: true, total: 25 })
    expect(donePart(view, (row) => row).line).toEqual({ state: 'ready', count: null })
  })
})

describe('which finished threads a list shows', () => {
  const chat = (id: string, extra: object = {}) => ({
    ...thread(id, null, 'no-project'),
    channel: { id: 'ramu-chat', name: 'Ramu', inApp: true as const },
    ...extra,
  })
  const from = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: '' } })
  const tasks = [
    chat('chat', { startedElsewhere: ['far'], doneAt: 5 }),
    { ...thread('own', 9), ...from('chat') },
    { ...thread('deeper', 8, 'q'), ...from('own') },
    thread('free', 7),
    thread('Fix login', 6, 'q'),
    thread('open', null),
    // Started by a chat on another host, and what it started here.
    thread('root', 4),
    { ...thread('leaf', 3), ...from('root') },
  ]
  const ids = (filter: DoneFilter) =>
    doneThreadsIn(tasks, filter, (project) => (project === 'q' ? 'Website' : undefined)).map((task) => task.id)

  it('parts a chat’s threads from the others, those started from another host’s chat too', () => {
    expect(ids({ list: 'chat', chat: 'chat' })).toEqual(['own', 'deeper'])
    expect(ids({ list: 'chat', roots: ['root'] })).toEqual(['root', 'leaf'])
    // An ordinary thread's own list: what it started, and what those started.
    expect(ids({ list: 'chat', chat: 'root' })).toEqual(['leaf'])
    expect(ids({ list: 'chat', chat: 'free' })).toEqual([])
    expect(ids({ list: 'threads', roots: ['root'] })).toEqual(['free', 'Fix login'])
    expect(ids({ list: 'threads', inAppChats: false })).toEqual(['free', 'Fix login', 'root', 'leaf', 'own', 'deeper'])
  })

  it('narrows by project and by the words of a title or project', () => {
    expect(ids({ list: 'all', projects: ['q'] })).toEqual(['deeper', 'Fix login'])
    expect(ids({ list: 'all', query: ' LOGIN ' })).toEqual(['Fix login'])
    expect(ids({ list: 'threads', query: 'website' })).toEqual(['Fix login'])
  })

  it('names what the chats and their threads started on other hosts', () => {
    const work = { c: [{ id: 't', startedElsewhere: ['y', 'x'] }] }
    expect(startedAway([{ tasks: [{ id: 'c', startedElsewhere: ['x'] }], work }])).toEqual(['x', 'y'])
  })
})
