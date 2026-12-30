import { t } from './localization'
import { Notification, type BrowserWindow } from 'electron'
import type { PushEvents } from '@ramu/shared/api'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { isConversation } from '@ramu/shared/chat/conversations'
import {
  mergedDestination,
  mergedNoticeText,
  quietUntil,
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

/** A system notification before it is shown, with what a summary of several needs to say about it. */
interface Banner {
  id: string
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
}) {
  const last = new Map<string, AgentSessionState>()
  // System notifications by the host notice they stand for (`agent:<session>`), so one read anywhere closes them here.
  const live = new Map<string, Notification>()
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
    const open = [...held.values()].filter(
      ({ event, taskId }) => events[event] === 'banner' && !(taskId && options.onScreen?.(taskId)),
    )
    held.clear()
    if (!open.length || options.window.isDestroyed() || !Notification.isSupported()) return
    if (open.length === 1) return showBanner(open[0]!)
    showBanner({
      id: 'quiet-hours',
      title: [options.label?.(), 'Ramu'].filter(Boolean).join(' · '),
      body: t(mergedNoticeText(open)),
      needsPerson: open.some(({ needsPerson }) => needsPerson),
      click: () =>
        options.openPlace?.({
          kind: mergedDestination(open.map(({ kind }) => kind)) === 'needs-you' ? 'needs-you' : 'home',
        }),
    })
  }
  /** Quiet hours keep a banner until they end, and an app the person is using on another device shows the news itself. */
  const bring = async (banner: Banner, chosenAt?: number, over: () => boolean = () => false) => {
    const until = await quietEnd(chosenAt)
    if (until !== null) {
      if (over()) return
      held.delete(banner.id)
      held.set(banner.id, banner)
      return releaseAt(until)
    }
    const elsewhere = await options.invoke('notifications.elsewhere').catch(() => false)
    if (elsewhere !== true && !over()) showBanner(banner)
  }
  const showBanner = ({
    id,
    title,
    body,
    needsPerson,
    click,
  }: Pick<Banner, 'id' | 'title' | 'body' | 'needsPerson' | 'click'>) => {
    live.get(id)?.close()
    const system = options.banner({ title, body }, needsPerson)
    live.set(id, system)
    const forget = () => {
      if (live.get(id) === system) live.delete(id)
    }
    system.on('click', () => {
      forget()
      click()
    })
    system.on('close', forget)
    options.watch?.(system)
    system.show()
  }
  /** A system notification about something other than a session. In front, the app shows its own toast for these. */
  const announce = async (
    event: NoticeEvent,
    kind: NoticeKind,
    id: string,
    content: { title: string; body: string },
    place: NoticePlace,
    chosenAt?: number,
  ) => {
    try {
      if ((await options.notices()).events[event] !== 'banner') return
      if (options.window.isDestroyed() || inFront() || !Notification.isSupported()) return
      const title = [options.label?.(), content.title].filter(Boolean).join(' · ')
      const click = () => options.openPlace?.(place)
      await bring({ id, event, kind, title, body: content.body, needsPerson: false, click }, chosenAt)
    } catch {
      /* A notification is never worth interrupting the app for. */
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
      if (notice.routineRun) void deliver(notice.sessionId, notice.kind === 'failed' ? 'failures' : 'routines')
      else if (reminderNotice(notice))
        void announce(
          'routines',
          'scheduled',
          notice.id,
          { title: notice.title, body: notice.body === notice.title ? '' : notice.body },
          notice.taskId ? { kind: 'thread', taskId: notice.taskId } : { kind: 'needs-you' },
          // Only a reminder's time was set by the person; a wait can end at any hour, so quiet hours hold it.
          routineReminder(notice) ? notice.at : undefined,
        )
      else if (notice.kind === 'review' && notice.url)
        void announce(
          'reviews',
          'review',
          notice.id,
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
    const system = live.get(id)
    live.delete(id)
    held.delete(id)
    system?.close()
  }
  /** `question` is one the thread can go on working without, which has a banner of its own until it is answered. */
  const deliver = async (
    sessionId: string,
    event: 'needs-you' | 'finished' | 'failures' | 'routines',
    body?: string,
    question?: string,
  ) => {
    const kind = event === 'finished' || event === 'routines' ? 'done' : event === 'failures' ? 'failed' : 'input'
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
      await bring(
        {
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
    }
  }
  return {
    observe(channel: string, payload: unknown) {
      if (channel === 'notices:changed') {
        // A notice read or cleared on another device (or in this app) leaves the host's list; its banner goes too. Only
        // a notice the list held before counts, so a banner shown just ahead of its notice is not closed early.
        const current = new Set((payload as { id: string }[]).map((notice) => notice.id))
        for (const [id, system] of live)
          if (listed.has(id) && !current.has(id)) {
            live.delete(id)
            system.close()
          }
        for (const id of held.keys()) if (listed.has(id) && !current.has(id)) held.delete(id)
        listed = current
        announceListed(payload as NeedsYouNotice[])
        return
      }
      if (channel === 'artifacts:changed') {
        const { artifactId, notice } = payload as PushEvents['artifacts:changed']
        if (notice)
          void announce('artifacts', 'artifacts', `artifact:${artifactId}`, notice, { kind: 'artifact', artifactId })
        return
      }
      if (channel !== 'agent:event') return
      const { sessionId, event, routineRun } = payload as {
        sessionId: string
        routineRun?: boolean
        event: {
          kind: string
          state?: AgentSessionState
          responseMode?: string
          requestId?: string
          goal?: ChatGoal | null
          retryAt?: number | null
          resetNotifiedAt?: number
        }
      }
      // The limit reset while auto-resume is off, so nothing continues the thread: tell the user once to resume it.
      if (event.kind === 'provider-wait' && event.retryAt != null && event.resetNotifiedAt !== undefined) {
        const key = `${sessionId}:${event.resetNotifiedAt}`
        if (!resetsSeen.has(key)) {
          resetsSeen.add(key)
          if (resetsSeen.size > 500) resetsSeen.delete(resetsSeen.values().next().value!)
          void deliver(sessionId, 'needs-you', 'Limit has reset. Nothing ran on its own. Resume to continue.')
        }
      }
      // A blocked goal that asks something raises a question or approval of its own, which notifies.
      if (event.kind === 'goal' && event.goal?.status === 'turn-limit')
        void deliver(sessionId, 'needs-you', 'Goal turn limit reached')
      if (
        event.kind === 'question' &&
        event.responseMode === 'message' &&
        event.requestId &&
        !questionsSeen.has(event.requestId)
      ) {
        questionsSeen.add(event.requestId)
        if (questionsSeen.size > 500) questionsSeen.delete(questionsSeen.values().next().value!)
        void deliver(sessionId, 'needs-you', 'Has a question. Other work can continue.', `question:${event.requestId}`)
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
        void deliver(sessionId, 'finished')
        return
      }
      if (event.state !== 'idle') waitingForHelpers.delete(sessionId)
      if (!previous || !ACTIVE.includes(previous)) return
      if (event.state === 'idle' && previous !== 'needs-input') void deliver(sessionId, 'finished')
      else if (event.state === 'needs-input' && previous !== 'needs-input') void deliver(sessionId, 'needs-you')
      else if (event.state === 'failed') void deliver(sessionId, 'failures')
    },
  }
}
