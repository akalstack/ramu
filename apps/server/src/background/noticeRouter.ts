import {
  MERGE_MS,
  SECOND_TRY_MS,
  noticePlace,
  quietUntil,
  secondTryPlace,
  type NoticeKind,
  type NoticeOrigin,
  type NoticePlace,
  type NotificationPreferences,
} from '@ramu/shared/chat/noticeRouting'

/** One event worth telling the person about, as the host hands it to the router. */
export interface RoutedNotice {
  /** Stable for the event itself (`agent:<session>:done:<at>`), so seeing it again sends nothing. */
  id: string
  kind: NoticeKind
  /** What a push stands for, so it clears once that is dealt with (`agent:<session>`, a question, a notice id). */
  key?: string
  taskId?: string
  title?: string
  body: string
  /** What a single push about it carries for the phone to open. */
  data: Record<string, unknown>
  /** The person has the app or this thread in front of them right now, and the app shows its own banner. */
  present: boolean
  /** An approval or question that stops a thread, worth a second try when left unanswered. */
  blocker?: boolean
  origin?: NoticeOrigin
  /** A time the person chose (a reminder's): it goes out then, even inside quiet hours. */
  chosenAt?: number
}

export interface NoticeRouterHost {
  preferences(): NotificationPreferences
  /** One push to the phone; several notices arrive merged into one. */
  push(notices: RoutedNotice[]): Promise<void>
  /** Event ids already handled, kept through a restart. */
  remembered(): string[]
  remember(ids: string[]): void
  now?: () => number
}

/** Far more events than arrive between two restarts' worth of replays. */
const REMEMBERED = 500

/**
 * Sends each event once, to one place: nothing while the person is in the app (it shows its own banner), otherwise a
 * push. Pushes within two minutes of the last one arrive together, quiet hours hold them, muted kinds are dropped, and
 * a blocker left unanswered gets one second try.
 */
export class NoticeRouter {
  private readonly seen: Set<string>
  private batch: RoutedNotice[] = []
  private batchTimer: ReturnType<typeof setTimeout> | undefined
  private lastPush = -Infinity
  private held: RoutedNotice[] = []
  private heldTimer: ReturnType<typeof setTimeout> | undefined
  private readonly retries = new Map<string, { notice: RoutedNotice; timer: ReturnType<typeof setTimeout> }>()

  constructor(private readonly host: NoticeRouterHost) {
    this.seen = new Set(host.remembered())
  }

  private now() {
    return this.host.now?.() ?? Date.now()
  }

  notify(notice: RoutedNotice): void {
    if (this.seen.has(notice.id)) return
    this.seen.add(notice.id)
    while (this.seen.size > REMEMBERED) this.seen.delete(this.seen.values().next().value!)
    this.host.remember([...this.seen])
    const preferences = this.host.preferences()
    if (preferences.muted.includes(notice.kind)) return
    const place = noticePlace({ present: notice.present, origin: notice.origin, reachMeOn: preferences.reachMeOn })
    if (notice.blocker && preferences.secondTry) this.retryLater(notice, place)
    // The app in front, or the conversation the request came from, shows it there.
    if (place.kind !== 'reach') return
    this.toPhone(notice)
  }

  /** Something was dealt with on some device: what is waiting to be sent or tried again about it is over. */
  settle(matches: (key: string, taskId: string) => boolean): void {
    const over = (notice: RoutedNotice) => !!notice.key && matches(notice.key, notice.taskId ?? '')
    this.batch = this.batch.filter((notice) => !over(notice))
    this.held = this.held.filter((notice) => !over(notice))
    for (const [id, retry] of this.retries)
      if (over(retry.notice)) {
        clearTimeout(retry.timer)
        this.retries.delete(id)
      }
  }

  private toPhone(notice: RoutedNotice) {
    const now = this.now()
    const until = quietUntil(this.host.preferences().quietHours, now, notice.chosenAt)
    if (until !== null) {
      this.held.push(notice)
      clearTimeout(this.heldTimer)
      this.heldTimer = this.timer(until - now, () => this.release())
      return
    }
    if (this.batch.length || now - this.lastPush < MERGE_MS) {
      this.batch.push(notice)
      this.batchTimer ??= this.timer(Math.max(0, this.lastPush + MERGE_MS - now), () => {
        this.batchTimer = undefined
        const batch = this.batch
        this.batch = []
        this.send(batch)
      })
      return
    }
    this.send([notice])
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

  private send(notices: RoutedNotice[]) {
    if (!notices.length) return
    this.lastPush = this.now()
    void this.host.push(notices).catch(() => {})
  }

  private retryLater(notice: RoutedNotice, first: NoticePlace) {
    const key = notice.key ?? notice.id
    clearTimeout(this.retries.get(key)?.timer)
    const timer = this.timer(SECOND_TRY_MS, () => {
      this.retries.delete(key)
      const preferences = this.host.preferences()
      if (!preferences.secondTry || preferences.muted.includes(notice.kind)) return
      if (secondTryPlace(first, preferences.reachMeOn)) this.toPhone(notice)
    })
    this.retries.set(key, { notice, timer })
  }

  private timer(ms: number, run: () => void) {
    const timer = setTimeout(run, ms)
    timer.unref?.()
    return timer
  }
}
