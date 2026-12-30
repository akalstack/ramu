import {
  DESK_WAIT_MS,
  MERGE_MS,
  SECOND_TRY_MS,
  noticeEvent,
  noticePlace,
  notifies,
  quietUntil,
  reachChannel,
  secondTryPlace,
  type NoticeEvent,
  type NoticeKind,
  type NoticeOrigin,
  type NoticePlace,
  type NotificationPreferences,
  type ReachMeOn,
} from '@ramu/shared/chat/noticeRouting'

/** One event worth telling the person about, as the host hands it to the router. */
export interface RoutedNotice {
  /** Stable for the event itself (`agent:<session>:done:<at>`), so seeing it again sends nothing. */
  id: string
  kind: NoticeKind
  /** The switch it follows when `kind` alone does not say; `device` (a device pairing) has none and always goes. */
  event?: NoticeEvent | 'device'
  /** What a push stands for, so it clears once that is dealt with (`agent:<session>`, a question, a notice id). */
  key?: string
  taskId?: string
  /** `taskId` is one of the person's chats, so a merged line calls it one. */
  chat?: boolean
  title?: string
  body: string
  /** What a single push about it carries for the phone to open. */
  data: Record<string, unknown>
  /** The person has the app or this thread in front of them right now, and the app shows its own banner. */
  present: boolean
  /** An approval or question that stops a thread, sent once more when left unanswered for an hour. */
  blocker?: boolean
  origin?: NoticeOrigin
  /** Never merged with others: its own words and destination would be lost in a count of threads. */
  alone?: boolean
  /** A time the person chose (a reminder's): it goes out then, even inside quiet hours. */
  chosenAt?: number
}

/** Whose phones a push goes to when not all: the person's own, or the viewers', who are other people. */
export type NoticeAudience = 'own' | 'viewers'

export interface NoticeRouterHost {
  preferences(): NotificationPreferences
  /** One push to the phone; several notices arrive merged into one. Rejects when it reached none of them. */
  push(notices: RoutedNotice[], audience?: NoticeAudience): Promise<void>
  /** One message to the owner's direct messages on a linked channel; rejects when the channel cannot take it now. */
  toChannel?(channelId: string, notices: RoutedNotice[]): Promise<void>
  /** A linked channel with an owner, where a blocker first pushed to the phone gets its second try. */
  channel?(): string | null
  /**
   * Whether this host is the first of the person's linked hosts to see this event, so it is the one to tell them.
   * Without it, this host is the only one.
   */
  claim?(id: string): Promise<boolean>
  /**
   * Asks the connected desktops which of these notices they showed to someone at that computer. False when there is
   * none to ask; otherwise `told` is called once, soon.
   */
  askDesk?(ids: string[], told: (shown: ReadonlySet<string>) => void): boolean
  /** Whether a viewer's phone gets pushes too. Nobody at the owner's computer saw a banner for that person. */
  viewers?(): boolean
  /** Event ids already handled, kept through a restart. */
  remembered(): string[]
  remember(ids: string[]): void
  /** Notices that wait to go out, kept through a restart. */
  waiting?(): Outgoing[]
  wait?(entries: Outgoing[]): void
  now?: () => number
}

/** Far more events than arrive between two restarts' worth of replays. */
const REMEMBERED = 500
/** How long a send that failed waits for another try. */
const RETRY_MS = 60_000
/** The most kept for a push service that stays out of reach; the oldest make room. */
const MAX_FAILED = 200
/** The most a service that is stopping waits for its last notices to go. */
const STOP_MS = 3_000

/** A notice on its way, and the place it goes. */
export interface Outgoing {
  notice: RoutedNotice
  on: ReachMeOn
  /** Every phone when absent. */
  to?: NoticeAudience
  /** Desktops had their say about it, or have none: they are not asked again. */
  asked?: true
}

/** Notices to one audience: what waits to go together, and when the last went. */
interface Lane {
  batch: Outgoing[]
  timer?: ReturnType<typeof setTimeout>
  last: number
}

/**
 * Sends each event once, to one place, from the first of the person's linked hosts to see it: nothing while the person
 * is in the app (it shows its own banner) or when the request came from a channel conversation (the answer there is the
 * notice), otherwise Reach me on, the phone or a linked channel. One a desktop showed to a person at that computer waits
 * there first, and goes out only when it was neither dealt with nor seen by then, or as soon as nobody is there.
 * Notices within two minutes of the last one arrive together, quiet hours hold them, an event the person switched off
 * goes nowhere, and a blocker left unanswered for an hour is sent once more, to the other place. Whatever waits is kept
 * through a restart, which sends it.
 */
