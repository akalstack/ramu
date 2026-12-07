import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/desktop-button'
import { AppWindow } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { openPage } from '../pages/openPage'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * What a pinned page raised with its notify capability (a budget passed, say), one row per page from every connected
 * host. Opening it opens the page, which puts the row away; Done puts it away without opening.
 */
export function ArtifactNotices() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const queries = useQueryClient()
  const viewOnly = useViewOnly()
  // The same reads Reminders makes, so the sections share one request per host and its updates.
  const lists = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'notices.list'),
      queryFn: () => queryInvokerFor(host)('notices.list'),
    })),
  })
  const notices = hosts
    .flatMap((host, index) =>
      (lists[index]?.data ?? [])
        .filter((notice) => notice.kind === 'artifact' && notice.artifactId)
        .map((notice) => ({ host, notice, artifactId: notice.artifactId! })),
    )
    .sort((a, b) => b.notice.at - a.notice.at)
  if (!notices.length) return null
  const hostName = (host: string) =>
    computers.length > 1 ? computers.find((computer) => computer.id === host)?.name : undefined
  const done = (host: string, id: string) =>
    void queryInvokerFor(host)('notices.dismiss', id)
      .then(() => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'notices.list') }))
      .catch(() => {})
  return (
    <section className="flex flex-col gap-2" aria-label={t('Pinned pages')}>
      <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Pinned pages')}</h2>
      <NeedsYouList>
        {notices.map(({ host, notice, artifactId }) => (
          <NeedsYouRow
            key={`${host}:${notice.id}`}
            mark={
              <NeedsYouMark tone="warn">
                <AppWindow />
              </NeedsYouMark>
            }
            title={notice.title}
            meta={[notice.body, hostName(host)].filter(Boolean).join(' · ')}
            at={notice.at}
            onOpen={() => openPage(artifactId, host)}
            actions={
              <>
                <Button size="xs" variant="ghost" onClick={() => openPage(artifactId, host)}>
                  {t('Open')}
                </Button>
                {!viewOnly && (
                  <Button size="xs" variant="ghost" onClick={() => done(host, notice.id)}>
                    {t('Done')}
                  </Button>
                )}
              </>
            }
          />
        ))}
      </NeedsYouList>
    </section>
  )
}
