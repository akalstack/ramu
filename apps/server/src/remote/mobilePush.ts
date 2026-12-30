import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import type { AgentEvent, AgentSessionInfo, ChatGoal } from '@ramu/shared/types'
import { createFinishedGate } from '@ramu/shared/chat/finishedGate'
import { automaticMessage } from '@ramu/shared/chat/turnResult'
import {
  kindDestination,
  mergedDestination,
  mergedNoticeText,
  questionNoticeId,
  runEndNoticeId,
  threadNoticeId,
  type NoticeEvent,
  type NoticeKind,
  type NoticeOrigin,
  type PushDestination,
} from '@ramu/shared/chat/noticeRouting'
import { cleanLabel, clipText } from '@ramu/shared/text'
import { redactSecrets } from '@ramu/shared/secrets'
import type { DeviceRole } from './devices'
import { redactKnownSecrets } from '../agent/secretGuard'
import { isPlaceholderTitle } from '../agent/text'
import type { NoticeAudience, RoutedNotice } from '../background/noticeRouter'
/**
 * What a phone build before 1.1.0-rc.7 could switch on or off, which a registration may still carry. `scheduled` is a
 * routine's reminder; a routine run's own outcome is `done` or `failed`, like any thread's.
 */
export const PUSH_CATEGORIES = ['input', 'failed', 'done', 'scheduled', 'artifacts'] as const
export type PushCategory = (typeof PUSH_CATEGORIES)[number]
/** Where a tap on a push that is not about one thread goes; see `pushTarget` in the mobile app. */
export type PushTarget = PushDestination | 'artifact'
/** The phone's switch that covers each kind of notice; the newer kinds ride on the switch closest to them. */
const CATEGORY: Record<NoticeKind, PushCategory> = {
  input: 'input',
  failed: 'failed',
  done: 'done',
  scheduled: 'scheduled',
  artifacts: 'artifacts',
  review: 'input',
}
/** A thread's own pushes, in the words of the app's banner for the same event. */
const THREAD_TEXT: Partial<Record<NoticeKind, string>> = {
  done: 'Finished',
  input: 'Needs your input',
  failed: 'Stopped with an error',
}
/** The phone cuts a title to its line; this only keeps a very long one from filling the push. */
const MAX_TITLE = 120
interface Registration {
  deviceId: string
  token: string
  computerId: string
  /** Absent while the phone keeps every choice at its default: every category except the opt-in ones. */
  categories?: PushCategory[]
}
interface Ticket {
  status: 'ok' | 'error'
  id?: string
  details?: { error?: string }
}
/** Opt-in Expo push registrations are owned by paired devices, never by shared bearer credentials. */
/**
 * How long a device's word that it shows a thread holds without being repeated. Devices repeat it every minute while
 * the thread stays in front, so one that went away without saying so stops counting soon after.
 */
const VIEWING_MS = 90_000

/** What pushes are about, by key: the thread itself, or one question it can go on working without. */
interface Sent {
  taskId: string
  /** When the latest push about it was sent, and until when it was dealt with, both by this host's clock. */
  at: number
  settled?: number
}
/** Far more than a phone keeps in its notification list. */
const MAX_SENT = 500
const threadKey = (sessionId: string) => `agent:${sessionId}`
const questionKey = questionNoticeId

/** What the host tells of a run that could not start, as its listed notice also names it (`toldAs`). */
export const failedStartId = (runId: string) => `routine-run:${runId}`

const withOrigin = (origin: NoticeOrigin | undefined) => (origin ? { origin } : {})

