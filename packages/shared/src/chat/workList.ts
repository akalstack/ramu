import type { ArtifactInfo } from '../artifacts'
import type { RamuMethods } from '../api'
import { byPlace, CursorPager, type CursorPage, type Place } from '../cursorPager'
import { matchesWords, searchWords } from '../listView'
import type { Task } from '../types/workspace'
import { isUnknownMethodError } from './bulkModelChange'
import { FILES_THREADS, workArtifacts } from './workContents'
import {
  artifactPlace,
  listWorkPulls,
  pullPlace,
  type LinkedPull,
  type WorkArtifactFilter,
  type WorkArtifactPage,
  type WorkArtifactValues,
  type WorkPull,
  type WorkPullCounts,
  type WorkPullFilter,
  type WorkPullValues,
  type WorkScope,
} from './workPages'

/** What the first read of each host asks for. */
const FIRST = 100

export type WorkCall = <M extends 'work.pullRequests' | 'work.artifacts' | 'agent.files' | 'artifacts.list'>(
  host: string,
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<ReturnType<RamuMethods[M]>>

/** A pull request of a thread the device holds, for before the host answers or when it cannot. */
export type HeldPull = LinkedPull & WorkPull

interface WorkPage<T, V> extends CursorPage<T> {
  total: number
  values: V
  counts?: WorkPullCounts
}

/** One host whose threads the list is about. */
export interface WorkHost<H = never> {
  id: string
  scope: WorkScope
  online: boolean
  /** What the device itself knows, shown until the host answers. */
  held: readonly H[]
}

interface WorkSource<T, F, V, H> {
  placeOf: (item: T) => Place
  page: (host: WorkHost<H>, filter: F, cursor: string | null, limit: number) => Promise<WorkPage<T, V>>
  /** What of the held ones a filter leaves. */
  heldPage: (held: readonly H[], filter: F) => WorkPage<T, V>
  valuesOf: (hosts: V[]) => V
}

export interface WorkView<T, V> {
  rows: (T & { host: string })[]
  /** How many there are without the search and filters, as far as is known. */
  total: number
  values: V
  /** How many the filter leaves on every host, a pull request two of them link counted on each; null while one does not say. */
  counts: WorkPullCounts | null
  more: boolean
  loading: boolean
  /** Whether a host in reach has not answered yet, so no rows may still mean some are coming. */
  waiting: boolean
  /** Why the last read failed; Load more, or `read` when nothing more is known, tries again. */
  error: string | null
}

/** The pull requests of the threads a device holds, one entry for each link. */
export const heldPulls = (
  threads: readonly Pick<Task, 'id' | 'title' | 'pullRequest' | 'doneAt' | 'lastActiveAt'>[],
): HeldPull[] =>
  threads.flatMap(({ id, title, pullRequest: own, doneAt, lastActiveAt }) =>
    own
      ? [own, ...(own.others ?? [])].map((pullRequest) => ({
          pullRequest,
          url: pullRequest.url,
          number: pullRequest.number,
          title: pullRequest.title,
          state: pullRequest.state,
          checks: pullRequest.checks,
          updatedAt: doneAt ?? lastActiveAt,
          threadId: id,
          threadTitle: title,
        }))
      : [],
  )

/**
 * What a project's threads made, on every host that runs some of them: each host's first page, and the next ones merged
 * by `CursorPager`. Until a host answers, and with one too old to, the rows are what the device holds.
 */
export class WorkList<T extends object, F extends object, V, H = never> {
  private pager = this.newPager()
  private hosts: readonly WorkHost<H>[] = []
  private filter = {} as F
  private filterKey = '{}'
  private readonly pages = new Map<string, WorkPage<T, V>>()
  /** What each host last said of the whole list, which a new filter leaves as it was. */
  private readonly whole = new Map<string, Pick<WorkPage<T, V>, 'total' | 'values'>>()
  private readonly local = new Map<string, { held: readonly H[]; filter: string; page: WorkPage<T, V> }>()
  private readonly failed = new Map<string, string>()
  /** The hosts that answered for this filter, one too old to know the question among them. */
  private readonly answered = new Set<string>()
  /** The rows last shown, which stay until a new search has its own. */
  private last: WorkView<T, V>['rows'] = []
  private readonly listeners = new Set<() => void>()
  private version = 0
  private reads = 0

  constructor(private readonly source: WorkSource<T, F, V, H>) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  state = () => this.version

  /** What shows for these hosts and this filter now; `read` asks the hosts for it. */
  view(hosts: readonly WorkHost<H>[], filter: F): WorkView<T, V> {
    const key = JSON.stringify(filter)
    if (key !== this.filterKey) {
      this.filterKey = key
      this.filter = filter
      this.pages.clear()
      this.failed.clear()
      this.answered.clear()
      this.reads++
      this.pager = this.newPager()
    }
    this.hosts = hosts
    const { placeOf, valuesOf } = this.source
    const { items, more } = this.pager.view(hosts.map(this.firstOf))
    const rows = hosts
      .flatMap(({ id }) => (items.get(id) ?? []).map((item) => ({ item, host: id, place: placeOf(item) })))
      .sort((a, b) => byPlace(a.place, b.place))
    const seen = new Set<string>()
    const known = hosts.map((host) => this.whole.get(host.id) ?? this.heldPage(host))
    const once = rows.flatMap(({ item, host, place: { id } }) =>
      seen.has(id) || !seen.add(id) ? [] : [{ ...item, host }],
    )
    const waiting = hosts.some(({ id, online }) => online && !this.answered.has(id))
    if (once.length || !waiting) this.last = once
    return {
      rows: this.last,
      waiting,
      total: known.reduce((sum, { total }) => sum + total, 0),
      values: valuesOf(known.map(({ values }) => values)),
      counts: this.counted(hosts),
      more,
      loading: this.pager.loading,
      error: [...this.pager.failed.values(), ...this.failed.values()][0] ?? null,
    }
  }

  /** The same list for a search of its own, which leaves this one as it is. */
  another = () => new WorkList<T, F, V, H>(this.source)

  private counted(hosts: readonly WorkHost<H>[]): WorkPullCounts | null {
    const sum = { open: 0, done: 0 }
    for (const host of hosts) {
      const { counts } = this.pages.get(host.id) ?? this.heldPage(host)
      if (!counts) return null
      sum.open += counts.open
      sum.done += counts.done
    }
    return sum
  }

  /** How many these hosts hold without the search and filters, as far as is known; they are what `read` asks from now on. */
  count(hosts: readonly WorkHost<H>[]): number {
    this.hosts = hosts
    return hosts.reduce((sum, host) => sum + (this.whole.get(host.id) ?? this.heldPage(host)).total, 0)
  }

  /** Reads the hosts in reach again, as far down as the list had been read. */
  read = async (): Promise<void> => {
    const asked = ++this.reads
    const { filter } = this
    await Promise.all(
      this.hosts.map(async (host) => {
        if (!host.online) return
        try {
          const page = await this.source.page(host, filter, null, FIRST)
          if (asked !== this.reads) return
          this.pages.set(host.id, page)
          this.whole.set(host.id, { total: page.total, values: page.values })
          this.answered.add(host.id)
          this.failed.delete(host.id)
        } catch (error) {
          if (asked !== this.reads) return
          this.answered.add(host.id)
          if (isUnknownMethodError(error)) return
          this.failed.set(host.id, error instanceof Error ? error.message : String(error))
        }
      }),
    )
    if (asked !== this.reads) return
    this.changed()
    await this.pager.refresh(this.hosts.map(this.firstOf))
  }

  more = () => this.pager.more()

  private newPager(): CursorPager<T> {
    const pager = new CursorPager<T>(
      (item) => this.source.placeOf(item),
      (id, end, limit) =>
        this.source.page(
          this.hosts.find((host) => host.id === id)!,
          this.filter,
          end.cursor,
          limit,
        ),
    )
    pager.subscribe(() => this.changed())
    return pager
  }

  private changed() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  private heldPage({ id, held }: WorkHost<H>): WorkPage<T, V> {
    const kept = this.local.get(id)
    if (kept?.held === held && kept.filter === this.filterKey) return kept.page
    const page = this.source.heldPage(held, this.filter)
    this.local.set(id, { held, filter: this.filterKey, page })
    return page
  }

  private readonly firstOf = (host: WorkHost<H>) => {
    const { items, next } = this.pages.get(host.id) ?? this.heldPage(host)
    return { id: host.id, away: !host.online, items, next }
  }
}

const union = <T>(lists: readonly (readonly T[])[]): T[] => [...new Set(lists.flat())]

/** The pull requests of a project's threads. */
export const workPullList = (call: WorkCall) =>
  new WorkList<WorkPull, WorkPullFilter, WorkPullValues, HeldPull>({
    placeOf: ({ pullRequest: { url, state }, updatedAt }) => pullPlace({ url, state, updatedAt }),
    page: ({ id, scope }, filter, cursor, limit) => call(id, 'work.pullRequests', scope, filter, cursor, limit),
    heldPage: (held, filter) => {
      const { listed, ...rest } = listWorkPulls(held, filter)
      return { items: listed, next: null, ...rest }
    },
    valuesOf: (hosts) => ({
      states: union(hosts.map(({ states }) => states)),
      checks: union(hosts.map(({ checks }) => checks)),
      repositories: union(hosts.map(({ repositories }) => repositories)).sort(),
    }),
  })

/** What the device knows of a host's threads, all that an older host can be asked about. */
export interface HeldThreads {
  threads: readonly string[]
  /** Conversations known without asking, and the thread of each: a host before 1.1.0 names none. */
  sessions: Readonly<Record<string, string>>
}

/** The artifacts of a project's threads. */
export const workArtifactList = (call: WorkCall, heldOf: (host: string) => HeldThreads) =>
  new WorkList<ArtifactInfo, WorkArtifactFilter, WorkArtifactValues>({
    placeOf: artifactPlace,
    page: async ({ id, scope }, filter, cursor, limit): Promise<WorkArtifactPage> => {
      try {
        return await call(id, 'work.artifacts', scope, filter, cursor, limit)
      } catch (error) {
        if (!isUnknownMethodError(error)) throw error
        const held = heldOf(id)
        const [files, all] = await Promise.all([
          call(id, 'agent.files', held.threads.slice(0, FILES_THREADS)).catch((error: unknown) => {
            if (!isUnknownMethodError(error)) throw error
            return null
          }),
          call(id, 'artifacts.list'),
        ])
        const made = workArtifacts(all, { ...files?.sessions, ...held.sessions })
        const words = searchWords(filter.query ?? '')
        const pinned = made.filter((artifact) => artifact.pinned).length
        return {
          items: made
            .filter(
              (artifact) =>
                (!filter.pinned || artifact.pinned) &&
                (!filter.kind || artifact.kind === filter.kind) &&
                matchesWords(artifact.title, words),
            )
            .sort((a, b) => byPlace(artifactPlace(a), artifactPlace(b))),
          next: null,
          total: made.length,
          values: { pinned: pinned > 0 && pinned < made.length, kinds: union([made.map(({ kind }) => kind)]) },
        }
      }
    },
    heldPage: () => ({ items: [], next: null, total: 0, values: { pinned: false, kinds: [] } }),
    valuesOf: (hosts) => ({
      pinned: hosts.some(({ pinned }) => pinned),
      kinds: union(hosts.map(({ kinds }) => kinds)),
    }),
  })
