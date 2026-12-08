import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { NO_PROJECT } from '@ramu/shared/types'
import { sortLiveCards } from '@ramu/shared/liveCard'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { Plus, Rocket } from '@/icons'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { HostProvider } from '../workspace/HostProvider'
import type { HostThreads } from '../work/hostThreads'
import { LiveCardView } from './LiveCard'
import { LiveAddressSection } from './LiveAddress'

/**
 * Work's live apps: one Live card per project that has a live address, a production deploy, an app on this computer or
 * a daily check, on every connected host, a down app first. **Add** sets a live address on a project that has none.
 * `project` is Work's project filter: null for all projects, or a project name.
 */
export function WorkLive({ sources, project }: { sources: HostThreads[]; project: string | null }) {
  useLanguage()
  const hosts = sources.filter((source) => source.store).map((source) => source.host)
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'deploy.cards'),
      queryFn: () => queryInvokerFor(host)('deploy.cards'),
      refetchInterval: 60_000,
      retry: false,
    })),
  })
  const queries = useQueryClient()
  const [adding, setAdding] = useState<{ host: string; projectId: string; name: string } | null>(null)
  const cards = hosts.flatMap((host, index) =>
    sortLiveCards(results[index]?.data ?? [])
      .filter((card) => project === null || card.projectName === project)
      .map((card) => ({ host, card })),
  )
  const shown = (host: string, card: LiveCard) => `${host}:${card.projectId}`
  const listed = new Set(cards.map(({ host, card }) => shown(host, card)))
  // Only a host that shows its cards here takes a new address: a viewer pairing reads none.
  const answered = (host: string) => results[hosts.indexOf(host)]?.isSuccess === true
  const addable: MenuEntry[] = sources.flatMap((source) =>
    source.store && answered(source.host)
      ? source.projects
          .filter((entry) => entry.id !== NO_PROJECT && !listed.has(`${source.host}:${entry.id}`))
          .map((entry) => ({
            key: `${source.host}:${entry.id}`,
            label: entry.name,
            onSelect: () => setAdding({ host: source.host, projectId: entry.id, name: entry.name }),
          }))
      : [],
  )
  const close = (host: string) => {
    setAdding(null)
    void queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'deploy.cards') })
  }
  if (project === NO_PROJECT || (!cards.length && !addable.length)) return null
  return (
    <section aria-label={t('Live apps')} className="mt-3 flex flex-col gap-2 border-t border-(--line) pt-3">
      <div className="flex min-h-7 items-center gap-2 px-2 text-caption font-medium text-muted-foreground">
        <Rocket size={14} aria-hidden />
        <h3 className="m-0 flex-1 text-caption font-medium">{t('Live apps')}</h3>
        {addable.length > 0 && (
          <Menu
            label={t('Add a live address')}
            align="end"
            items={addable}
            menuClassName="max-h-[60vh] overflow-auto"
            icon={<Plus size={14} aria-hidden />}
          />
        )}
      </div>
      {cards.length ? (
        cards.map(({ host, card }) => (
          <HostProvider key={shown(host, card)} hostId={host}>
            <LiveCardView card={card} />
          </HostProvider>
        ))
      ) : (
        <p className="m-0 px-2 text-caption text-muted-foreground">
          {t('Projects with a live address or a production deploy show here, with how their app is doing.')}
        </p>
      )}
      {adding && (
        <HostProvider hostId={adding.host}>
          <Dialog
            title={t('Live address · {0}', { 0: adding.name })}
            confirmLabel={t('Done')}
            cancellable={false}
            onConfirm={() => close(adding.host)}
            onCancel={() => close(adding.host)}
          >
            <LiveAddressSection projectId={adding.projectId} />
          </Dialog>
        </HostProvider>
      )}
    </section>
  )
}
