import { HostDownloadNotices } from '../views/HostDownloadNotices'
import { t, useLanguage } from '../i18n'
import { AppToaster, notify, type AppToastData } from '@/components/app-toaster'
import { StatusGlyph } from '@/components/status-glyph'
import { BellRing } from '@/icons'
import { useEffect, useRef } from 'react'
import { errorText } from '../lib/errors'
import { ramu, invokerFor } from '../ipc'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHostSelection } from '../workspace/HostSelection'
import { useHost } from '../workspace/HostProvider'
import { useShownBeside } from '../workspace/besideThreads'
import { TOAST_MS, useStatusPanelReach } from './notificationCenter'
import { shownNotices, type NeedsYouNotice } from '@ramu/shared/chat/notices'
import { REMINDER_NEWS_MS, reminderNotice, routineReminder } from '@ramu/shared/reminders'
import { finishReminder, snoozeReminder } from '../needs-you/reminderActions'
import { showsThread } from '@ramu/shared/sections'
import { openAlert, type Alert } from './openAlert'
import { showsToast } from './computerNotices'

type Notification = { id: string; message: string; source: string }

const pending: Omit<Notification, 'id'>[] = []
let listening = false

export function notifyError(message: string, source = 'Ramu') {
  // A rejected call's value is untyped; an Error reaching the toast as its title would crash the whole view.
  message = errorText(message)
  source = typeof source === 'string' ? source : errorText(source)
  if (!listening) {
    pending.push({ message, source })
    return
  }
  window.dispatchEvent(new CustomEvent('ramu:notification', { detail: { message, source } }))
}