export class NoticeRouter {
  private readonly seen: Set<string>
  private readonly lanes: Record<'own' | 'viewers', Lane> = {
    own: { batch: [], last: -Infinity },
    viewers: { batch: [], last: -Infinity },
  }
  private held: Outgoing[] = []
  private heldTimer: ReturnType<typeof setTimeout> | undefined
  /** Desktops are being asked whether they showed these. */
  private readonly asking = new Set<Outgoing>()
  /** Shown on a computer someone is using. */
  private readonly atDesk = new Set<Outgoing>()
  private readonly retries = new Map<
    string,
    { notice: RoutedNotice; first: NoticePlace; timer: ReturnType<typeof setTimeout> }
  >()
  /** Everything not sent yet, wherever it waits, as kept through a restart. */
  private readonly waiting = new Set<Outgoing>()
  private readonly sending = new Set<Promise<void>>()
  private stopping = false

  constructor(private readonly host: NoticeRouterHost) {
    this.seen = new Set(host.remembered())
  }

  private now() {
    return this.host.now?.() ?? Date.now()
  }

  /** Resolves once the notice is routed; another linked host that saw the event first leaves nothing to do here. */
  notify(notice: RoutedNotice): Promise<void> | void {
    if (this.seen.has(notice.id)) return
    this.seen.add(notice.id)
    while (this.seen.size > REMEMBERED) this.seen.delete(this.seen.values().next().value!)
    this.host.remember([...this.seen])
    const claimed = this.host.claim?.(notice.id)
    if (!claimed) return this.route(notice)
    return claimed.then(
      (first) => {
        if (first) this.route(notice)
      },
      () => this.route(notice),
    )
  }

  /** Sends what waited when the service last ended: no desktop can say any more whether the person saw it. */
  resume(): void {
    const entries = (this.host.waiting?.() ?? []).map((entry): Outgoing => ({ ...entry, asked: true }))
    if (!entries.length) return
    this.keep(entries)
    this.unlessQuiet(entries, (open) => this.send(open))
  }

  /**
   * The service is stopping, and with it the desktops' connections: what waits for a computer or to be merged goes now.
   * What does not make it is sent by `resume`.
   */
  async stop(): Promise<void> {
    this.stopping = true
    const left = [...this.asking, ...this.atDesk]
    for (const entry of left) this.leaveDesk(entry)
    const merging = Object.values(this.lanes).flatMap((lane) => {
      clearTimeout(lane.timer)
      return lane.batch.splice(0)
    })
    this.unlessQuiet([...merging, ...left], (open) => this.send(open))
    await Promise.race([Promise.all(this.sending), new Promise((resolve) => this.timer(STOP_MS, () => resolve(null)))])
  }

  private route(notice: RoutedNotice) {
    if (!this.wanted(notice)) return
    const preferences = this.host.preferences()
    const place = noticePlace({ present: notice.present, origin: notice.origin, reachMeOn: preferences.reachMeOn })
    if (notice.blocker) this.retryLater(notice, place)
    // The app in front, or the conversation the request came from, shows it there.
    if (place.kind !== 'reach') return
    this.toPlace([{ notice, on: place.on }])
  }

  private wanted(notice: RoutedNotice) {
    const event = notice.event ?? noticeEvent(notice.kind)
    return event === 'device' || notifies(this.host.preferences(), event)
  }

  /** Something was dealt with on some device: what is waiting to be sent or tried again about it is over. */
  settle(matches: (key: string, taskId: string) => boolean): void {
    const over = (notice: RoutedNotice) => !!notice.key && matches(notice.key, notice.taskId ?? '')
    this.drop([...this.waiting].filter((entry) => over(entry.notice)))
    for (const [id, retry] of this.retries)
      if (over(retry.notice)) {
        clearTimeout(retry.timer)
        this.retries.delete(id)
      }
  }

  /** The person looks at these threads on one of their devices, so what waits at their computer about one was seen. */
  viewed(sessionIds: readonly string[]): void {
    if (!sessionIds.length) return
    this.seenAtDesk(({ data }) => typeof data.sessionId === 'string' && sessionIds.includes(data.sessionId))
  }

  /** The person opened these from their banners. */
  opened(ids: readonly string[]): void {
    this.seenAtDesk(({ id }) => ids.includes(id))
  }

