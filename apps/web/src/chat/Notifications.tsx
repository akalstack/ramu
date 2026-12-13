import { openPage } from '../pages/openPage'
import { openThread } from '../navigation/openThread'
import { t, useLanguage } from '../i18n'
import { providerName } from '@ramu/shared/providers/providers'
import { UpdateNotices } from './UpdateNotices'
import { NewModelsDialog, showNewModels } from '../models/NewModelsDialog'
import { ProviderIcon } from '../models/ProviderIcon'
import { AppToaster, notify, type AppToastData } from '@/components/app-toaster'
import { StatusGlyph } from '@/components/status-glyph'
import { BellRing, MessageCircleQuestion } from '@/icons'
import { useEffect, useMemo, useRef } from 'react'
import { useAppSettings } from '../settings/AppSettings'
import { errorText } from '../lib/errors'
import { ramu, invokerFor } from '../ipc'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHostSelection } from '../workspace/HostSelection'
import { useHost } from '../workspace/HostProvider'
import { TOAST_MS, notices, useNotices, useStatusPanelOpen, useStatusPanelReach } from './notificationCenter'
import { noticeAction, type NeedsYouNotice } from '@ramu/shared/chat/notices'
import { routineReminder } from '@ramu/shared/reminders'
import { finishReminder, snoozeReminder } from '../needs-you/reminderActions'
import { showRoutine } from '../routines/routineLinks'
import { DEFAULT_NOTIFICATION_PREFERENCES, needsYouNoticeKind, type NoticeKind } from '@ramu/shared/chat/noticeRouting'
import { type ModelNotice } from '@ramu/shared/types'
import { showsThread } from '@ramu/shared/sections'
import { threadNoun } from '@ramu/shared/chat/threadNoun'
import { openAlert, type Alert } from './openAlert'
import { showUsage } from '../usage/showUsage'

type Notification = { id: string; message: string; source: string }

/** A reminder that fired this recently toasts when it reaches the app; older ones wait in the list and Needs you. */
const REMINDER_TOAST_WINDOW_MS = 10 * 60_000

const pending: Omit<Notification, 'id'>[] = []
let listening = false

/** How often this window asks whether its background service still runs an earlier release. */
const SERVICE_UPDATE_CHECK_MS = 5 * 60_000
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

