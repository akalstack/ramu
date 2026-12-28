import { matchesWords, searchWords } from './listView'
import { chatsSection, isConversation } from './chat/conversations'
import { threadsOf } from './chat/threadSummary'
import type { WorkScope } from './chat/workPages'
import type { DonePart } from './chat/threadFold'
import { doneOrder, isAfter, isDoneThread, DONE_PAGE, RECENT_DONE, type DoneCursor } from './doneThreads'
import type { RamuMethods } from './api'
import type { Task } from './types/workspace'

/**
 * A list of finished threads from one or several hosts, a step at a time. Each host is read by its own cursor and the
 * pages are merged by when a thread was marked done, so a step always adds the next newest ones below the last row: a
 * row waits while a host that answers may still hold a newer one.
 */

/** Which of a host's finished threads a list shows, so its host pages and counts exactly those. Chats are never among them. */
export interface DoneFilter {
  /** Every one, those no chat holds, or one chat's own. */
  list: 'all' | 'threads' | 'chat'
  /** For one chat's list, or an ordinary thread's, the chat or thread on the host asked; absent when the chat is on another host. */
  chat?: string
  /** Threads that chats on other hosts started here: with what those started, part of a chat's list and not of Threads. */
  roots?: string[]
  /** False when the host's chats in the app are off, so their threads list with the others. */
  inAppChats?: boolean
  /** Only threads of these projects. */
  projects?: string[]
  /** Only threads whose title or project holds these words, ignoring case. */
  query?: string
}

type Indexed = Pick<Task, 'id' | 'projectId' | 'channel' | 'status' | 'title' | 'reportsTo'> &
  Partial<Pick<Task, 'doneAt' | 'startedFrom' | 'startedElsewhere'>>

/** Whether a thread's title, project or chat app holds every word typed; everything does while there are none. */
export function threadMatches(
  task: Pick<Task, 'title' | 'channel'>,
  project: string | undefined,
  query: string | undefined,
): boolean {
  return matchesWords(`${task.title} ${project ?? ''} ${task.channel?.name ?? ''}`, searchWords(query ?? ''))
}

/** A host's threads as its lists part them, with those of one chat, or of the chats elsewhere that started `roots`. */
function listsIn(tasks: readonly Indexed[], { chat = '', roots = [] }: WorkScope) {
  // The other hosts' chats stand in as one more chat here, which started the threads named.
  const elsewhere = '\n'
  const parts = chatsSection<Indexed>(
    [
      ...tasks,
      {
        id: elsewhere,
        title: '',
        status: 'idle',
        projectId: 'no-project',
        channel: { id: elsewhere, name: '' },
        startedElsewhere: roots,
      } as Indexed,
    ],
    () => '',
  )
  return {
    ...parts,
    chatThreads: parts.groups.flatMap((group) => [...(group.work[chat] ?? []), ...(group.work[elsewhere] ?? [])]),
  }
}

/** The threads a panel's lists are about, from a host's threads that are not archived: the chat or thread itself first. */
export function workThreadsIn<T extends Indexed>(tasks: readonly T[], scope: WorkScope): T[] {
  const own = tasks.filter((task) => task.id === scope.chat)
  return [...own, ...(listsIn(tasks, scope).chatThreads as T[])]
}

/** A host's finished threads one list shows, from its threads that are not archived. */
export function doneThreadsIn<T extends Indexed>(
  tasks: readonly T[],
  filter: DoneFilter,
  projectName: (projectId: string) => string | undefined,
): T[] {
  const projects = filter.projects && new Set(filter.projects)
  const wanted = (task: T) =>
    isDoneThread(task) &&
    !isConversation(task) &&
    (!projects || projects.has(task.projectId)) &&
    threadMatches(task, projectName(task.projectId), filter.query)
  if (filter.list === 'all') return tasks.filter(wanted)
  const { groups, rest, chatThreads } = listsIn(tasks, filter)
  const leader = tasks.find((task) => task.id === filter.chat)
  const listed =
    filter.list === 'chat'
      ? // An ordinary thread leads those it started, which no chat's list names as its own.
        leader && !isConversation(leader)
        ? threadsOf(leader.id, tasks)
        : chatThreads
      : [
          ...rest,
          ...(filter.inAppChats === false
            ? groups.flatMap((group) => (group.kind === 'in-app' ? Object.values(group.work).flat() : []))
            : []),
        ]
  return (listed as T[]).filter(wanted)
}

