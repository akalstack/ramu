import { useEffect, useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { routineReminder } from '@ramu/shared/reminders'
import { Button } from '@/components/desktop-button'
import { BellRing, ChevronDown } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { notifyError } from '../chat/Notifications'
import { showRoutine } from '../routines/routineLinks'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'
import { finishReminder, snoozeChoices, snoozeReminder } from './reminderActions'

/** Reminders from every connected host's routines, each with Done, Snooze and Open. Absent while there are none. */
export function Reminders() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const queries = useQueryClient()
  const { activeHost, select } = useHostSelection()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const lists = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'notices.list'),
      queryFn: () => queryInvokerFor(host)('notices.list'),
      // The host on screen says when its notices change; others are read again now and then.
      refetchInterval: host === activeHost ? false : 30_000,
    })),
  })
  useEffect(
    () => on('notices:changed', (list) => queries.setQueryData(ipcQueryKeyOn(activeHost, 'notices.list'), list)),
    [on, queries, activeHost],
  )
  const [busy, setBusy] = useState<string | null>(null)
  const reminders = hosts
    .flatMap((host, index) =>
      (lists[index]?.data ?? []).filter((notice) => notice.kind === 'reminder').map((notice) => ({ host, notice })),
    )
    .sort((a, b) => b.notice.at - a.notice.at)
  if (!reminders.length) return null
  const act = (host: string, notice: NeedsYouNotice, work: () => Promise<void>) => {
    setBusy(`${host}:${notice.id}`)
    void work()
      .then(() => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'notices.list') }))
      .catch((error) => notifyError(errorText(error), t('Reminders')))
      .finally(() => setBusy(null))
  }
  const open = (host: string, notice: NeedsYouNotice) => {
    if (notice.taskId) select(host, { kind: 'task', taskId: notice.taskId })
    else if (host === activeHost && notice.scheduleId) showRoutine(ws, notice.scheduleId)
    else select(host, { kind: 'host' })
  }
  const hostName = (host: string) =>
    computers.length > 1 ? computers.find((computer) => computer.id === host)?.name : undefined
  return (
    <section className="flex flex-col gap-2" aria-label={t('Reminders')}>
      <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Reminders')}</h2>
      <NeedsYouList>
        {reminders.map(({ host, notice }) => {
          const disabled = busy !== null || viewOnly
          return (
            <NeedsYouRow
              key={`${host}:${notice.id}`}
              mark={
                <NeedsYouMark tone="warn">
                  <BellRing />
                </NeedsYouMark>
              }
              title={notice.title}
              meta={[notice.body !== notice.title ? notice.body : '', hostName(host)].filter(Boolean).join(' · ')}
              at={notice.at}
              onOpen={() => open(host, notice)}
              actions={
                routineReminder(notice) && (
                  <>
                    <Button
                      size="xs"
                      disabled={disabled}
                      onClick={() => act(host, notice, () => finishReminder(host, notice))}
                    >
                      {t('Done')}
                    </Button>
                    <Menu
                      standard
                      label={t('Snooze')}
                      align="end"
                      disabled={disabled}
                      className="flex h-6 items-center gap-1 rounded-(--radius-s) px-2 text-caption text-soft hover:bg-hover hover:text-foreground"
                      icon={
                        <>
                          {t('Snooze')}
                          <ChevronDown size={12} aria-hidden />
                        </>
                      }
                      items={snoozeChoices().map(({ choice, label }) => ({
                        key: choice,
                        label,
                        onSelect: () => act(host, notice, () => snoozeReminder(host, notice, choice)),
                      }))}
                    />
                  </>
                )
              }
            />
          )
        })}
      </NeedsYouList>
    </section>
  )
}