  /** The computer that showed these is no longer in use, or out of reach: the phone hears now. */
  left(ids: readonly string[]): void {
    const entries = [...this.atDesk].filter(({ notice }) => ids.includes(notice.id))
    this.endWait(entries)
  }

  /** A blocker seen but not answered keeps its second try. */
  private seenAtDesk(matches: (notice: RoutedNotice) => boolean) {
    const seen = [...this.asking, ...this.atDesk].filter(({ notice }) => matches(notice))
    for (const { notice } of seen) this.firstPlace(notice, { kind: 'in-app' })
    this.drop(seen)
  }

  private keep(entries: Outgoing[]) {
    if (!entries.length) return
    for (const entry of entries) this.waiting.add(entry)
    this.host.wait?.([...this.waiting])
  }

  private forget(entries: Outgoing[]) {
    if (entries.filter((entry) => this.waiting.delete(entry)).length) this.host.wait?.([...this.waiting])
  }

  /** Nothing about these goes out any more, wherever they wait. */
  private drop(entries: Outgoing[]) {
    if (!entries.length) return
    const over = new Set(entries)
    for (const entry of over) {
      this.asking.delete(entry)
      this.atDesk.delete(entry)
    }
    for (const lane of Object.values(this.lanes)) lane.batch = lane.batch.filter((entry) => !over.has(entry))
    this.held = this.held.filter((entry) => !over.has(entry))
    this.forget(entries)
  }

  private toPlace(entries: Outgoing[]) {
    this.unlessQuiet(entries, (open) => this.askFirst(open, (rest) => this.merge(rest)))
  }

  /** Quiet hours hold what they cover; the rest goes on. */
  private unlessQuiet(entries: Outgoing[], go: (open: Outgoing[]) => void) {
    const now = this.now()
    const { quietHours } = this.host.preferences()
    const open: Outgoing[] = []
    for (const entry of entries) {
      const until = quietUntil(quietHours, now, entry.notice.chosenAt)
      if (until === null) {
        open.push(entry)
        continue
      }
      this.keep([entry])
      this.held.push(entry)
      clearTimeout(this.heldTimer)
      this.heldTimer = this.timer(until - now, () => this.release())
    }
    if (open.length) go(open)
  }

  /** What no desktop showed to somebody there goes on at once; what one did waits for the person to deal with it. */
  private askFirst(entries: Outgoing[], go: (rest: Outgoing[]) => void) {
    // A reminder is due on every device at the time the person set, and a device asking to pair may be somebody else's.
    const ask = entries.filter(
      ({ asked, notice }) => !asked && notice.chosenAt === undefined && notice.event !== 'device',
    )
    const answered = (shown: ReadonlySet<string>) => {
      // One dealt with meanwhile left `asking`, and the service stopping sent the others.
      const open = ask.filter((entry) => this.asking.delete(entry))
      this.waitAtDesk(open.filter(({ notice }) => shown.has(notice.id)))
      const rest = open.filter(({ notice }) => !shown.has(notice.id))
      for (const entry of rest) entry.asked = true
      if (rest.length) go(rest)
    }
    for (const entry of ask) this.asking.add(entry)
    if (
      !ask.length ||
      !this.host.askDesk?.(
        ask.map(({ notice }) => notice.id),
        answered,
      )
    ) {
      for (const entry of ask) this.asking.delete(entry)
      return go(entries)
    }
    this.keep(ask)
    const others = entries.filter((entry) => !ask.includes(entry))
    if (others.length) go(others)
  }

  private waitAtDesk(entries: Outgoing[]) {
    if (!entries.length) return
    // A viewer is somebody else, who saw no banner.
    const split = !!this.host.viewers?.()
    const viewers: Outgoing[] = []
    for (const entry of entries) {
      if (split && !reachChannel(entry.on)) {
        viewers.push({ ...entry, to: 'viewers', asked: true })
        entry.to = 'own'
      }
      this.firstPlace(entry.notice, { kind: 'in-app' })
      this.atDesk.add(entry)
    }
    // Together, so what was shown as one also goes out as one.
    this.timer(DESK_WAIT_MS, () => this.endWait(entries.filter((entry) => this.atDesk.has(entry))))
    this.keep(entries)
    if (viewers.length) this.merge(viewers)
  }

  private endWait(entries: Outgoing[]) {
    for (const entry of entries) this.leaveDesk(entry)
    this.toPlace(entries)
  }

  private leaveDesk(entry: Outgoing) {
    this.asking.delete(entry)
    this.atDesk.delete(entry)
    entry.asked = true
    this.firstPlace(entry.notice, { kind: 'reach', on: entry.on })
  }