/** The threads these chats and the threads under them started on other hosts, for `DoneFilter.roots`. */
export const startedAway = <T extends Pick<Task, 'id' | 'startedElsewhere'>>(
  groups: readonly { tasks: readonly T[]; work: Record<string, readonly T[]> }[],
): string[] => [
  ...new Set(
    groups.flatMap((group) =>
      group.tasks.flatMap((chat) =>
        [chat, ...(group.work[chat.id] ?? [])].flatMap((task) => task.startedElsewhere ?? []),
      ),
    ),
  ),
]

/** A page of a host's finished threads. `remaining` is null when an older host can only say that there are more. */
export interface DonePage {
  tasks: { id: string; doneAt: number }[]
  remaining: number | null
}

/** Calls the host, as either app does. */
type DoneCall = <M extends 'tasks.donePage' | 'tasks.olderDone'>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<ReturnType<RamuMethods[M]>>

/** Reads a page; a host from before `tasks.donePage` pages all its finished threads, so it cannot count this list's. */
export async function readDonePage(
  call: DoneCall,
  cursor: DoneCursor,
  limit: number,
  filter: DoneFilter,
): Promise<{ tasks: Task[]; remaining: number | null }> {
  try {
    return await call('tasks.donePage', cursor, limit, filter)
  } catch (error) {
    if (!/\bUnknown method\b/.test(error instanceof Error ? error.message : String(error))) throw error
    const page = await call('tasks.olderDone', cursor, limit)
    return { tasks: page.tasks, remaining: page.remaining ? null : 0 }
  }
}

/** How far down a device holds every finished thread of a host: to this cursor, or to the end. */
type DoneFloor = DoneCursor | 'end'

/**
 * What a host's thread list says a device holds. The list also carries single older threads the device has open, so the
 * oldest one held says nothing: only the newest ones are known to have no gap.
 */
export interface DoneBase {
  floor: DoneFloor
  /** The newest finished thread when the list was read. */
  top: DoneCursor | null
  /** Changes when more threads finished than one list carries, which leaves a gap above what was read before. */
  gen: number
}

const cursorOf = (task: { id: string; doneAt?: number | null }): DoneCursor => ({ doneAt: task.doneAt!, id: task.id })

const lower = (a: DoneFloor, b: DoneFloor): DoneFloor => (a === 'end' || b === 'end' ? 'end' : isAfter(a, b) ? a : b)

/** `before` is what the host's last list said, whose finished threads the device still holds. */
export function doneBase(
  tasks: readonly { id: string; status: string; doneAt?: number | null }[],
  before?: DoneBase,
): DoneBase {
  const done = tasks.filter(isDoneThread).sort(doneOrder)
  const last = done[RECENT_DONE - 1]
  const floor = last ? cursorOf(last) : 'end'
  const top = done[0] ? cursorOf(done[0]) : null
  if (!before) return { floor, top, gen: 0 }
  const gap = floor !== 'end' && (!before.top || isAfter(before.top, floor))
  return gap ? { floor, top, gen: before.gen + 1 } : { floor: lower(before.floor, floor), top, gen: before.gen }
}

/** A finished thread of the list a device holds. */
export interface DoneRow {
  host: string
  /** Its id on that host. */
  id: string
  doneAt: number
}

