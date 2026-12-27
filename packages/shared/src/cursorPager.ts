/**
 * A list from one or several hosts, a step at a time. Each host is read by its own cursor and the pages are merged by
 * time, so Load more always adds the next rows below the last one: a row waits while a host that answers may still
 * hold a newer one.
 */

/** Where a row stands in a list: newest first, and by id where two are of the same moment. */
export interface Place {
  at: number
  id: string
}

/** The place a host has listed down to, and its cursor for what comes after. */
export interface PageEnd extends Place {
  cursor: string
}

export interface CursorPage<T> {
  items: readonly T[]
  /** Null when nothing is after these. */
  next: PageEnd | null
}

/** One host's part of the list: its first page, which the app reads and refreshes itself. */
export interface PagedHost<T> extends CursorPage<T> {
  id: string
  /** Out of reach: its rows stay, and no other host's wait for it. */
  away: boolean
}

/** Rows a press of Load more adds, and what one host is asked for. */
export const PAGER_STEP = 50
/** Pages one press reads of a host at most, so a filter that matches little says so instead of reading on and on. */
const READS = 6
/** Pages a refresh reads again of a host; what lies further down is read again by Load more. */
const REREADS = 20
/** A host that has not answered by then stops holding back the others. */
const SLOW_MS = 45_000

/** Negative when `a` is above `b`. */
export const byPlace = (a: Place, b: Place): number => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

interface Held<T> {
  /** The first page these rows were joined to. */
  first: readonly T[]
  /** Rows below the first page. */
  more: T[]
  end: PageEnd | null
  /** Changes when the first page no longer reaches what was read below it, so a page still on its way is dropped. */
  gen: number
  paged: boolean
}

interface PagerView<T> {
  /** What shows of each host, in the hosts' order. */
  items: Map<string, T[]>
  /** Whether a host in reach has more. */
  more: boolean
}

export class CursorPager<T> {
  private readonly held = new Map<string, Held<T>>()
  /** Rows on screen once Load more was used: a host that joins late takes none of them away. */
  private readonly kept = new Set<string>()
  private readonly errors = new Map<string, string>()
  private readonly listeners = new Set<() => void>()
  private hosts: readonly PagedHost<T>[] = []
  private busy = false
  private version = 0