/** Errors stay available until dismissed, without interrupting the workspace. */
export function Notifications() {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  // Needs you notices are the host's on screen; updates are every connected host's (UpdateNotices).
  const { id: hostId, invoke } = useHost()
  const { on } = useHostRuntime()
  const { preferences } = useAppSettings()
  const clearBottom = useStatusPanelReach()
  // The open notifications panel already shows these, so their toasts would repeat them on top of it.
  const centerOpen = useStatusPanelOpen('notifications')
  const centerList = useNotices()
  const listed = useMemo(
    () => new Set(centerOpen ? centerList.map((notice) => notice.id) : []),
    [centerOpen, centerList],
  )
  // Models providers started offering: one grouped notice, told once on every device and gone everywhere once dismissed.
  useEffect(() => {
    if (!preferences.newModelNotices) return
    let active = true
    const id = 'model-news'
    let shownKey = ''
    let latest: ModelNotice[] = []
    const hide = () => {
      notify.close(id)
      notices.remove(id)
    }
    const dismiss = () => {
      hide()
      shownKey = ''
      for (const notice of latest) void invoke('models.dismissNews', notice.provider, notice.model).catch(() => {})
    }
    const open = () => {
      const list = latest
      dismiss()
      showNewModels(list)
    }
    const accept = (list: ModelNotice[]) => {
      if (!active) return
      latest = list
      const key = list.map((notice) => `${notice.provider}:${notice.model}`).join('|')
      if (key === shownKey) return
      const before = new Set(shownKey.split('|'))
      const grown = list.some((notice) => !before.has(`${notice.provider}:${notice.model}`))
      shownKey = key
      if (!list.length) return hide()
      const providers = [...new Set(list.map((notice) => notice.provider))]
      const title =
        list.length === 1 ? t('New model: {0}', { '0': list[0]!.name }) : t('{0} new models', { '0': list.length })
      const names = list.map((notice) => notice.name)
      const shown = names.length > 3 ? [...names.slice(0, 3), t('{0} more', { '0': names.length - 3 })] : names
      const description =
        list.length === 1
          ? t('{0} offers it now. It is tagged New in the model list.', { '0': providerName(list[0]!.provider) })
          : `${shown.join(', ')}. ${t('Tagged New in the model list.')}`
      const icon = providers.length === 1 ? <ProviderIcon provider={providers[0]!} size={18} /> : undefined
      const toast = {
        title,
        description,
        data: { icon, onDismiss: dismiss } satisfies AppToastData,
        actionProps: { children: t('See models'), onClick: open },
      }
      // A smaller list (one dismissed elsewhere) updates the notice quietly; more models pop it up again.
      if (grown) notify.add<AppToastData>({ id, timeout: TOAST_MS.update, ...toast })
      else notify.update(id, toast)
      notices.add({
        id,
        title,
        description,
        type: 'info',
        icon,
        actionLabel: t('See models'),
        onAction: open,
        onDismiss: dismiss,
      })
    }
    const off = on('models:news', accept)
    void invoke('models.news')
      .then(accept)
      .catch(() => {})
    return () => {
      active = false
      off()
      hide()
    }
  }, [preferences.newModelNotices, invoke, on])
  useEffect(() => {
    let active = true
    const id = 'computer-use-update'
    let shown = ''
    const hide = () => {
      notify.close(id)
      notices.remove(id)
    }
    const check = async () => {
      try {
        const status = await ramu.invoke('computer.status')
        if (!active) return
        const update = status.appUpdate
        if (!update?.updateAvailable) {
          hide()
          shown = ''
          return
        }
        if (shown === update.supportedVersion) return
        shown = update.supportedVersion
        const title = t('Open Computer Use update available')
        const description = t('Version {0} is tested with this Ramu. Stop computer use before updating.', {
          0: update.supportedVersion,
        })
        const install = () => {
          notify.update(id, {
            type: 'loading',
            title: t('Updating {0}…', { 0: 'Open Computer Use' }),
            timeout: 0,
            actionProps: undefined,
          })
          void ramu
            .invoke('computer.installApps')
            .then(() => {
              hide()
              notify.add({
                type: 'success',
                title: t('{0} updated', { 0: 'Open Computer Use' }),
                timeout: TOAST_MS.success,
              })
            })
            .catch((reason) => {
              notify.update(id, {
                type: 'error',
                title: t('Could not update {0}', { 0: 'Open Computer Use' }),
                description: errorText(reason),
                timeout: TOAST_MS.error,
                actionProps: { children: t('Update'), onClick: install },
              })
            })
        }
        notify.add({
          id,
          title,
          description,
          timeout: TOAST_MS.update,
          actionProps: { children: t('Update'), onClick: install },
        })
        notices.add({ id, title, description, type: 'info', actionLabel: t('Update'), onAction: install })
      } catch {
        /* A disconnected host has no update status to report. */
      }
    }
    void check()
    const timer = setInterval(() => void check(), 60 * 60_000)
    return () => {
      active = false
      clearInterval(timer)
      hide()
    }
  }, [])
  useEffect(() => {
    // An app update leaves the background service on the release it started under until nothing is running, and a
    // view that needs something new fails meanwhile: one notice says so and restarts it at the person's choice.
    let active = true
    let shown = false
    const id = 'service-update'
    const hide = () => {
      shown = false
      notices.remove(id)
    }
    const restart = () =>
      void ramu.invoke('background.restartService', 'keep').then(
        () => void check(),
        (reason: unknown) => notifyError(errorText(reason)),
      )
    const check = async () => {
      const status = await ramu.invoke('background.status').catch(() => null)
      if (!active) return
      if (!status?.updateAvailable) return hide()
      if (shown) return
      shown = true
      notices.add({
        id,
        type: 'info',
        title: t('Restart Ramu’s service to finish updating'),
        description: t(
          'Ramu updated, but its background service still runs the earlier version, so some views can’t load yet. It restarts by itself once nothing is running.',
        ),
        actionLabel: t('Restart service'),
        onAction: restart,
      })
    }
    void check()
    const timer = setInterval(() => void check(), SERVICE_UPDATE_CHECK_MS)
    return () => {
      active = false
      clearInterval(timer)
      hide()
    }
  }, [])
  const watching = useRef<(taskId: string, sessionId: string) => boolean>(() => false)
  watching.current = (taskId, sessionId) => {
    if (ws.ui.activeTaskId !== taskId || ws.composing || !showsThread(ws.ui, false)) return false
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
    notices.remove(id)
    void invoke('notices.dismiss', id).catch(() => {})
  }
  // A toast, a system notification and an inbox row all open what they are about this one way.
  const openFromAlert = (alert: Alert) =>
    openAlert(alert, {
      select,
      dismiss: (host, id) =>
        host === hostId ? dismissHost(id) : void invokerFor(host)('notices.dismiss', id).catch(() => {}),
    })
  // The host that raised a notice decides where its kind goes, so muting is saved there.
  const setMuted = (kind: NoticeKind, muted: boolean) =>
    invoke('settings.app.get').then((saved) => {
      const current = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...saved.notifications }
      if (current.muted.includes(kind) === muted) return false
      const next = muted ? [...current.muted, kind] : current.muted.filter((entry) => entry !== kind)
      return invoke('settings.app.set', { ...saved, notifications: { ...current, muted: next } }).then(() => true)
    })
  // Muting says where it can be undone, so a kind silenced by mistake is not lost for good.
  const mute = (kind: NoticeKind) =>
    void setMuted(kind, true)
      .then((changed) => {
        if (!changed) return
        const id = `muted:${kind}`
        notify.add<AppToastData>({
          id,
          title: t('You won’t be told about this kind again'),
          description: t('Turn it back on in Settings → Notifications.'),
          type: 'info',
          timeout: TOAST_MS.input,
          data: {
            secondary: {
              label: t('Settings'),
              onClick: () => {
                notify.close(id)
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'notifications' } }))
              },
            },
          },
          actionProps: {
            children: t('Undo'),
            onClick: () => {
              notify.close(id)
              void setMuted(kind, false).catch((reason) => notifyError(errorText(reason)))
            },
          },
        })
      })
      .catch((reason) => notifyError(errorText(reason)))
  const shownNotices = useRef<NeedsYouNotice[]>([])
  // A reminder done or snoozed here leaves the host's list, which closes its toast and its row everywhere.
  const settleReminder = (work: () => Promise<void>) =>
    void work().catch((reason) => notifyError(errorText(reason), t('Reminders')))
  const loadedNeedsYou = useRef(false)
  // The list arrives through a listener set up once per host, so it reads these as they are now.
  const latest = useRef({ ws, muted: preferences.notifications.muted })
  latest.current = { ws, muted: preferences.notifications.muted }
  const publishNeedsYou = (list: NeedsYouNotice[]) => {
    // A notice read on the phone (or cleared anywhere) leaves the host's list, and its toast goes with it.
    const current = new Set(list.map((entry) => entry.id))
    for (const entry of shownNotices.current) if (!current.has(entry.id)) notify.close(entry.id)
    const known = new Set(shownNotices.current.map((entry) => entry.id))
    // What the host already listed when this app connected was news before it looked.
    const first = !loadedNeedsYou.current
    loadedNeedsYou.current = true
    shownNotices.current = list
    notices.setHost(
      list.map((entry): import('./notificationCenter').CenterNotice => {
        const pullRequest = !entry.taskId && entry.url
        // A reminder is about a routine, not a session: it opens its thread when it has one, else the routine.
        const open = () => {
          const { ws: current } = latest.current
          // The Pull requests page loads the editor, which the notification layer does not need until then.
          if (pullRequest)
            void import('../git/PullRequestsPage').then(({ showPullRequest }) =>
              showPullRequest(current, pullRequest, false),
            )
          else if (entry.kind === 'usage') showUsage()
          else if (entry.kind === 'artifact' && entry.artifactId) openPage(entry.artifactId, hostId)
          else if (entry.kind !== 'reminder')
            openFromAlert({ host: hostId, taskId: entry.taskId, sessionId: entry.sessionId, noticeId: entry.id })
          else if (entry.taskId) openThread(current, entry.taskId)
          else if (entry.routineId) showRoutine(current, entry.routineId)
          notify.close(entry.id)
          dismissHost(entry.id)
        }
        const reminder = routineReminder(entry) ? entry : null
        const done = reminder && (() => settleReminder(() => finishReminder(hostId, reminder)))
        const snooze = reminder && (() => settleReminder(() => snoozeReminder(hostId, reminder, 'hour')))
        // A routine's reminder comes up as it fires, with its own Done and Snooze; one already listed stays quiet.
        if (done && snooze && !known.has(entry.id) && Date.now() - entry.at < REMINDER_TOAST_WINDOW_MS)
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
              secondary: { label: t('Snooze 1 hour'), onClick: snooze },
            },
            actionProps: { children: t('Done'), onClick: done },
          })
        const kind = needsYouNoticeKind(entry.kind)
        const title = !pullRequest
          ? entry.title
          : entry.kind === 'check'
            ? t('Checks failed: {0}', { 0: entry.title })
            : t('Review requested: {0}', { 0: entry.title })
        // The one step that deals with it: Fix it starts or asks a thread, and the thread opens.
        const action = noticeAction(entry)
        const fix = () => {
          notify.close(entry.id)
          void invoke('notices.fix', entry.id)
            .then(({ taskId }) => {
              if (taskId) openThread(latest.current.ws, taskId)
            })
            .catch((reason) => notifyError(errorText(reason), t('Fix it')))
        }
        const about = entry.taskId ? latest.current.ws.task(entry.taskId) : undefined
        const openNoun = about ? threadNoun(about) : 'thread'
        const actionLabel =
          action === 'fix'
            ? t('Fix it')
            : action === 'usage'
              ? t('Open Usage')
              : pullRequest
                ? t('Open pull request')
                : entry.kind === 'reminder' || entry.kind === 'artifact'
                  ? t('Open')
                  : openNoun === 'chat'
                    ? t('Open chat')
                    : t('Open thread')
        const onAction = action === 'fix' ? fix : open
        // The host saw this for itself, so no thread event raised a banner for it: the app shows its own, once.
        if (
          (pullRequest || entry.kind === 'usage') &&
          kind &&
          !first &&
          !known.has(entry.id) &&
          !latest.current.muted.includes(kind)
        )
          notify.add<AppToastData>({
            id: entry.id,
            title,
            timeout: TOAST_MS.error,
            type: entry.kind === 'check' ? 'error' : 'info',
            priority: 'high',
            data: { onDismiss: () => dismissHost(entry.id), ...(action === 'fix' ? {} : { open: onAction }) },
            ...(action === 'fix' ? { actionProps: { children: actionLabel, onClick: onAction } } : {}),
          })
        return {
          id: entry.id,
          title,
          description: pullRequest ? undefined : entry.body,
          type:
            entry.kind === 'failed' || entry.kind === 'check' || entry.kind === 'incident'
              ? 'error'
              : entry.kind === 'done'
                ? 'success'
                : 'info',
          icon:
            entry.kind === 'input' ? (
              <MessageCircleQuestion size={16} />
            ) : entry.kind === 'reminder' ? (
              <BellRing size={16} />
            ) : undefined,
          at: entry.at,
          ...(done && snooze
            ? { actionLabel: t('Done'), onAction: done, secondaryLabel: t('Snooze 1 hour'), onSecondary: snooze }
            : { actionLabel, onAction }),
          ...(!(done && snooze) && kind
            ? {
                secondaryLabel: t("Don't tell me about this"),
                onSecondary: () => {
                  mute(kind)
                  dismissHost(entry.id)
                },
              }
            : {}),
          onDismiss: () => dismissHost(entry.id),
          ...(entry.taskId ? { taskId: entry.taskId, sessionId: entry.sessionId } : {}),
        }
      }),
    )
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
      notices.setHost([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [invoke, on] by design; the values it reads beyond these are current as of that run
  }, [invoke, on])
  // A notice about a chat that is on screen is stale. A usage notice is about the app, not the chat, and an incident
  // lasts until the live app answers again, so both stay.
  const noticeList = notices.list()
  useEffect(() => {
    for (const entry of shownNotices.current)
      if (entry.kind !== 'usage' && entry.kind !== 'incident' && watching.current(entry.taskId, entry.sessionId)) {
        notify.close(entry.id)
        dismissHost(entry.id)
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [ws.ui.activeTaskId, ws.taskUi, ws.composing, ws.ui.sidebar, noticeList] by design; the values it reads beyond these are current as of that run
  }, [ws.ui.activeTaskId, ws.taskUi, ws.composing, ws.ui.sidebar, noticeList])
  // The window tells the desktop what the person is reading, so no system notification arrives about it while it shows,
  // even with another app in front; a hidden window shows nothing.
  const threadOnScreen = ws.ui.activeTaskId && !ws.composing && showsThread(ws.ui, false) ? ws.ui.activeTaskId : null
  useEffect(() => {
    const tell = () =>
      ramu.setOnScreen?.(
        document.visibilityState !== 'visible' ? [] : threadOnScreen ? [{ host: hostId, taskId: threadOnScreen }] : [],
      )
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => {
      document.removeEventListener('visibilitychange', tell)
      ramu.setOnScreen?.([])
    }
  }, [hostId, threadOnScreen])
  useEffect(() => {
    const offToast = ramu.on('notify:inapp', (notice) => {
      // No toast for the chat you are already looking at.
      const sameHost = !notice.hostId || notice.hostId === hostId
      const id = sameHost ? `agent:${notice.sessionId}` : `agent:${notice.hostId}:${notice.sessionId}`
      const dismiss = () => {
        if (sameHost) dismissHost(`agent:${notice.sessionId}`)
        else void invokerFor(notice.hostId!)('notices.dismiss', `agent:${notice.sessionId}`).catch(() => {})
      }
      if (sameHost && watching.current(notice.taskId, notice.sessionId)) {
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
        data: { onDismiss: () => notices.remove(id) },
      })
      notices.add({ id, title: message, description: source, type: 'error' })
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
      <UpdateNotices providerChecks={preferences.providerUpdateChecks} />
      <NewModelsDialog />
      <AppToaster
        label={t('Notifications')}
        closeLabel={t('Dismiss notification')}
        clearBottom={clearBottom}
        listed={listed}
      />
    </>
  )
}
