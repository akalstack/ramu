import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import type { AgentEvent, AgentSessionInfo, ChatGoal } from '@ramu/shared/types'
import { createFinishedGate } from '@ramu/shared/chat/finishedGate'
import { automaticMessage } from '@ramu/shared/chat/turnResult'
import { mergedNoticeText, type NoticeKind, type NoticeOrigin } from '@ramu/shared/chat/noticeRouting'
import type { RoutedNotice } from '../background/noticeRouter'
/**
 * What a phone can switch on or off. `done` and `failed` cover ordinary threads; a thread started by a schedule that finishes
 * or fails counts as `scheduled` instead, so routine work can be muted on its own, and so does a routine run that could
 * not start a thread at all. `input` covers every thread.
 */
export const PUSH_CATEGORIES = ['input', 'failed', 'done', 'scheduled', 'artifacts'] as const
export type PushCategory = (typeof PUSH_CATEGORIES)[number]
/** Where a tap on a push that is not about one thread goes; see `pushTarget` in the mobile app. */
export type PushTarget = 'routines' | 'artifact' | 'needs-you'
/** The phone's switch that covers each kind of notice; the newer kinds ride on the switch closest to them. */
const CATEGORY: Record<NoticeKind, PushCategory> = {
  input: 'input',
  failed: 'failed',
  done: 'done',
  scheduled: 'scheduled',
  artifacts: 'artifacts',
  incident: 'failed',
  check: 'failed',
  review: 'input',
  usage: 'input',
  quiet: 'input',
}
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
const questionKey = (sessionId: string, requestId: string) => `question:${sessionId}:${requestId}`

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
  originOf: (sessionId: string) => NoticeOrigin | undefined = () => undefined
  /** Whether a thread reports its outcome to a chat that tells the person, so its own finish or failure is not pushed. */
  reported: (taskId: string) => boolean = () => false
  constructor(
    private path: string,
    private devices: () => { id: string }[],
    private request: typeof fetch = fetch,
    private isRoutineRun: (sessionId: string) => boolean = () => false,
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
  observe(session: AgentSessionInfo, event: AgentEvent, goal?: ChatGoal | null, helpers = 0) {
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
        kind = 'done'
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
    } else if (event.kind === 'goal' && event.goal && ['blocked', 'turn-limit'].includes(event.goal.status))
      kind = 'input'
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
    event: { at?: number; blocker?: boolean } = {},
  ) {
    await this.route({
      // A question is one event by its own id; a thread's outcome is one per turn that ended so.
      id: key === threadKey(session.id) ? `${key}:${kind}:${event.at ?? Date.now()}` : key,
      kind: kind !== 'input' && this.isRoutineRun(session.id) ? 'scheduled' : kind,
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
      ...withOrigin(this.originOf(session.id)),
    })
  }
  /**
   * A watched live address stopped answering and Ramu's thread about it started. One notice per incident, cleared with
   * its Needs you item (`incident:<projectId>`) or by opening the thread. Generic text; the tap opens the thread.
   */
  async deliverIncident(thread: { id: string; projectId: string; taskId: string; sessionId: string }) {
    await this.route({
      id: `incident:${thread.id}`,
      kind: 'incident',
      key: `incident:${thread.projectId}`,
      taskId: thread.taskId,
      body: 'Your live app stopped answering. Ramu opened a thread about it.',
      data: { taskId: thread.taskId, sessionId: thread.sessionId, kind: 'failed' },
      present: this.present(),
    })
  }
  /**
   * A deploy stage after landing went live, failed, or waits for the person's approval. Generic text, one notice per
   * stage outcome; the tap opens the thread whose Delivering card shows it.
   */
  async deliverDeploy(deploy: {
    id: string
    taskId: string
    sessionId: string
    state: 'live' | 'failed' | 'approval'
  }) {
    const body = {
      live: 'A deploy is live.',
      failed: 'A deploy failed.',
      approval: 'A deploy is ready and waits for your approval.',
    }[deploy.state]
    await this.route({
      id: `deploy:${deploy.id}`,
      kind: deploy.state === 'failed' ? 'failed' : deploy.state === 'approval' ? 'input' : 'done',
      key: `deploy:${deploy.taskId}`,
      taskId: deploy.taskId,
      body,
      data: { taskId: deploy.taskId, sessionId: deploy.sessionId, kind: deploy.state === 'failed' ? 'failed' : 'done' },
      present: this.present(),
    })
  }
  /** A routine run gave up before any thread existed, so there is nothing to open but the routines. Generic text only. */
  /** A routine's message for the person, as written when it was set; it keeps its time through quiet hours. */
  async deliverReminder(reminder: { id: string; title: string; body: string; at?: number }) {
    await this.route({
      id: reminder.id,
      kind: 'scheduled',
      title: reminder.title,
      body: reminder.body,
      data: { kind: 'scheduled', target: 'routines' satisfies PushTarget },
      present: this.present(),
      ...(reminder.at === undefined ? {} : { chosenAt: reminder.at }),
    })
  }
  async deliverRoutineFailure(runId: string) {
    await this.route({
      id: `routine-run:${runId}`,
      kind: 'scheduled',
      body: 'A routine run could not start.',
      data: { kind: 'scheduled', target: 'routines' satisfies PushTarget },
      // Routines list the failed run, but nothing in the app announces it.
      present: false,
    })
  }
  /**
   * Something the host saw for itself, such as a failing check on the person's pull request. Its notice in the app has
   * the same id, and clearing that ends the push. Generic text: the tap opens Needs you, where the notice says which.
   */
  async deliverAlert(alert: { id: string; kind: NoticeKind; body: string }) {
    await this.route({
      id: alert.id,
      kind: alert.kind,
      key: alert.id,
      body: alert.body,
      data: { kind: CATEGORY[alert.kind], target: 'needs-you' satisfies PushTarget },
      present: this.present(),
    })
  }
  /**
   * A notification an artifact sends, with the words it chose. The person allowed this artifact to notify, and the grant
   * sheet says the text travels through the phone's push service; the tap opens the artifact.
   */
  async deliverArtifact(artifactId: string, title: string, body: string) {
    await this.route({
      id: `artifact:${artifactId}:${Date.now()}`,
      kind: 'artifacts',
      title,
      body,
      data: { kind: 'artifacts', target: 'artifact' satisfies PushTarget, artifactId },
      present: false,
    })
  }
  private wants(registration: Registration, category: PushCategory) {
    return registration.categories ? registration.categories.includes(category) : true
  }
  /** One push to every phone for these notices: as it is for one, merged into counts for several. */
  async push(notices: RoutedNotice[]) {
    if (!this.registrations.length || !notices.length) return
    const sentAt = this.note(
      notices.flatMap((notice) => (notice.key ? [{ key: notice.key, taskId: notice.taskId ?? '' }] : [])),
    )
    await this.send((registration) => {
      const wanted = notices.filter((notice) => this.wants(registration, CATEGORY[notice.kind]))
      const [only] = wanted
      if (!only) return null
      if (wanted.length === 1)
        return {
          title: only.title ?? 'Ramu',
          body: only.body,
          data: { ...only.data, ...(only.key ? { key: only.key, sentAt } : {}) },
        }
      return {
        title: 'Ramu',
        body: mergedNoticeText(wanted.map((notice) => notice.kind)),
        data: {
          kind: CATEGORY[only.kind],
          target: 'needs-you' satisfies PushTarget,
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
    for (const registration of this.registrations) {
      const content = message(registration)
      if (!content) continue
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
      })
      if (!result.ok) continue
      const { data: ticket } = (await result.json()) as { data: Ticket }
      if (ticket.details?.error === 'DeviceNotRegistered') this.remove(registration.deviceId)
      else if (ticket.id) this.receipts.set(ticket.id, registration)
    }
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
