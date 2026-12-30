import { createBannerAnswers } from './bannerAnswers'
import { t } from './localization'
import { Notification, type BrowserWindow } from 'electron'
import type { PushEvents } from '@ramu/shared/api'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { isConversation } from '@ramu/shared/chat/conversations'
import {
  mergedDestination,
  mergedNoticeText,
  questionNoticeId,
  quietUntil,
  runEndNoticeId,
  threadNoticeId,
  type BannerState,
  type NoticeEvent,
  type NoticeKind,
} from '@ramu/shared/chat/noticeRouting'
import type { ComputerNotices } from '@ramu/shared/chat/computerNotices'
import { reminderNotice, REMINDER_NEWS_MS, routineReminder } from '@ramu/shared/reminders'
import type { AgentSessionInfo, AgentSessionState, AppPreferences, ChatGoal, Task } from '@ramu/shared/types'
import type { CreateBanner } from './banner'

export type AgentNotice = {
  sessionId: string
  taskId: string
  /** The question it is about, which opening it scrolls to, and the session asking it (a helper's own). */
  requestId?: string
  requestSessionId?: string
  kind: 'done' | 'input' | 'failed'
  title: string
  body: string
}

const COPY = { done: 'Finished', input: 'Needs your input', failed: 'Stopped with an error' } as const
const ACTIVE: AgentSessionState[] = ['starting', 'running', 'needs-input']

/** Where a click on a notification about no session goes. */
export type NoticePlace =
  | { kind: 'thread'; taskId: string }
  | { kind: 'needs-you' }
  | { kind: 'home' }
  | { kind: 'pull-request'; url: string }
  | { kind: 'artifact'; artifactId: string }

/** Banners each this close to the one before are one burst, which from the third on shows as a single banner. */
const BURST_GAP_MS = 3_000
const BURST = 3

/** A system notification before it is shown, with what a summary of several needs to say about it. */
interface Banner {
  id: string
  /** The host's id for the notice, by which it asks whether the banner was shown. */
  tells: string
  /** Shown on its own whatever else arrives, as a request that waits for the person or a reminder they set. */
  alone?: boolean
  event: NoticeEvent
  kind: NoticeKind
  title: string
  body: string
  needsPerson: boolean
  click: () => void
  /** The thread it is about, and whether that is a project. */
  taskId?: string
  chat?: boolean
}

/** A system notification on screen and what it still stands for; it closes once all of that was dealt with. */
interface Shown {
  system: Notification
  about: Map<string, Banner>
  /** Closes the banners it takes the place of. */
  replace: () => void
}

/**
 * Tells the user what happens in threads, and of reminders, review requests and artifacts' own notices, each as this
 * computer's settings say. In the foreground the app shows its own toast; in the background an event set to Banner sends
 * a system notification, unless the person is using Ramu on another device right now, which shows
 * the news itself. Clicking either opens the chat.
 * One notifier serves one computer: `send` reaches the shell and `invoke` reaches that computer's server.
 */