  private merge(entries: Outgoing[]) {
    const now = this.now()
    const alone = entries.filter(({ notice }) => notice.alone)
    if (alone.length) this.send(alone)
    for (const name of ['own', 'viewers'] as const) {
      const lane = this.lanes[name]
      const own = entries.filter((entry) => !entry.notice.alone && laneOf(entry) === name)
      if (!own.length) continue
      if (lane.batch.length || now - lane.last < MERGE_MS)
        this.batch(lane, own, Math.max(0, lane.last + MERGE_MS - now))
      else this.send(own)
    }
  }

  private batch(lane: Lane, entries: Outgoing[], ms: number) {
    this.keep(entries)
    lane.batch.push(...entries)
    lane.timer ??= this.timer(ms, () => {
      lane.timer = undefined
      this.send(lane.batch.splice(0))
    })
  }

  /** Quiet hours ended: what they held goes out as one. */
  private release() {
    this.heldTimer = undefined
    const now = this.now()
    const until = quietUntil(this.host.preferences().quietHours, now)
    // The hours were moved meanwhile and still cover now.
    if (until !== null) {
      this.heldTimer = this.timer(until - now, () => this.release())
      return
    }
    this.askFirst(this.held.splice(0), (rest) => this.send(rest))
  }

  /** Each place gets its notices as one message; a channel that cannot take them now leaves them to the phone. */
  private send(waited: Outgoing[]) {
    // One switched off while it waited (merging, quiet hours, a second try) does not go either.
    const entries = waited.filter(({ notice }) => this.wanted(notice))
    this.forget(waited.filter((entry) => !entries.includes(entry)))
    if (!entries.length) return
    for (const entry of entries) this.lanes[laneOf(entry)].last = this.now()
    const together = new Map<string, Outgoing[]>()
    const single: Outgoing[][] = []
    for (const entry of entries) {
      const place = `${entry.on}\n${entry.to ?? ''}`
      if (entry.notice.alone) single.push([entry])
      else together.set(place, [...(together.get(place) ?? []), entry])
    }
    for (const group of [...together.values(), ...single]) this.sendGroup(group)
  }

  private sendGroup(entries: Outgoing[]) {
    const { on, to } = entries[0]!
    const notices = entries.map(({ notice }) => notice)
    const push = () => (to ? this.host.push(notices, to) : this.host.push(notices))
    const channel = reachChannel(on)
    const sent = channel && this.host.toChannel ? this.host.toChannel(channel, notices).catch(push) : push()
    this.keep(entries)
    const done = sent.then(
      () => this.forget(entries),
      () => this.again(entries),
    )
    this.sending.add(done)
    void done.finally(() => this.sending.delete(done))
  }

  /** Nobody got it, such as while this computer was going to sleep: it is tried again with what else waits. */
  private again(entries: Outgoing[]) {
    // Kept for the next start.
    if (this.stopping) return
    // Dealt with while it was being sent.
    const open = entries.filter((entry) => this.waiting.has(entry))
    for (const name of ['own', 'viewers'] as const) {
      const lane = this.lanes[name]
      const own = open.filter((entry) => laneOf(entry) === name)
      if (own.length) this.batch(lane, own, RETRY_MS)
      this.drop(lane.batch.slice(0, -MAX_FAILED))
    }
  }

  private retryLater(notice: RoutedNotice, first: NoticePlace) {
    const key = notice.key ?? notice.id
    clearTimeout(this.retries.get(key)?.timer)
    const timer = this.timer(SECOND_TRY_MS, () => {
      const { first } = this.retries.get(key)!
      this.retries.delete(key)
      const next = secondTryPlace(first, this.host.preferences().reachMeOn, this.host.channel?.() ?? null)
      if (next?.kind === 'reach') this.toPlace([{ notice, on: next.on, asked: true }])
    })
    this.retries.set(key, { notice, first, timer })
  }

  /** Where the person first heard of a blocker, which its second try avoids. */
  private firstPlace(notice: RoutedNotice, first: NoticePlace) {
    const retry = this.retries.get(notice.key ?? notice.id)
    if (retry?.notice.id === notice.id) retry.first = first
  }

  private timer(ms: number, run: () => void) {
    const timer = setTimeout(run, ms)
    timer.unref?.()
    return timer
  }
}

const laneOf = ({ to }: Outgoing) => (to === 'viewers' ? 'viewers' : 'own')