/** Toasts for what needs the person now: the errors of their own actions, questions, failures, reminders and reviews. */
export function Notifications() {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  // Needs you notices are the host's on screen.
  const { id: hostId, invoke } = useHost()
  const { on } = useHostRuntime()
  const clearBottom = useStatusPanelReach()
  // A thread open beside its chat is on screen as much as the chat, and may run on another host.
  const beside = useShownBeside()
  const watching = useRef<(taskId: string, sessionId: string, host?: string) => boolean>(() => false)
  watching.current = (taskId, sessionId, host = hostId) => {
    const isBeside = beside?.host === host && beside.taskId === taskId
    if (host !== hostId) return isBeside
    if (!isBeside && (ws.ui.activeTaskId !== taskId || ws.composing || !showsThread(ws.ui, false))) return false
    const state = ws.taskUi[taskId]
    const active = state?.views.find((view) => view.id === state.activeViewId)
    if (active?.kind === 'agent') return active.sessionId === sessionId
    const focused =
      state?.views.find((view) => view.id === state.activeAgentViewId) ??
      state?.views.filter((view) => view.kind === 'agent').at(-1)
    return focused?.kind === 'agent' && focused.sessionId === sessionId
  }
  // The computer keeps the notices, so a chat opened on the phone clears here too and the other way round.
  const dismissHost = (id: string) => {
    void invoke('notices.dismiss', id).catch(() => {})
  }
  // A toast and a system notification open what they are about this one way.
  const openFromAlert = (alert: Alert) =>
    openAlert(alert, {
      select,
      dismiss: (host, id) =>
        host === hostId ? dismissHost(id) : void invokerFor(host)('notices.dismiss', id).catch(() => {}),
    })
  const shownIds = useRef<NeedsYouNotice[]>([])
  // A reminder done or snoozed here leaves the host's list, which closes its toast everywhere.
  const settleReminder = (work: () => Promise<void>) =>
    void work().catch((reason) => notifyError(errorText(reason), t('Reminders')))
  const loadedNeedsYou = useRef(false)
  // The list arrives through a listener set up once per host, so it reads these as they are now.
  const latest = useRef({ ws })
  latest.current = { ws }
  const publishNeedsYou = (all: NeedsYouNotice[]) => {
    // Hosts before 1.1.0-rc.7 also send plan limits and new models; nothing here shows them.
    const list = shownNotices(all)
    // A notice read on the phone (or cleared anywhere) leaves the host's list, and its toast goes with it.
    const current = new Set(list.map((entry) => entry.id))
    for (const entry of shownIds.current) if (!current.has(entry.id)) notify.close(entry.id)
    const known = new Set(shownIds.current.map((entry) => entry.id))
    // What the host already listed when this app connected was news before it looked.
    const first = !loadedNeedsYou.current
    loadedNeedsYou.current = true
    shownIds.current = list
    for (const entry of list) {
      if (first || known.has(entry.id)) continue
      const reminder = routineReminder(entry) ? entry : null
      const news = Date.now() - entry.at < REMINDER_NEWS_MS && showsToast('routines')
      // A routine's reminder comes up as it fires, with its own Done and Snooze; one already listed stays quiet.
      if (reminder && news)
        notify.add<AppToastData>({
          id: entry.id,
          title: entry.title,
          description: entry.body === entry.title ? undefined : entry.body,
          type: 'info',
          timeout: TOAST_MS.input,
          priority: 'high',
          data: {
            icon: <BellRing size={16} />,
            onDismiss: () => dismissHost(entry.id),
            secondary: {
              label: t('Snooze 1 hour'),
              onClick: () => settleReminder(() => snoozeReminder(hostId, reminder, 'hour')),
            },
          },
          actionProps: { children: t('Done'), onClick: () => settleReminder(() => finishReminder(hostId, reminder)) },
        })
      // A wait that ended has nothing to finish or put off: it only opens the thread that asked.
      else if (!reminder && reminderNotice(entry) && news) {
        const open = () => {
          notify.close(entry.id)
          openFromAlert({ host: hostId, taskId: entry.taskId, noticeId: entry.id })
        }
        notify.add<AppToastData>({
          id: entry.id,
          title: entry.title,
          description: entry.body,
          type: 'info',
          timeout: TOAST_MS.input,
          priority: 'high',
          data: {
            icon: <BellRing size={16} />,
            onDismiss: () => dismissHost(entry.id),
            ...(entry.taskId ? { open } : {}),
          },
        })
      }
      // The host saw a review request for itself, so no thread event raised a banner for it: the app shows its own, once.
      else if (entry.kind === 'review' && entry.url && showsToast('reviews')) {
        const url = entry.url
        const open = () => {
          // The Pull requests page loads the editor, which the notification layer does not need until then.
          void import('../git/PullRequestsPage').then(({ showPullRequest }) =>
            showPullRequest(latest.current.ws, url, false),
          )
          notify.close(entry.id)
          dismissHost(entry.id)
        }
        notify.add<AppToastData>({
          id: entry.id,
          title: t('Review requested: {0}', { 0: entry.title }),
          timeout: TOAST_MS.error,
          type: 'info',
          priority: 'high',
          data: { onDismiss: () => dismissHost(entry.id), open },
          actionProps: { children: t('Open pull request'), onClick: open },
        })
      }
    }
  }
  useEffect(() => {
    let live = true
    loadedNeedsYou.current = false
    const take = (list: NeedsYouNotice[]) => {
      if (live) publishNeedsYou(list)
    }
    const off = on('notices:changed', take)
    const load = () => void invoke('notices.list').then(take, () => {})
    load()
    const reconnect = on('background:connection', ({ connected, resumed }) => {
      if (connected && !resumed) load()
    })
    return () => {
      live = false
      off()
      reconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [invoke, on] by design; the values it reads beyond these are current as of that run
  }, [invoke, on])
  // A notice about a chat that is on screen is stale.
  useEffect(() => {
    for (const entry of shownIds.current)
      if (entry.taskId && watching.current(entry.taskId, entry.sessionId)) {
        notify.close(entry.id)
        dismissHost(entry.id)
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [ws.ui.activeTaskId, ws.taskUi, ws.composing, ws.ui.sidebar, beside] by design; the values it reads beyond these are current as of that run
  }, [ws.ui.activeTaskId, ws.taskUi, ws.composing, ws.ui.sidebar, beside])
  // The window tells the desktop what the person is reading, so no system notification arrives about it while it shows,
  // even with another app in front; a hidden window shows nothing.
  const threadOnScreen = ws.ui.activeTaskId && !ws.composing && showsThread(ws.ui, false) ? ws.ui.activeTaskId : null
  useEffect(() => {
    const tell = () =>
      ramu.setOnScreen?.(
        document.visibilityState !== 'visible'
          ? []
          : [...(threadOnScreen ? [{ host: hostId, taskId: threadOnScreen }] : []), ...(beside ? [beside] : [])],
      )
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => {
      document.removeEventListener('visibilitychange', tell)
      ramu.setOnScreen?.([])
    }
  }, [hostId, threadOnScreen, beside])
  useEffect(() => {
    const offToast = ramu.on('notify:inapp', (notice) => {
      // No toast for the chat you are already looking at.
      const sameHost = !notice.hostId || notice.hostId === hostId
      const id = sameHost ? `agent:${notice.sessionId}` : `agent:${notice.hostId}:${notice.sessionId}`
      const dismiss = () => {
        if (sameHost) dismissHost(`agent:${notice.sessionId}`)
        else void invokerFor(notice.hostId!)('notices.dismiss', `agent:${notice.sessionId}`).catch(() => {})
      }
      if (watching.current(notice.taskId, notice.sessionId, notice.hostId)) {
        dismiss()
        return
      }
      const type = notice.kind === 'failed' ? 'error' : notice.kind === 'done' ? 'success' : 'info'
      // The same glyph the thread's row shows: it failed, it is done, or it needs you.
      const icon = (
        <StatusGlyph
          status={notice.kind === 'failed' ? 'failed' : notice.kind === 'done' ? 'done' : 'needs-you'}
          size={16}
          label={null}
        />
      )
      const openIt = () => {
        notify.close(id)
        openFromAlert({
          host: notice.hostId ?? hostId,
          taskId: notice.taskId,
          sessionId: notice.requestId ? (notice.requestSessionId ?? notice.sessionId) : notice.sessionId,
          ...(notice.requestId ? { requestId: notice.requestId } : {}),
          noticeId: `agent:${notice.sessionId}`,
        })
      }
      notify.add<AppToastData>({
        id,
        title: notice.title,
        description: notice.body,
        timeout:
          notice.kind === 'input'
            ? TOAST_MS.input
            : notice.kind === 'failed'
              ? TOAST_MS.error
              : TOAST_MS[type === 'success' ? 'success' : 'info'],
        type,
        priority: notice.kind === 'done' ? 'low' : 'high',
        data: { icon, onDismiss: () => dismiss(), open: openIt },
      })
    })
    const offOpen = ramu.on('notify:open', ({ taskId, sessionId }) =>
      openFromAlert({ host: hostId, taskId, sessionId }),
    )
    return () => {
      offToast()
      offOpen()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [ws] by design; the values it reads beyond these are current as of that run
  }, [ws])
  useEffect(() => {
    const receive = (event: Event) => {
      const { message, source } = (event as CustomEvent<Omit<Notification, 'id'>>).detail
      const id = `error:${source}:${message}`
      notify.add<AppToastData>({
        id,
        title: message,
        description: source,
        type: 'error',
        timeout: TOAST_MS.error,
        priority: 'high',
      })
    }
    window.addEventListener('ramu:notification', receive)
    listening = true
    for (const detail of pending.splice(0)) receive(new CustomEvent('ramu:notification', { detail }))
    return () => {
      listening = false
      window.removeEventListener('ramu:notification', receive)
    }
  }, [])
  return (
    <>
      <AppToaster label={t('Notifications')} closeLabel={t('Dismiss notification')} clearBottom={clearBottom} />
      <HostDownloadNotices />
    </>
  )
}