export function createAgentNotifier(options: {
  window: BrowserWindow
  send: (channel: string, payload: unknown) => void
  invoke: (method: string, args?: unknown[]) => Promise<unknown>
  /** Name shown before the chat title when this is not the computer the app runs on. */
  label?: () => string
  /**
   * Whether the window shows the person this conversation right now. They are reading it, so no system notification
   * tells them about it, even while another app has the focus.
   */
  onScreen?: (taskId: string) => boolean
  /** Makes each system notification, with this computer's sound and Dock choices. */
  banner: CreateBanner
  /** How each event shows on this computer; the same for every host it is connected to. */
  notices: () => Promise<ComputerNotices>
  /** Sees each system notification before it is sent, to learn whether this computer shows them. */
  watch?: (notification: Notification) => void
  /** Whether this computer's window is the one on screen. A hidden one gets a system notification instead of a toast. */
  visible?: () => boolean
  /** Brings this computer's window to the front before the chat opens. */
  reveal?: (notice: { taskId: string; sessionId: string; requestId?: string }) => void
  /** Opens a reminder, a review request or an artifact, which have no session to reveal. */
  openPlace?: (place: NoticePlace) => void
  /** Where quiet hours are read from; this computer's setting, even for a paired computer. */
  preferences?: () => Promise<AppPreferences>
  /** Whether somebody is using this computer, in any app. Without it, no host is told that a banner was seen. */
  inUse?: () => boolean
}) {
  const last = new Map<string, AgentSessionState>()
  // System notifications by the host notice they stand for (`agent:<session>`), so one read anywhere closes them here.
  const live = new Map<string, Shown>()
  // The last few banners, while they arrive close together.
  let burst: { ids: string[]; at: number; merged: boolean } = { ids: [], at: 0, merged: false }
  const answers = createBannerAnswers({
    inUse: () => options.inUse?.() ?? false,
    answer: (tokens: string[], state: BannerState) =>
      // Unanswered, the host tells the phone.
      void options.invoke('notifications.banner', [{ tokens, state }]).catch(() => {}),
  })
  let listed = new Set<string>()
  const questionsSeen = new Set<string>()
  const answered = new Set<string>()
  // A turn that ended while independent helpers still ran is not finished yet; its notice waits for the next idle state.
  const waitingForHelpers = new Set<string>()
  // A reset is announced once per wait: the server stamps `resetNotifiedAt` on the wait, and a restart replays it.
  const resetsSeen = new Set<string>()
  // Banners quiet hours keep until they end, by the same ids as `live`; one dealt with meanwhile leaves.
  const held = new Map<string, Banner>()
  let heldTimer: ReturnType<typeof setTimeout> | undefined
  // Host notices already told, so a changed list repeats none; the first list also holds what came before this app did.
  const told = new Set<string>()
  let listRead = false
  const readPreferences = async () =>
    options.preferences ? options.preferences() : ((await options.invoke('settings.app.get')) as AppPreferences)
  const inFront = () => {
    const win = options.window
    return win.isFocused() && win.isVisible() && !win.isMinimized() && (options.visible?.() ?? true)
  }
  const quietEnd = async (chosenAt?: number) => {
    const { notifications } = await readPreferences()
    return notifications ? quietUntil(notifications.quietHours, Date.now(), chosenAt) : null
  }
  const releaseAt = (until: number) => {
    clearTimeout(heldTimer)
    heldTimer = setTimeout(() => void release(), Math.max(0, until - Date.now()))
    heldTimer.unref?.()
  }
  /** Quiet hours ended: what is still open shows as one banner, or as its own when it is alone. */
  const release = async () => {
    // A host that does not answer now must not cost the person what was kept for them.
    const until = await quietEnd().catch(() => null)
    if (until !== null) return releaseAt(until)
    const { events } = await options.notices()
    const waited = [...held.values()]
    held.clear()
    const able = !options.window.isDestroyed() && Notification.isSupported()
    const open = waited.filter(
      ({ event, taskId }) => able && events[event] === 'banner' && !(taskId && options.onScreen?.(taskId)),
    )
    answers.missed(waited.filter((banner) => !open.includes(banner)).map(({ tells }) => tells))
    if (open.length === 1) showBanner(open[0]!)
    else if (open.length) showTogether(open)
  }
  /** Quiet hours keep a banner until they end, and an app the person is using on another device shows the news itself. */
  const bring = async (banner: Banner, chosenAt?: number, over: () => boolean = () => false): Promise<boolean> => {
    const until = await quietEnd(chosenAt)
    if (until !== null) {
      if (over()) return false
      held.delete(banner.id)
      held.set(banner.id, banner)
      releaseAt(until)
      return true
    }
    const elsewhere = await options.invoke('notifications.elsewhere').catch(() => false)
    if (elsewhere === true || over()) return false
    showBanner(banner)
    return true
  }
  /** Shows a banner, in one with those that arrived just before it when that makes three or more. */
  const showBanner = (banner: Banner) => {
    if (banner.alone) return show([banner], banner)
    const now = Date.now()
    if (now - burst.at > BURST_GAP_MS) burst = { ids: [], at: now, merged: false }
    // One the person already closed, opened or dealt with is not told again.
    const before = burst.ids.flatMap((id) => (id === banner.id ? [] : (live.get(id)?.about.get(id) ?? [])))
    burst.at = now
    burst.ids = [...before.map(({ id }) => id), banner.id]
    if (burst.ids.length < BURST) return show([banner], banner)
    // The burst made its sound; each banner after that only counts up.
    showTogether([...before, banner], { silent: burst.merged, needsPerson: banner.needsPerson })
    burst.merged = true
  }
  const showTogether = (
    banners: Banner[],
    { silent = false, needsPerson = banners.some((banner) => banner.needsPerson) } = {},
  ) =>
    show(banners, {
      title: [options.label?.(), 'Ramu'].filter(Boolean).join(' · '),
      body: mergedNoticeText(banners, t),
      silent,
      needsPerson,
      click: () =>
        options.openPlace?.({
          kind: mergedDestination(banners.map(({ kind }) => kind)) === 'needs-you' ? 'needs-you' : 'home',
        }),
    })
  const show = (
    banners: Banner[],
    { title, body, silent, needsPerson, click }: Omit<Banner, 'id' | 'tells' | 'event' | 'kind'> & { silent?: boolean },
  ) => {
    const [only] = banners.length === 1 ? banners : []
    // A newer one about the same thing takes the place of the old.
    if (only) closeBanner(only.id)
    const system = options.banner({ title, body, ...(silent ? { silent } : {}) }, needsPerson)
    const before = banners.flatMap(({ id }) => {
      const shown = live.get(id)
      return shown ? [{ id, shown }] : []
    })
    const shown: Shown = {
      system,
      about: new Map(banners.map((banner) => [banner.id, banner])),
      replace: () => {
        for (const { id, shown: old } of before.splice(0)) if (old.about.delete(id) && !old.about.size) end(old)
      },
    }
    for (const { id } of banners) live.set(id, shown)
    const forget = () => {
      for (const { id } of banners) if (live.get(id) === shown) live.delete(id)
    }
    const tells = banners.map((banner) => banner.tells)
    system.on('show', () => {
      // Only now, so a summary the system refuses hides nothing that was on screen.
      shown.replace()
      answers.shown(tells)
    })
    system.on('failed', () => {
      forget()
      for (const { id, shown: old } of before.splice(0)) if (!live.has(id) && old.about.has(id)) live.set(id, old)
      answers.missed(tells)
    })
    system.on('click', () => {
      forget()
      // A summary opens a list, which does not say that the person saw each of them.
      if (only) answers.opened(only.tells)
      click()
    })
    system.on('close', forget)
    options.watch?.(system)
    system.show()
  }
  const end = (shown: Shown) => {
    shown.system.close()
    shown.replace()
  }
  /** A system notification about something other than a session. In front, the app shows its own toast for these. */
  const announce = async (
    event: NoticeEvent,
    kind: NoticeKind,
    { id, tells = id }: { id: string; tells?: string },
    content: { title: string; body: string },
    place: NoticePlace,
    chosenAt?: number,
  ) => {
    answers.begin(tells)
    let brought = false
    try {
      if ((await options.notices()).events[event] !== 'banner') return
      if (options.window.isDestroyed() || inFront() || !Notification.isSupported()) return
      const title = [options.label?.(), content.title].filter(Boolean).join(' · ')
      const click = () => options.openPlace?.(place)
      brought = await bring(
        {
          id,
          tells,
          event,
          kind,
          title,
          body: content.body,
          needsPerson: false,
          click,
          ...(chosenAt === undefined ? {} : { alone: true }),
        },
        chosenAt,
      )
    } catch {
      /* A notification is never worth interrupting the app for. */
    } finally {
      if (!brought) answers.missed([tells])
    }
  }
  const announceListed = (notices: NeedsYouNotice[]) => {
    // Of the first list, only the newest can be what changed it.
    const candidates = listRead ? notices : notices.slice(0, 1)
    listRead = true
    for (const notice of candidates) {
      const key = `${notice.id}:${notice.at}`
      if (told.has(key) || Date.now() - notice.at > REMINDER_NEWS_MS) continue
      told.add(key)
      if (told.size > 500) told.delete(told.values().next().value!)
      if (notice.routineRun)
        void deliver(
          notice.sessionId,
          notice.kind === 'failed' ? 'failures' : 'routines',
          runEndNoticeId(notice.routineRun),
        )
      else if (reminderNotice(notice))
        void announce(
          'routines',
          'scheduled',
          { id: notice.id, ...(notice.toldAs ? { tells: notice.toldAs } : {}) },
          { title: notice.title, body: notice.body === notice.title ? '' : notice.body },
          notice.taskId ? { kind: 'thread', taskId: notice.taskId } : { kind: 'needs-you' },
          // Only a reminder's time was set by the person; a wait can end at any hour, so quiet hours hold it.
          routineReminder(notice) ? notice.at : undefined,
        )
      else if (notice.kind === 'review' && notice.url)
        void announce(
          'reviews',
          'review',
          { id: notice.id },
          { title: t('Review requested: {0}', { 0: notice.title }), body: '' },
          { kind: 'pull-request', url: notice.url },
        )
    }
  }
  const open = (notice: AgentNotice) => {
    const win = options.window
    if (win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    const target = notice.requestId
      ? { taskId: notice.taskId, sessionId: notice.requestSessionId ?? notice.sessionId, requestId: notice.requestId }
      : { taskId: notice.taskId, sessionId: notice.sessionId }
    if (options.reveal) options.reveal(target)
    else options.send('notify:open', target)
  }
  const closeBanner = (id: string) => {
    const shown = live.get(id)
    live.delete(id)
    held.delete(id)
    if (shown?.about.delete(id) && !shown.about.size) end(shown)
  }
  /**
   * `tells` is the host's id for this notice. `question` is one the thread can go on working without, which has a banner
   * of its own until it is answered.
   */
  const deliver = async (
    sessionId: string,
    event: 'needs-you' | 'finished' | 'failures' | 'routines',
    tells: string,
    body?: string,
    question?: string,
  ) => {
    const kind = event === 'finished' || event === 'routines' ? 'done' : event === 'failures' ? 'failed' : 'input'
    answers.begin(tells)
    let brought = false
    try {
      const how = (await options.notices()).events[event]
      if (how === 'off') return
      const session = (await options.invoke('agent.get', [sessionId])) as AgentSessionInfo
      // The host tells of a routine's run once all of it ended, its goal and helpers included.
      if (event === 'finished') {
        const goal = (await options.invoke('agent.goal', [sessionId])) as ChatGoal | null
        if (goal && (goalContinues(goal) || goal.status === 'blocked')) return
      }
      const task = ((await options.invoke('tasks.list')) as Task[]).find((entry) => entry.id === session.taskId)
      // A sub-agent only ever needs you when it asks for approval; finishing or failing is reported in its chat. So is a
      // thread's that reports to the chat that started or follows it: that chat's reply is the news.
      if ((session.parentId || task?.reportsTo) && kind !== 'input') return
      if (event === 'finished' && task?.helperSummary?.active) {
        waitingForHelpers.add(sessionId)
        if (waitingForHelpers.size > 500) waitingForHelpers.delete(waitingForHelpers.values().next().value!)
        return
      }
      waitingForHelpers.delete(sessionId)
      const notice: AgentNotice = {
        sessionId: session.parentId ?? sessionId,
        taskId: session.taskId,
        ...(question ? { requestId: question.slice('question:'.length), requestSessionId: sessionId } : {}),
        kind,
        title: [options.label?.(), task?.title || session.title || t('Thread')].filter(Boolean).join(' · '),
        body: t(body ?? COPY[kind]),
      }
      if (options.window.isDestroyed()) return
      if (inFront()) {
        options.send('notify:inapp', notice)
        return
      }
      if (how !== 'banner' || options.onScreen?.(notice.taskId)) return
      if (!Notification.isSupported()) return
      brought = await bring(
        {
          tells,
          ...(kind === 'input' ? { alone: true } : {}),
          id: question ?? `agent:${notice.sessionId}`,
          event,
          kind,
          chat: !!task && isConversation(task),
          taskId: notice.taskId,
          title: notice.title,
          body: notice.body,
          needsPerson: kind !== 'done',
          click: () => open(notice),
        },
        undefined,
        // Answered on another device while this was being put together.
        () => !!question && answered.has(question),
      )
    } catch {
      /* A notification is never worth interrupting the app for. */
    } finally {
      if (!brought) answers.missed([tells])
    }
  }
  return {
    /** Nobody is at this computer any more, so a host that waited for them here tells the phone. */
    leave: () => answers.leave(),
    observe(channel: string, payload: unknown) {
      if (channel === 'notices:ask') {
        answers.ask((payload as PushEvents['notices:ask']).asks)
        return
      }
      if (channel === 'notices:changed') {
        // A notice read or cleared on another device (or in this app) leaves the host's list; its banner goes too. Only
        // a notice the list held before counts, so a banner shown just ahead of its notice is not closed early.
        const current = new Set((payload as { id: string }[]).map((notice) => notice.id))
        for (const id of [...live.keys(), ...held.keys()]) if (listed.has(id) && !current.has(id)) closeBanner(id)
        listed = current
        announceListed(payload as NeedsYouNotice[])
        return
      }
      if (channel === 'artifacts:changed') {
        const { artifactId, notice } = payload as PushEvents['artifacts:changed']
        if (notice)
          void announce(
            'artifacts',
            'artifacts',
            { id: `artifact:${artifactId}`, ...(notice.id ? { tells: notice.id } : {}) },
            notice,
            { kind: 'artifact', artifactId },
          )
        return
      }
      if (channel !== 'agent:event') return
      const { sessionId, event, routineRun } = payload as {
        sessionId: string
        routineRun?: boolean
        event: {
          kind: string
          at?: number
          state?: AgentSessionState
          responseMode?: string
          requestId?: string
          goal?: ChatGoal | null
          retryAt?: number | null
          resetNotifiedAt?: number
        }
      }
      // An event without a time matches no notice of the host's, which then tells the phone.
      const tells = (kind: AgentNotice['kind']) => threadNoticeId(sessionId, kind, event.at ?? 0)
      // The limit reset while auto-resume is off, so nothing continues the thread: tell the user once to resume it.
      if (event.kind === 'provider-wait' && event.retryAt != null && event.resetNotifiedAt !== undefined) {
        const key = `${sessionId}:${event.resetNotifiedAt}`
        if (!resetsSeen.has(key)) {
          resetsSeen.add(key)
          if (resetsSeen.size > 500) resetsSeen.delete(resetsSeen.values().next().value!)
          void deliver(
            sessionId,
            'needs-you',
            tells('input'),
            'Limit has reset. Nothing ran on its own. Resume to continue.',
          )
        }
      }
      // A blocked goal that asks something raises a question or approval of its own, which notifies.
      if (event.kind === 'goal' && event.goal?.status === 'turn-limit')
        void deliver(sessionId, 'needs-you', tells('input'), 'Goal turn limit reached')
      if (
        event.kind === 'question' &&
        event.responseMode === 'message' &&
        event.requestId &&
        !questionsSeen.has(event.requestId)
      ) {
        questionsSeen.add(event.requestId)
        if (questionsSeen.size > 500) questionsSeen.delete(questionsSeen.values().next().value!)
        void deliver(
          sessionId,
          'needs-you',
          questionNoticeId(sessionId, event.requestId),
          'Has a question. Other work can continue.',
          `question:${event.requestId}`,
        )
      }
      // Answered, dismissed or no longer needed, on whichever device.
      if (event.kind === 'request-resolved' && event.requestId) {
        const question = `question:${event.requestId}`
        answered.add(question)
        if (answered.size > 500) answered.delete(answered.values().next().value!)
        closeBanner(question)
      }
      if (event.kind !== 'state' || !event.state) return
      const previous = last.get(sessionId)
      last.set(sessionId, event.state)
      // The thread moved on, so a banner about it is over; some, such as a goal's, have no notice to say so.
      if (event.state === 'running' || event.state === 'starting') closeBanner(`agent:${sessionId}`)
      // One turn of a routine's run: its end comes in the host's list, under **Routines**.
      if (event.state === 'idle' && routineRun) return
      // The last helper settled after the parent was already idle: now the thread has finished.
      if (event.state === 'idle' && waitingForHelpers.has(sessionId)) {
        waitingForHelpers.delete(sessionId)
        void deliver(sessionId, 'finished', tells('done'))
        return
      }
      if (event.state !== 'idle') waitingForHelpers.delete(sessionId)
      if (!previous || !ACTIVE.includes(previous)) return
      if (event.state === 'idle' && previous !== 'needs-input') void deliver(sessionId, 'finished', tells('done'))
      else if (event.state === 'needs-input' && previous !== 'needs-input')
        void deliver(sessionId, 'needs-you', tells('input'))
      else if (event.state === 'failed') void deliver(sessionId, 'failures', tells('failed'))
    },
  }
}
