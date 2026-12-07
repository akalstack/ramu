import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/desktop-button'
import { Rocket } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * Live apps that stopped answering, from every connected host: each with **Open** for the thread Ramu started about it
 * and **Fix it**, which asks that thread to fix the app. The item goes once the address answers again.
 */
export function LiveIncidents() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const queries = useQueryClient()
  const { select } = useHostSelection()
  const viewOnly = useViewOnly()
  // The same reads Reminders makes, so the two share one request per host.
  const lists = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'notices.list'),
      queryFn: () => queryInvokerFor(host)('notices.list'),
    })),
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const incidents = hosts
    .flatMap((host, index) =>
      (lists[index]?.data ?? []).filter((notice) => notice.kind === 'incident').map((notice) => ({ host, notice })),
    )
    .sort((a, b) => b.notice.at - a.notice.at)
  if (!incidents.length) return null
  const hostName = (host: string) =>
    computers.length > 1 ? computers.find((computer) => computer.id === host)?.name : undefined
  const fix = (host: string, id: string, projectId: string) => {
    setBusy(`${host}:${id}`)
    void queryInvokerFor(host)('deploy.fixIncident', projectId)
      .then(() => {
        setAsked((current) => new Set(current).add(`${host}:${id}`))
        void queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'deploy.cards') })
      })
      .catch((error) => notifyError(errorText(error), t('Live app')))
      .finally(() => setBusy(null))
  }
  return (
    <section className="flex flex-col gap-2" aria-label={t('Live apps down')}>
      <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Live apps down')}</h2>
      <NeedsYouList>
        {incidents.map(({ host, notice }) => {
          const key = `${host}:${notice.id}`
          return (
            <NeedsYouRow
              key={key}
              mark={
                <NeedsYouMark tone="bad">
                  <Rocket />
                </NeedsYouMark>
              }
              title={notice.title}
              meta={[notice.body, hostName(host)].filter(Boolean).join(' · ')}
              at={notice.at}
              onOpen={() => select(host, { kind: 'task', taskId: notice.taskId, section: 'needs-you' })}
              actions={
                <>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => select(host, { kind: 'task', taskId: notice.taskId, section: 'needs-you' })}
                  >
                    {t('Open')}
                  </Button>
                  {notice.projectId && !viewOnly && (
                    <Button
                      size="xs"
                      disabled={busy !== null || asked.has(key)}
                      onClick={() => fix(host, notice.id, notice.projectId!)}
                    >
                      {asked.has(key) ? t('Asked to fix it') : t('Fix it')}
                    </Button>
                  )}
                </>
              }
            />
          )
        })}
      </NeedsYouList>
    </section>
  )
}
