import { isConversation } from '@ramu/shared/chat/conversations'
import { useState, type ReactNode } from 'react'
import type { Task } from '@ramu/shared/types'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { followTargets, offersStopReporting, reportsBackTo } from '@ramu/shared/workspace/followTargets'
import { MessageSquareOff, MessageSquareShare } from '@/icons'
import { Combobox } from '@/components/combobox'
import { afterMenuCloses, Dialog, type MenuEntry } from '../Menu'
import { t } from '../i18n'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import type { ramu } from '../ipc'
import type { WorkspaceApi } from './workspace'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'

/**
 * Stops a thread reporting back to the threads it reports to: it becomes the person's own thread, and their agents are
 * told so they do not wait for it.
 */
export function stopReporting(invoke: typeof ramu.invoke, taskId: string, label: string): void {
  void invoke('threads.stopReporting', taskId).catch((error: unknown) => notifyError(errorText(error), label))
}

/** "Reports to ‹thread›" with **Stop reporting back**, in the menu of a thread that reports to a thread on its host. */
export function reportBackEntries(task: Task, invoke: typeof ramu.invoke, canWrite: () => boolean): MenuEntry[] {
  if (!offersStopReporting(task, threadLifecycle(task, task.goalState, task.lifecycle))) return []
  const to = reportsBackTo(task)
  return [
    { key: 'reports-sep', separator: true },
    {
      key: 'reports-to',
      heading: t('Reports to {0}', { '0': to.map((entry) => entry.title ?? t('another thread')).join(', ') }),
    },
    {
      key: 'stop-reporting',
      label: (
        <>
          <MessageSquareOff size={14} /> {t('Stop reporting back')}
        </>
      ),
      title: t('It becomes your own thread and keeps running if the thread that started it stops'),
      onSelect: () => {
        if (canWrite()) stopReporting(invoke, task.id, t('Stop reporting back'))
      },
    },
  ]
}

/**
 * The same part for a thread of any host's list: `store` reads that host's store as the menu opens, so a row does not
 * follow every change to the list.
 */
export function useFollowMenu(
  task: Task,
  store: () => Pick<WorkspaceApi, 'tasks' | 'projectOf'> | null,
  invoke: typeof ramu.invoke,
): { entries: () => MenuEntry[]; dialog: ReactNode } {
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A chat is the one reported to, so it has no reports of its own to send elsewhere.
  if (viewOnly || isConversation(task)) return { entries: () => [], dialog: null }
  const follow = (followerId: string) => invoke('threads.follow', task.id, followerId)
  const targetsNow = () => followTargets(task, store()?.tasks ?? [])
  const stopOrSeparator = (): MenuEntry[] => {
    const stop = reportBackEntries(task, invoke, canWrite)
    return stop.length ? stop : [{ key: 'follow-sep', separator: true }]
  }
  const entries = (targets = targetsNow()): MenuEntry[] => [
    ...stopOrSeparator(),
    {
      key: 'follow',
      label: (
        <>
          <MessageSquareShare size={14} /> {t('Follow in project…')}
        </>
      ),
      title: t('Send its reports to a project or another thread'),
      submenu: [
        ...targets.chats.map((chat) => ({
          key: `follow:${chat.id}`,
          label: chat.title,
          ...(chat.channel && !chat.channel.inApp ? { title: chat.channel.name } : {}),
          onSelect: () => {
            if (canWrite())
              void follow(chat.id).catch((reason: unknown) => notifyError(errorText(reason), t('Follow in project…')))
          },
        })),
        ...(targets.chats.length ? [{ key: 'follow-other-sep', separator: true as const }] : []),
        {
          key: 'follow-other',
          label: t('Another thread…'),
          disabled: !targets.threads.length,
          onSelect: () => {
            if (!canWrite()) return
            setPicked('')
            setError(null)
            afterMenuCloses(() => setPicking(true))
          },
        },
      ],
    },
  ]
  const dialog = picking ? (
    <Dialog
      title={t('Follow in another thread')}
      confirmLabel={busy ? t('Following…') : t('Follow')}
      confirmDisabled={!picked || busy}
      busy={busy}
      error={error}
      onCancel={() => setPicking(false)}
      onConfirm={() => {
        if (!canWrite() || !picked) return
        setBusy(true)
        void follow(picked)
          .then(() => setPicking(false))
          .catch((reason: unknown) => setError(errorText(reason)))
          .finally(() => setBusy(false))
      }}
    >
      <p className="m-0 mb-3 text-caption text-muted-foreground">
        {t('Its reports go to the thread you pick, as well as any it reports to now.')}
      </p>
      <Combobox
        label={t('Thread')}
        value={picked}
        placeholder={t('Pick a thread')}
        searchPlaceholder={t('Search threads…')}
        options={targetsNow().threads.map((entry) => ({
          value: entry.id,
          label: entry.title,
          ...(store()?.projectOf(entry.id)?.name ? { detail: store()!.projectOf(entry.id)!.name } : {}),
        }))}
        onChange={setPicked}
      />
    </Dialog>
  ) : null
  return { entries: () => entries(), dialog }
}