/** A host the list shows. */
export interface DoneHost {
  id: string
  /** Undefined until its list was read: what the device kept of it lists as it is. */
  base: DoneBase | undefined
  /** Not connected: what the device holds of it lists, and nothing waits for the rest. */
  away: boolean
  /** How many threads of it the device holds; its count is read again when this moves. */
  size: number
}

export interface DoneInput<T extends DoneRow> {
  /** The list's finished threads the device holds, in any order. */
  rows: readonly T[]
  hosts: readonly DoneHost[]
  /** Whether the device holds a thread of a host, whatever the list shows. */
  holds: (host: string, id: string) => boolean
  /** Whether the finished threads show; closed, they are only counted. */
  open: boolean
}

/** What a list draws of its finished threads. */
export interface DoneView<T> {
  shown: T[]
  /** How many are still to come across the hosts that answer; `exact` false when an older host cannot say. */
  left: number
  /** Whether any are still to come, counted or not. */
  more: boolean
  total: number
  exact: boolean
  loading: boolean
  /** The last read failed and nothing else can be added, so the line offers to try again. */
  failed: boolean
  /** Hosts whose older threads the list leaves out for now, being away or not answering. */
  missing: string[]
}

/** Rows a list first shows and each press adds. */
const STEP = 10
/** How long a host may take before the others' rows go on without it. */
const SLOW_MS = 6000
/** How long a page's threads may take to reach the device's list. */
const LAND_MS = 10_000
/** Pages read for one step: an older host may page through many threads the list does not show. */
const READS = 8
/** A second press this soon is the same press. */
const DOUBLE_MS = 300

/** What a list's fold line and rows draw, with `rowOf` giving the app's own row. */
export const donePart = <T, R>(view: DoneView<T>, rowOf: (row: T) => R): DonePart<R> => ({
  rows: view.shown.map(rowOf),
  total: view.total,
  exact: view.exact,
  line: view.more
    ? {
        state: view.loading ? 'loading' : view.failed ? 'failed' : 'ready',
        count: view.exact && view.left ? view.left : null,
      }
    : null,
})

const keyOf = (row: DoneRow) => `${row.host}:${row.id}`

const byPlace = (a: DoneRow, b: DoneRow) => doneOrder(a, b) || (a.host < b.host ? -1 : a.host > b.host ? 1 : 0)

/** What was read of a host past its list. */
interface Read {
  gen: number
  floor: DoneFloor
  /** Null while unknown, or when the host cannot say. */
  left: number | null
  /** What the count was read for. */
  counted: string
}

/** What a count belongs to: where it was read from. */
const countKey = (gen: number, floor: DoneFloor) => (floor === 'end' ? '' : `${gen}:${floor.doneAt}:${floor.id}`)

export type ReadDone = (host: string, cursor: DoneCursor, limit: number) => Promise<DonePage>

/**
 * Pages one list. `update` gives it what the device holds, `more` adds a step; `view` is what to draw and is pure, so a
 * list can call it as it renders.
 */
export class DonePager<T extends DoneRow> {
  private input: DoneInput<T> = { rows: [], hosts: [], holds: () => true, open: false }
  private readonly reads = new Map<string, Read>()
  private readonly counting = new Map<string, string>()
  /** The last row settled on screen: it and every row above it stay. Null until the first step has. */
  private anchor: DoneRow | null = null
  /** Rows settled from a host whose list was not read yet. */
  private readonly kept = new Set<string>()
  /** Rows still wanted below it. */
  private step = STEP
  private readonly failed = new Set<string>()
  private loading = false
  /** Pages read, each put to use once the device's list holds its threads. */
  private landing: { host: string; ids: string[]; read: Read }[] = []
  private landTimer: ReturnType<typeof setTimeout> | undefined
  private readsLeft = READS
  private pressedAt = -Infinity
  private live = true
  private version = 0
  private readonly listeners = new Set<() => void>()

  constructor(private readonly read: ReadDone) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Changes whenever `view` may. */
  readonly state = () => this.version