  constructor(
    private readonly placeOf: (item: T) => Place,
    private readonly read: (host: string, end: PageEnd, limit: number) => Promise<CursorPage<T>>,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  state = () => this.version

  get loading() {
    return this.busy
  }

  /** Why the last press could not read a host, by host; the same press tries again. */
  get failed(): ReadonlyMap<string, string> {
    return this.errors
  }

  /** What shows with the hosts as they are now. */
  view(hosts: readonly PagedHost<T>[]): PagerView<T> {
    this.hosts = hosts
    for (const host of hosts) this.join(host)
    return this.pick()
  }

  /** The next step. A press while one is read counts once. */
  more = async (): Promise<void> => {
    if (this.busy) return
    this.busy = true
    this.errors.clear()
    this.changed()
    const before = this.shown()
    for (const { key } of before) this.kept.add(key)
    const landed = new Map<string, Landed<T>>()
    try {
      for (let round = 0; round < READS; round++) {
        const wanted = this.wanted(landed, before.length + PAGER_STEP)
        if (!wanted.length) break
        await Promise.all(wanted.map((host) => this.readOn(host, landed)))
      }
    } finally {
      // Together, so no host's older rows show before the page they come after.
      for (const [host, pages] of landed) {
        const held = this.held.get(host)
        if (held?.gen === pages.gen) this.held.set(host, this.joined(held, pages))
      }
      for (const { key } of this.shown()) this.kept.add(key)
      this.busy = false
      this.changed()
    }
  }

  /**
   * Reads again what Load more had reached, after the first pages in `hosts` were refreshed, so a row that has left
   * the list goes. The rows stay on screen until the new ones replace them.
   */
  async refresh(hosts: readonly PagedHost<T>[]): Promise<void> {
    this.view(hosts)
    await Promise.all(
      hosts.map(async (host) => {
        const held = this.held.get(host.id)
        if (!held?.paged || host.away || !host.next) return
        const rows: T[] = []
        let end: PageEnd | null = host.next
        try {
          for (let page = 0; page < REREADS && end && (!held.end || byPlace(end, held.end) < 0); page++) {
            const next: CursorPage<T> = await this.read(host.id, end, PAGER_STEP * 2)
            rows.push(...next.items)
            end = next.next
          }
        } catch {
          // What was read before stays; the first page says when the host cannot be read.
          return
        }
        const now = this.held.get(host.id)
        if (now?.gen !== held.gen || now.first !== held.first || this.busy) return
        this.held.set(host.id, { ...now, more: rows, end })
        this.kept.clear()
        this.changed()
      }),
    )
  }

  private changed() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  /** Joins a host's first page, as it is now, to the rows read below it. */
  private join({ id, items, next }: PagedHost<T>) {
    const held = this.held.get(id)
    if (held?.first === items && (held.paged || held.end?.cursor === next?.cursor)) return
    const top = held?.first[0]
    // The rows below join up only while the first page still reaches where the last one began.
    const reaches = held?.paged && next && top && byPlace(this.placeOf(top), next) <= 0
    if (!reaches) {
      const gen = held ? held.gen + (held.paged ? 1 : 0) : 0
      this.held.set(id, { first: items, more: [], end: next, gen, paged: false })
      return
    }
    const listed = new Set(items.map((item) => this.placeOf(item).id))
    const more = [...held.first, ...held.more].filter((item) => {
      const place = this.placeOf(item)
      return byPlace(place, next) > 0 && !listed.has(place.id) && (!held.end || byPlace(place, held.end) <= 0)
    })
    const further = held.end && byPlace(next, held.end) > 0 ? next : held.end
    this.held.set(id, { ...held, first: items, more, end: further })
  }

  private joined(held: Held<T>, { pages }: Landed<T>): Held<T> {
    return {
      ...held,
      more: [...held.more, ...pages.flatMap((page) => page.items)],
      end: pages.at(-1)!.next,
      paged: true,
    }
  }

  private async readOn(host: string, landed: Map<string, Landed<T>>) {
    const held = this.held.get(host)!
    const before = landed.get(host) ?? { gen: held.gen, pages: [] }
    const end = before.pages.length ? before.pages.at(-1)!.next : held.end
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const page = await Promise.race([
        this.read(host, end!, PAGER_STEP),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('The host took too long to answer.')), SLOW_MS)
        }),
      ])
      landed.set(host, { ...before, pages: [...before.pages, page] })
    } catch (error) {
      this.errors.set(host, error instanceof Error ? error.message : String(error))
    } finally {
      clearTimeout(timer)
    }
  }

  /** The hosts as they would be with what has been read and not shown yet. */
  private with(landed: ReadonlyMap<string, Landed<T>>) {
    return this.hosts.flatMap((host) => {
      const held = this.held.get(host.id)
      const pages = landed.get(host.id)
      return held ? [{ host, held: pages?.gen === held.gen ? this.joined(held, pages) : held }] : []
    })
  }

  private rows(entries: ReturnType<CursorPager<T>['with']>) {
    const blocking = entries.filter(({ host, held }) => held.end && !host.away && !this.errors.has(host.id))
    const edge = blocking.map(({ held }) => held.end!).sort(byPlace)[0]
    const known = entries.flatMap(({ host, held }) => {
      const seen = new Set<string>()
      return [...held.first, ...held.more].flatMap((item) => {
        const place = this.placeOf(item)
        if (seen.has(place.id) || (held.end && byPlace(place, held.end) > 0)) return []
        seen.add(place.id)
        return [{ host: host.id, item, place, key: `${host.id}\n${place.id}` }]
      })
    })
    return { blocking, known, ready: known.filter(({ place }) => !edge || byPlace(place, edge) <= 0) }
  }

  private shown() {
    const { known, ready } = this.rows(this.with(new Map()))
    const listed = new Set(ready)
    return known
      .filter((row) => listed.has(row) || this.kept.has(row.key))
      .sort((a, b) => byPlace(a.place, b.place))
  }

  /** Hosts to read before `count` rows show: those that may hold a newer one than the last row wanted. */
  private wanted(landed: ReadonlyMap<string, Landed<T>>, count: number): string[] {
    const { blocking, known, ready } = this.rows(this.with(landed))
    // A row two hosts have shows once.
    const distinct = (rows: typeof known) => [...new Map(rows.map((row) => [row.place.id, row])).values()]
    if (distinct(ready).length >= count) return []
    const target = distinct(known).sort((a, b) => byPlace(a.place, b.place))[count - 1]
    return blocking.filter(({ held }) => !target || byPlace(held.end!, target.place) < 0).map(({ host }) => host.id)
  }

  private pick(): PagerView<T> {
    const items = new Map<string, T[]>(this.hosts.map((host) => [host.id, []]))
    for (const { host, item } of this.shown()) items.get(host)!.push(item)
    return { items, more: this.hosts.some((host) => !host.away && !!this.held.get(host.id)?.end) }
  }
}

interface Landed<T> {
  gen: number
  pages: CursorPage<T>[]
}