export class MobilePush {
  private registrations: Registration[] = []
  private viewers = new Map<string, { sessions: Set<string>; present: boolean; at: number }>()
  private states = new Map<string, string>()
  private questions = new Set<string>()
  private finished = createFinishedGate()
  private receipts = new Map<string, Registration>()
  private sent = new Map<string, Sent>()
  /**
   * Where a notice goes from here. The host puts its router in; on its own this pushes whatever the person is not
   * looking at, at once.
   */
  route: (notice: RoutedNotice) => Promise<void> | void = (notice) => (notice.present ? undefined : this.push([notice]))
  /** Told what was dealt with, so a notice still waiting to go about it does not. */
  dealtWith: (matches: (key: string, taskId: string) => boolean) => void = () => {}
  /** The channel conversation a thread's turn was asked from, whose answer there is the notice. */
  originOf: (sessionId: string, kind: 'done' | 'input' | 'failed') => NoticeOrigin | undefined = () => undefined
  /** Whether a thread reports its outcome to a chat that tells the person, so its own finish or failure is not pushed. */
  reported: (taskId: string) => boolean = () => false
  /** The name of a thread or project, null when it is gone. It leaves this host with the push. */
  titleOf: (taskId: string) => string | null = () => null
  constructor(
    private path: string,
    private devices: () => { id: string; role?: DeviceRole }[],
    private request: typeof fetch = fetch,
    /** Something pushed was dealt with, so phones look again at what they still show. */
    private changed: () => void = () => {},
  ) {
    try {
      this.registrations = JSON.parse(readFileSync(path, 'utf8'))
    } catch {}
    try {
      this.sent = new Map(Object.entries(JSON.parse(readFileSync(`${path}.sent`, 'utf8')) as Record<string, Sent>))
    } catch {}
  }
  private saveSent() {
    while (this.sent.size > MAX_SENT) this.sent.delete(this.sent.keys().next().value!)
    const temp = `${this.path}.sent.tmp`
    writeFileSync(temp, JSON.stringify(Object.fromEntries(this.sent)), { mode: 0o600 })
    renameSync(temp, `${this.path}.sent`)
  }
  /**
   * The pushes under these keys were dealt with on some device. Kept through a restart, unlike the notices, so a phone
   * that was closed meanwhile can tell which of its pushes are over; only ones sent by now are.
   */
  private settle(matches: (key: string, taskId: string) => boolean) {
    this.dealtWith(matches)
    let any = false
    for (const [key, sent] of this.sent)
      if ((sent.settled ?? -1) < sent.at && matches(key, sent.taskId)) {
        sent.settled = Math.max(Date.now(), sent.at)
        any = true
      }
    if (!any) return
    this.saveSent()
    this.changed()
  }
  /** A notice was read or cleared; its id is the key of the thread's own pushes. */
  settleNotices(ids: readonly string[]) {
    this.settle((key) => ids.includes(key))
  }
  /** A deleted thread has nothing left to answer or open. */
  forgetTask(taskId: string) {
    this.settle((_key, about) => about === taskId)
  }
  /** Until when each thing pushed was dealt with; a push sent later is still open. */
  settled(): Record<string, number> {
    return Object.fromEntries([...this.sent].flatMap(([key, { settled }]) => (settled ? [[key, settled]] : [])))
  }
  private save() {
    const temp = `${this.path}.tmp`
    writeFileSync(temp, JSON.stringify(this.registrations), { mode: 0o600 })
    renameSync(temp, this.path)
  }
  register(deviceId: string, token: string, computerId: string, categories?: unknown) {
    if (!this.devices().some((d) => d.id === deviceId)) throw new Error('Pair this phone before registering push')
    if (
      !/^(ExponentPushToken|ExpoPushToken)\[[a-zA-Z0-9_-]{10,200}\]$/.test(token) ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(computerId)
    )
      throw new Error('Invalid push registration')
    const chosen = Array.isArray(categories)
      ? PUSH_CATEGORIES.filter((category) => (categories as unknown[]).includes(category))
      : undefined
    this.registrations = [
      ...this.registrations.filter((r) => r.deviceId !== deviceId),
      { deviceId, token, computerId, ...(chosen ? { categories: chosen } : {}) },
    ]
    this.save()
  }
  remove(deviceId: string) {
    this.registrations = this.registrations.filter((r) => r.deviceId !== deviceId)
    this.save()
  }
  prune() {
    const devices = new Set(this.devices().map((d) => d.id))
    const valid = this.registrations.filter((r) => devices.has(r.deviceId))
    if (valid.length !== this.registrations.length) {
      this.registrations = valid
      this.save()
    }
  }
  observe(session: AgentSessionInfo, event: AgentEvent, goal?: ChatGoal | null, helpers = 0, routineRun = false) {
    if (session.parentId) return
    let kind: 'done' | 'input' | 'failed' | undefined
    let about = threadKey(session.id)
    // Answered, dismissed or no longer needed, on whichever device.
    if (event.kind === 'request-resolved') {
      const answered = questionKey(session.id, event.requestId)
      this.settle((key) => key === answered)
    }
    if (event.kind === 'user' && !automaticMessage(event)) this.finished.wrote(session.id)
    if (event.kind === 'state') {
      // The thread moved on, so what was said about it is over; a question it did not wait on is not. Work the agent
      // picks up by itself after it finished is the same piece of work: what was said stays, and its end adds nothing.
      if ((event.state === 'running' || event.state === 'starting') && !this.finished.announced(session.id))
        this.settle((key) => key === about)
      const previous = this.states.get(session.id)
      this.states.set(session.id, event.state)
      if (this.states.size > 5000) this.states.delete(this.states.keys().next().value!)
      // A continuing or blocked goal, or helpers still running, is not a finished thread.
      if (
        this.finished.settle(session.id, event.state, {
          turnEnded: !!previous && ['running', 'starting'].includes(previous),
          goal,
          helpers,
        })
      )
        // A routine's run is told when all of it ended (`deliverRunEnd`), not at each turn.
        kind = routineRun ? undefined : 'done'
      if (previous && previous !== event.state) {
        if (event.state === 'needs-input') kind = 'input'
        if (event.state === 'failed') kind = 'failed'
      }
    } else if (
      event.kind === 'question' &&
      event.responseMode === 'message' &&
      !this.questions.has(`${session.id}:${event.requestId}`)
    ) {
      this.questions.add(`${session.id}:${event.requestId}`)
      kind = 'input'
      about = questionKey(session.id, event.requestId)
      if (this.questions.size > 500) this.questions.delete(this.questions.values().next().value!)
    } else if (event.kind === 'goal' && event.goal?.status === 'turn-limit') kind = 'input'
    // A usage limit reset while auto-resume is off: nothing continues the thread, so the user is told once to resume it.
    else if (event.kind === 'provider-wait' && event.retryAt !== null && event.resetNotifiedAt !== undefined)
      kind = 'input'
    // The chat it reports to tells the person how it went; a thread stopped on the person still pushes.
    if (kind && kind !== 'input' && this.reported(session.taskId)) return
    if (kind)
      void this.deliver(session, kind, about, {
        at: event.at,
        // A thread that stopped to wait for an answer; a question it can work without does not block it.
        blocker: event.kind === 'state' && event.state === 'needs-input',
      }).catch(() => {})
  }
  private headers() {
    return {
      'Content-Type': 'application/json',
      ...(process.env.RAMU_EXPO_PUSH_ACCESS_TOKEN
        ? { Authorization: `Bearer ${process.env.RAMU_EXPO_PUSH_ACCESS_TOKEN}` }
        : {}),
    }
  }
  /**
   * The threads a device (a phone, this host's desktop or another desktop) has in front of the person right now; an
   * empty list when it has none, such as when it went to the background or lost focus. `present` says the person is
   * using that app, whatever it shows.
   */
  viewing(viewer: string, sessionIds: readonly string[], present = false) {
    if (!sessionIds.length && !present) this.viewers.delete(viewer)
    else this.viewers.set(viewer, { sessions: new Set(sessionIds.slice(0, 20)), present, at: Date.now() })
    if (this.viewers.size > 200) this.viewers.delete(this.viewers.keys().next().value!)
  }
  /**
   * Whether the person is using Ramu on a device other than `viewer` right now: a desktop app in front or the phone app
   * open. That device shows the news itself, so `viewer` raises no system notification of its own.
   */
  presentElsewhere(viewer: string) {
    const now = Date.now()
    for (const [other, { present, at }] of this.viewers)
      if (other !== viewer && present && now - at <= VIEWING_MS) return true
    return false
  }
  /** Whether the person is looking at this thread on some device, so a push about it would only repeat what they see. */
  private watched(sessionId: string) {
    const now = Date.now()
    for (const [viewer, { sessions, present, at }] of this.viewers) {
      if (now - at > VIEWING_MS) this.viewers.delete(viewer)
      // Someone using the desktop or phone app sees every thread's news there, in the app's own notifications.
      else if (present || sessions.has(sessionId)) return true
    }
    return false
  }
  /** Whether some device shows this thread right now; unlike `watched`, an app merely in front does not count. */
  onScreen(sessionId: string) {
    const now = Date.now()
    for (const { sessions, at } of this.viewers.values())
      if (now - at <= VIEWING_MS && sessions.has(sessionId)) return true
    return false
  }
  /** Whether the person is using Ramu on any device right now, so a notice about no one thread shows in the app. */
  present() {
    const now = Date.now()
    for (const { present, at } of this.viewers.values()) if (present && now - at <= VIEWING_MS) return true
    return false
  }
  /**
   * Notes pushes before they go, so one dealt with while it is on its way counts as over when it arrives. Several going
   * out as one share one time, after anything about them dealt with before, even within the same millisecond.
   */
  private note(about: { key: string; taskId: string }[]): number {
    const at = Math.max(Date.now(), ...about.map(({ key }) => (this.sent.get(key)?.settled ?? 0) + 1))
    for (const { key, taskId } of about) {
      const settled = this.sent.get(key)?.settled
      this.sent.delete(key)
      this.sent.set(key, { taskId, at, ...(settled ? { settled } : {}) })
    }
    if (about.length) this.saveSent()
    return at
  }
  async deliver(
    session: AgentSessionInfo,
    kind: 'done' | 'input' | 'failed',
    key = threadKey(session.id),
    event: { at?: number; blocker?: boolean; about?: NoticeEvent; id?: string } = {},
  ) {
    await this.route({
      // A question is one event by its own id; a thread's outcome is one per turn that ended so.
      id: event.id ?? (key === threadKey(session.id) ? threadNoticeId(session.id, kind, event.at ?? Date.now()) : key),
      kind,
      key,
      taskId: session.taskId,
      body:
        kind === 'done'
          ? 'Agent work finished.'
          : kind === 'input'
            ? 'An agent needs your input.'
            : 'Agent work stopped with an error.',
      data: { taskId: session.taskId, sessionId: session.id, kind },
      present: this.watched(session.id),
      ...(event.blocker ? { blocker: true } : {}),
      ...(event.about ? { event: event.about } : {}),
      ...withOrigin(this.originOf(session.id, kind)),
    })
  }
  /** A routine's run ended in its thread: its result follows the Routines switch, a failure the one for failed work. */
  async deliverRunEnd(session: AgentSessionInfo, runId: string, kind: 'done' | 'failed') {
    if (this.reported(session.taskId)) return
    await this.deliver(session, kind, undefined, {
      id: runEndNoticeId(runId),
      ...(kind === 'done' ? { about: 'routines' } : {}),
    })
  }
  /** A routine's message for the person, as written when it was set; one with a time of its own (`at`) keeps it. */
  async deliverReminder(reminder: { id: string; key?: string; title: string; body: string; at?: number }) {
    await this.route({
      id: reminder.id,
      kind: 'scheduled',
      ...(reminder.key ? { key: reminder.key } : {}),
      title: reminder.title,
      body: reminder.body,
      data: { kind: 'scheduled', target: 'routines' satisfies PushTarget },
      present: this.present(),
      ...(reminder.at === undefined ? {} : { chosenAt: reminder.at }),
    })
  }
  /** A routine run gave up before any thread existed, so there is nothing to open but the routines. Generic text only. */
  async deliverRoutineFailure(runId: string, key?: string) {
    await this.route({
      id: failedStartId(runId),
      ...(key ? { key } : {}),
      kind: 'failed',
      event: 'routines',
      body: 'A routine run could not start.',
      data: { kind: 'failed', target: 'routines' satisfies PushTarget },
      // Routines list the failed run, but nothing in the app announces it.
      present: false,
    })
  }
  /**
   * Something the host saw for itself, such as a review waiting on the person. Its notice in the app has
   * the same id, and clearing that ends the push. Generic text: the tap opens the place that lists it (`kindDestination`).
   */
  async deliverAlert(alert: { id: string; kind: NoticeKind; body: string }) {
    await this.route({
      id: alert.id,
      kind: alert.kind,
      key: alert.id,
      body: alert.body,
      data: { kind: CATEGORY[alert.kind], target: kindDestination(alert.kind) satisfies PushTarget },
      present: this.present(),
    })
  }
  /**
   * A notification an artifact sends, with the words it chose. The person allowed this artifact to notify, and the grant
   * sheet says the text travels through the phone's push service; the tap opens the artifact.
   */
  async deliverArtifact(id: string, artifactId: string, title: string, body: string) {
    await this.route({
      id,
      kind: 'artifacts',
      key: `artifact:${artifactId}`,
      title,
      body,
      data: { kind: 'artifacts', target: 'artifact' satisfies PushTarget, artifactId },
      present: false,
    })
  }
  /**
   * A device asked to join this host, or did. Pushed even while the person is at a screen here, since someone else may
   * be doing it; the words stay generic for the push service.
   */
  async deliverDevice(id: string, body: string) {
    await this.route({
      id,
      kind: 'input',
      event: 'device',
      key: id,
      body,
      data: { kind: 'input', target: 'devices' satisfies PushTarget },
      present: false,
      alone: true,
    })
  }
  private wants(registration: Registration, category: PushCategory) {
    return registration.categories ? registration.categories.includes(category) : true
  }
  /**
   * A thread's or project's name for its push, or Ramu's while it has none. It passes through the push services and shows
   * on the lock screen, as the notification settings say, so anything that looks like a secret is taken out first.
   */
  private pushTitle(taskId: string) {
    const title = cleanLabel(redactSecrets(redactKnownSecrets(this.titleOf(taskId) ?? '')))
    if (!title || isPlaceholderTitle(title)) return 'Ramu'
    return title.length > MAX_TITLE ? `${clipText(title, MAX_TITLE - 1).trimEnd()}…` : title
  }
  /** Whether a viewer's phone gets pushes too. A viewer is somebody else than the person whose computers these are. */
  hasViewers() {
    return this.registrations.some((registration) => this.isViewer(registration))
  }
  private isViewer({ deviceId }: Registration) {
    return this.devices().some((device) => device.id === deviceId && device.role === 'viewer')
  }
  /**
   * One push to every phone, or to one audience's, for these notices: as it is for one, merged into counts for several.
   * Rejects when the push service could not be reached for any of them.
   */
  async push(notices: RoutedNotice[], audience?: NoticeAudience) {
    if (!this.registrations.length || !notices.length) return
    const sentAt = this.note(
      notices.flatMap((notice) => (notice.key ? [{ key: notice.key, taskId: notice.taskId ?? '' }] : [])),
    )
    await this.send((registration) => {
      if (audience && (audience === 'viewers') !== this.isViewer(registration)) return null
      const wanted = notices.filter((notice) => this.wants(registration, CATEGORY[notice.kind]))
      const [only] = wanted
      if (!only) return null
      if (wanted.length === 1)
        return {
          title: only.title ?? (only.taskId ? this.pushTitle(only.taskId) : 'Ramu'),
          body: (only.taskId && THREAD_TEXT[only.kind]) || only.body,
          data: { ...only.data, ...(only.key ? { key: only.key, sentAt } : {}) },
        }
      return {
        title: 'Ramu',
        body: mergedNoticeText(wanted),
        data: {
          kind: CATEGORY[only.kind],
          target: mergedDestination(wanted.map((notice) => notice.kind)) satisfies PushTarget,
          keys: wanted.flatMap((notice) => (notice.key ? [notice.key] : [])),
          sentAt,
        },
      }
    })
  }
  private async send(
    message: (registration: Registration) => { title: string; body: string; data: Record<string, unknown> } | null,
  ) {
    this.prune()
    let reached = false
    let failure: unknown
    for (const registration of this.registrations) {
      const content = message(registration)
      if (!content) continue
      // One phone's failure must not keep the others from hearing.
      const result = await this.request('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: this.headers(),
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          to: registration.token,
          title: content.title,
          body: content.body,
          sound: 'default',
          data: { computerId: registration.computerId, ...content.data },
        }),
      }).catch((error: unknown) => error)
      if (!(result instanceof Response) || result.status >= 500 || result.status === 429) {
        failure ??= result instanceof Response ? new Error(`The push service answered ${result.status}.`) : result
        continue
      }
      // Any other refusal is about this push and would be the same again.
      reached = true
      if (!result.ok) continue
      const { data: ticket } = (await result.json()) as { data: Ticket }
      if (ticket.details?.error === 'DeviceNotRegistered') this.remove(registration.deviceId)
      else if (ticket.id) this.receipts.set(ticket.id, registration)
    }
    if (failure && !reached) throw failure
  }
  async checkReceipts() {
    this.prune()
    const entries = [...this.receipts.entries()].slice(0, 100)
    if (!entries.length) return
    const response = await this.request('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers: this.headers(),
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ ids: entries.map(([id]) => id) }),
    })
    if (!response.ok) return
    const { data } = (await response.json()) as { data: Record<string, Ticket> }
    for (const [id, registration] of entries) {
      if (!data[id]) continue
      this.receipts.delete(id)
      if (data[id]?.details?.error === 'DeviceNotRegistered') this.remove(registration.deviceId)
    }
    if (this.receipts.size > 1000)
      for (const id of [...this.receipts.keys()].slice(0, this.receipts.size - 1000)) this.receipts.delete(id)
  }
}