  update(input: DoneInput<T>) {
    this.live = true
    if (this.input.open && !input.open) {
      this.anchor = null
      this.kept.clear()
      this.step = STEP
      this.failed.clear()
    }
    if (!this.input.open && input.open) this.readsLeft = READS
    this.input = input
    this.settle()
  }

  dispose() {
    this.live = false
    clearTimeout(this.landTimer)
  }

  /** Adds the next step below the last row, or tries again after a failure. */
  readonly more = () => {
    const now = Date.now()
    if (this.loading || now - this.pressedAt < DOUBLE_MS) return
    this.pressedAt = now
    this.anchor = this.pick(this.input).shown.at(-1) ?? this.anchor
    this.step = STEP
    this.failed.clear()
    this.readsLeft = READS
    this.changed()
    this.settle()
  }

  view(input: DoneInput<T>): DoneView<T> {
    const { known, shown, early, unread } = this.pick(input)
    const waiting = unread.filter((host) => !host.away)
    // A row that stays from before its host's list was read is among those the host counts.
    const counts = waiting.map((host) =>
      Math.max(0, (this.leftOf(host) ?? 0) - early.filter((row) => row.host === host.id).length),
    )
    const left = known.length + early.length - shown.length + counts.reduce((sum, count) => sum + count, 0)
    const reachable = waiting.filter((host) => !this.failed.has(host.id))
    return {
      shown,
      left,
      more: left > 0 || waiting.length > 0,
      total: shown.length + left,
      exact: !waiting.some((host) => this.reads.get(host.id)?.counted && this.leftOf(host) === null),
      loading: this.loading,
      failed: !this.loading && waiting.length > 0 && !reachable.length && known.length + early.length === shown.length,
      missing: input.hosts
        .filter((host) =>
          host.away ? !host.base || unread.includes(host) : unread.includes(host) && this.failed.has(host.id),
        )
        .map((host) => host.id),
    }
  }

  /** Down to where the device holds every thread of the list; the end once the host says none is below. */
  private heldTo(host: DoneHost): DoneFloor {
    return this.leftOf(host) === 0 ? 'end' : this.floorOf(host)
  }

  private floorOf(host: DoneHost): DoneFloor {
    if (!host.base) return 'end'
    const read = this.reads.get(host.id)
    return read?.gen === host.base.gen ? lower(read.floor, host.base.floor) : host.base.floor
  }

  private keyOf(host: DoneHost) {
    return countKey(host.base?.gen ?? 0, this.floorOf(host))
  }

  /** How many of the list's threads are below what the device holds of a host; null while that is not known. */
  private leftOf(host: DoneHost): number | null {
    if (this.floorOf(host) === 'end') return 0
    const read = this.reads.get(host.id)
    return read?.counted.startsWith(`${this.keyOf(host)}/`) ? read.left : null
  }

  /** What shows of the rows held, and the hosts that still hold some of the list. */
  private pick(input: DoneInput<T>) {
    const floors = new Map(input.hosts.map((host) => [host.id, this.heldTo(host)]))
    const above = (row: T) => {
      const floor = floors.get(row.host)
      return floor === 'end' || (!!floor && !isAfter(row, floor))
    }
    const known = input.rows.filter(above).sort(byPlace)
    const { anchor } = this
    // A row on screen stays when its host is read again and may have others beside it.
    const early = input.rows.filter((row) => this.kept.has(keyOf(row)) && floors.has(row.host) && !above(row))
    const unread = input.hosts.filter((host) => floors.get(host.id) !== 'end')
    const blocking = unread.filter((host) => !host.away && !this.failed.has(host.id))
    const settled = anchor ? known.filter((row) => byPlace(row, anchor) <= 0) : []
    const after = known.slice(settled.length)
    const ready = after.filter((row) => blocking.every((host) => !isAfter(row, floors.get(host.id) as DoneCursor)))
    // One row alone shows: the line that would hold it takes as much room.
    const last = this.step > 0 && !unread.length && after.length === this.step + 1 ? 1 : 0
    const next = ready.slice(0, this.step + last)
    const target = after[this.step - 1]
    return {
      known,
      shown: [...(early.length ? [...settled, ...early].sort(byPlace) : settled), ...next],
      early,
      unread,
      /** Hosts to read before the step is full: those that may hold a newer thread than the last row it wants. */
      wanted:
        next.length < this.step
          ? blocking.filter((host) => !target || isAfter(target, floors.get(host.id) as DoneCursor))
          : [],
    }
  }

