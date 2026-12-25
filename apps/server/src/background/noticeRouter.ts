import {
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

export interface NoticeRouterHost {
  preferences(): NotificationPreferences
  /** One push to the phone; several notices arrive merged into one. */
  push(notices: RoutedNotice[]): Promise<void>
  /** One message to the owner's direct messages on a linked channel; rejects when the channel cannot take it now. */
  toChannel?(channelId: string, notices: RoutedNotice[]): Promise<void>
  /** A linked channel with an owner, where a blocker first pushed to the phone gets its second try. */
  channel?(): string | null
  /**
   * Whether this host is the first of the person's linked hosts to see this event, so it is the one to tell them.
   * Without it, this host is the only one.
   */
  claim?(id: string): Promise<boolean>
  /** Event ids already handled, kept through a restart. */
  remembered(): string[]
  remember(ids: string[]): void
  now?: () => number
}

/** Far more events than arrive between two restarts' worth of replays. */
const REMEMBERED = 500

/** A notice on its way, and the place it goes. */
interface Outgoing {
  notice: RoutedNotice
  on: ReachMeOn
}

/**
 * Sends each event once, to one place, from the first of the person's linked hosts to see it: nothing while the person
 * is in the app (it shows its own banner) or when the request came from a channel conversation (the answer there is the
 * notice), otherwise Reach me on, the phone or a linked channel. Notices within two minutes of the last one arrive
 * together, quiet hours hold them, an event the person switched off goes nowhere, and a blocker left unanswered for an
 * hour is sent once more, to the other place.
 */
export class NoticeRouter {
  private readonly seen: Set<string>
  private batch: Outgoing[] = []
  private batchTimer: ReturnType<typeof setTimeout> | undefined
  private lastPush = -Infinity
  private held: Outgoing[] = []
  private heldTimer: ReturnType<typeof setTimeout> | undefined
  private readonly retries = new Map<string, { notice: RoutedNotice; timer: ReturnType<typeof setTimeout> }>()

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

  private route(notice: RoutedNotice) {
    if (!this.wanted(notice)) return
    const preferences = this.host.preferences()
    const place = noticePlace({ present: notice.present, origin: notice.origin, reachMeOn: preferences.reachMeOn })
    if (notice.blocker) this.retryLater(notice, place)
    // The app in front, or the conversation the request came from, shows it there.
    if (place.kind !== 'reach') return
    this.toPlace({ notice, on: place.on })
  }

  private wanted(notice: RoutedNotice) {
    const event = notice.event ?? noticeEvent(notice.kind)
    return event === 'device' || notifies(this.host.preferences(), event)
  }

  /** Something was dealt with on some device: what is waiting to be sent or tried again about it is over. */
  settle(matches: (key: string, taskId: string) => boolean): void {
    const over = (notice: RoutedNotice) => !!notice.key && matches(notice.key, notice.taskId ?? '')
    this.batch = this.batch.filter((entry) => !over(entry.notice))
    this.held = this.held.filter((entry) => !over(entry.notice))
    for (const [id, retry] of this.retries)
      if (over(retry.notice)) {
        clearTimeout(retry.timer)
        this.retries.delete(id)
      }
  }

  private toPlace(entry: Outgoing) {
    const now = this.now()
    const until = quietUntil(this.host.preferences().quietHours, now, entry.notice.chosenAt)
    if (until !== null) {
      this.held.push(entry)
      clearTimeout(this.heldTimer)
      this.heldTimer = this.timer(until - now, () => this.release())
      return
    }
    if (!entry.notice.alone && (this.batch.length || now - this.lastPush < MERGE_MS)) {
      this.batch.push(entry)
      this.batchTimer ??= this.timer(Math.max(0, this.lastPush + MERGE_MS - now), () => {
        this.batchTimer = undefined
        const batch = this.batch
        this.batch = []
        this.send(batch)
      })
      return
    }
    this.send([entry])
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
    const held = this.held
    this.held = []
    this.send(held)
  }

  /** Each place gets its notices as one message; a channel that cannot take them now leaves them to the phone. */
  private send(waited: Outgoing[]) {
    // One switched off while it waited (merging, quiet hours, a second try) does not go either.
    const entries = waited.filter(({ notice }) => this.wanted(notice))
    if (!entries.length) return
    this.lastPush = this.now()
    const places = new Map<ReachMeOn, RoutedNotice[]>()
    const single: [ReachMeOn, RoutedNotice[]][] = []
    for (const { notice, on } of entries)
      if (notice.alone) single.push([on, [notice]])
      else places.set(on, [...(places.get(on) ?? []), notice])
    for (const [on, notices] of [...places, ...single]) {
      const channel = reachChannel(on)
      const sent = channel && this.host.toChannel ? this.host.toChannel(channel, notices) : this.host.push(notices)
      void sent.catch(() => (channel ? this.host.push(notices) : undefined)).catch(() => {})
    }
  }

  private retryLater(notice: RoutedNotice, first: NoticePlace) {
    const key = notice.key ?? notice.id
    clearTimeout(this.retries.get(key)?.timer)
    const timer = this.timer(SECOND_TRY_MS, () => {
      this.retries.delete(key)
      const next = secondTryPlace(first, this.host.preferences().reachMeOn, this.host.channel?.() ?? null)
      if (next?.kind === 'reach') this.toPlace({ notice, on: next.on })
    })
    this.retries.set(key, { notice, timer })
  }

  private timer(ms: number, run: () => void) {
    const timer = setTimeout(run, ms)
    timer.unref?.()
    return timer
  }
}
