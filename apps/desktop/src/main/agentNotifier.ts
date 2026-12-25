import { t } from './localization'
import { Notification, type BrowserWindow } from 'electron'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { notifies, notifyFinished, quietUntil } from '@ramu/shared/chat/noticeRouting'
import type { AgentSessionInfo, AgentSessionState, AppPreferences, ChatGoal, Task } from '@ramu/shared/types'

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

/**
 * Tells the user when an agent needs input or fails, and when it finishes if they asked to be told (Also notify me when
 * threads finish); otherwise a finish is only the thread's unread dot. In the foreground the app shows its own toast; in
 * the background it sends a system notification, unless the person is using Ramu on another device right now, which shows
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
  /** Sees each system notification before it is sent, to learn whether this computer shows them. */
  watch?: (notification: Notification) => void
  /** Whether this computer's window is the one on screen. A hidden one gets a system notification instead of a toast. */
  visible?: () => boolean
  /** Brings this computer's window to the front before the chat opens. */
  reveal?: (notice: { taskId: string; sessionId: string; requestId?: string }) => void
  /** Where Also notify me when threads finish is read from; this computer's setting, even for a paired computer. */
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
    system?.close()
  }
  /** `question` is one the thread can go on working without, which has a banner of its own until it is answered. */
  const deliver = async (sessionId: string, kind: AgentNotice['kind'], body?: string, question?: string) => {
    try {
      const prefs = options.preferences
        ? await options.preferences()
        : ((await options.invoke('settings.app.get')) as AppPreferences)
      // A host from before the switch still says it with its muted kinds.
      if (!notifies({ notifyFinished: notifyFinished(prefs.notifications) }, kind)) return
      const session = (await options.invoke('agent.get', [sessionId])) as AgentSessionInfo
      if (kind === 'done') {
        const goal = (await options.invoke('agent.goal', [sessionId])) as ChatGoal | null
        if (goal && (goalContinues(goal) || goal.status === 'blocked')) return
      }
      const task = ((await options.invoke('tasks.list')) as Task[]).find((entry) => entry.id === session.taskId)
      // A sub-agent only ever needs you when it asks for approval; finishing or failing is reported in its chat. So is a
      // thread's that reports to the chat that started or follows it: that chat's reply is the news.
      if ((session.parentId || task?.reportsTo) && kind !== 'input') return
      if (kind === 'done' && task?.helperSummary?.active) {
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
      const win = options.window
      if (win.isDestroyed()) return
      if (win.isFocused() && win.isVisible() && !win.isMinimized() && (options.visible?.() ?? true)) {
        options.send('notify:inapp', notice)
        return
      }
      if (options.onScreen?.(notice.taskId)) return
      // Quiet hours hold every place alike; the thread still shows its state in the app.
      if (
        !Notification.isSupported() ||
        (prefs.notifications && quietUntil(prefs.notifications.quietHours, Date.now()))
      )
        return
      // The person is on their phone (or another desktop) right now, and that app shows the news itself.
      if ((await options.invoke('notifications.elsewhere').catch(() => false)) === true) return
      // Answered on another device while this was being put together.
      if (question && answered.has(question)) return
      const id = question ?? `agent:${notice.sessionId}`
      live.get(id)?.close()
      const system = new Notification({ title: notice.title, body: notice.body, silent: false })
      live.set(id, system)
      const forget = () => {
        if (live.get(id) === system) live.delete(id)
      }
      system.on('click', () => {
        forget()
        open(notice)
      })
      system.on('close', forget)
      options.watch?.(system)
      system.show()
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
        listed = current
        return
      }
      if (channel !== 'agent:event') return
      const { sessionId, event } = payload as {
        sessionId: string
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
          void deliver(sessionId, 'input', 'Limit has reset. Nothing ran on its own. Resume to continue.')
        }
      }
      // A blocked goal that asks something raises a question or approval of its own, which notifies.
      if (event.kind === 'goal' && event.goal?.status === 'turn-limit')
        void deliver(sessionId, 'input', 'Goal turn limit reached')
      if (
        event.kind === 'question' &&
        event.responseMode === 'message' &&
        event.requestId &&
        !questionsSeen.has(event.requestId)
      ) {
        questionsSeen.add(event.requestId)
        if (questionsSeen.size > 500) questionsSeen.delete(questionsSeen.values().next().value!)
        void deliver(sessionId, 'input', 'Has a question. Other work can continue.', `question:${event.requestId}`)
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
      // The last helper settled after the parent was already idle: now the thread has finished.
      if (event.state === 'idle' && waitingForHelpers.has(sessionId)) {
        waitingForHelpers.delete(sessionId)
        void deliver(sessionId, 'done')
        return
      }
      if (event.state !== 'idle') waitingForHelpers.delete(sessionId)
      if (!previous || !ACTIVE.includes(previous)) return
      if (event.state === 'idle' && previous !== 'needs-input') void deliver(sessionId, 'done')
      else if (event.state === 'needs-input' && previous !== 'needs-input') void deliver(sessionId, 'input')
      else if (event.state === 'failed') void deliver(sessionId, 'failed')
    },
  }
}