  private changed() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  private settle() {
    if (!this.live) return
    if (this.landing.length && this.landed()) this.land()
    for (const host of this.input.hosts) this.count(host)
    if (!this.input.open || this.loading) return
    const { shown, wanted } = this.pick(this.input)
    if (wanted.length && this.readsLeft > 0) return void this.load(wanted)
    const last = shown.at(-1)
    if (!last || !this.step) return
    // Settled: threads that finish from here on go above, and no row on screen gives up its place.
    const unlisted = new Set(this.input.hosts.flatMap((host) => (host.base ? [] : [host.id])))
    for (const row of shown) if (unlisted.has(row.host)) this.kept.add(keyOf(row))
    this.anchor = { host: last.host, id: last.id, doneAt: last.doneAt }
    this.step = 0
    this.changed()
  }

  private landed() {
    return this.landing.every(({ host, ids }) => ids.every((id) => this.input.holds(host, id)))
  }

  /** A host's cursor moves only now, so no other host's older rows show before the page they come after. */
  private land() {
    clearTimeout(this.landTimer)
    for (const { host, read } of this.landing) this.reads.set(host, read)
    this.landing = []
    this.loading = false
    this.changed()
  }

  private count(host: DoneHost) {
    const floor = this.floorOf(host)
    if (floor === 'end' || host.away) return
    const key = `${this.keyOf(host)}/${host.size}`
    if (this.reads.get(host.id)?.counted === key || this.counting.get(host.id) === key) return
    this.counting.set(host.id, key)
    this.read(host.id, floor, 0).then(
      ({ remaining }) => {
        if (this.counting.get(host.id) !== key) return
        this.counting.delete(host.id)
        const now = this.input.hosts.find((entry) => entry.id === host.id)
        if (!now || this.keyOf(now) !== this.keyOf(host)) return
        this.reads.set(host.id, { gen: host.base?.gen ?? 0, floor, left: remaining, counted: key })
        this.changed()
        this.settle()
      },
      // Asked again when what the device holds next changes.
      () => {
        if (this.counting.get(host.id) === key) this.counting.delete(host.id)
      },
    )
  }

  private async load(hosts: readonly DoneHost[]) {
    this.loading = true
    this.readsLeft--
    this.changed()
    await Promise.all(
      hosts.map(async (host) => {
        const floor = this.floorOf(host) as DoneCursor
        const gen = host.base?.gen ?? 0
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          const page = await Promise.race([
            this.read(host.id, floor, DONE_PAGE),
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => reject(new Error('Slow host')), SLOW_MS)
            }),
          ])
          const last = page.tasks.at(-1)
          const next = last && page.remaining !== 0 ? cursorOf(last) : 'end'
          this.landing.push({
            host: host.id,
            ids: page.tasks.map(({ id }) => id),
            read: {
              gen,
              floor: next,
              left: page.remaining,
              counted: next === 'end' ? '' : `${countKey(gen, next)}/${host.size}`,
            },
          })
        } catch {
          this.failed.add(host.id)
        } finally {
          clearTimeout(timer)
        }
      }),
    )
    if (!this.live || !this.landing.length || this.landed()) this.land()
    // One may never land: its host was lost, or it was deleted right after it was read. The page is read again then.
    else
      this.landTimer = setTimeout(() => {
        for (const { host } of this.landing) this.failed.add(host)
        this.landing = []
        this.land()
        this.settle()
      }, LAND_MS)
    this.settle()
  }
}
