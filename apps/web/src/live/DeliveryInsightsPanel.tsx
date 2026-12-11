import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  BOUNCE_LABELS,
  INSIGHT_WINDOWS,
  checkTiming,
  insightRows,
  type InsightWindow,
} from '@ramu/shared/deliveryInsights'
import { ContentSkeleton } from '@/components/content-skeleton'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useLoadState } from '../lib/useLoadState'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/**
 * Delivery insights for each of a project's repositories: how long work waits in line and in its checks, why it went
 * back, the slowest checks and the flaky tests, over the last 7 or 30 days.
 */
export function DeliveryInsightsPanel({ projectId }: { projectId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const [days, setDays] = useState<InsightWindow>(7)
  const repos = ws.repos[projectId] ?? []
  if (!repos.length) return null
  return (
    <div className="flex flex-col gap-2" aria-label={t('Delivery insights')} data-delivery-insights>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-control">{t('Delivery insights')}</span>
        <SegmentedControl
          aria-label={t('Period')}
          value={[String(days)]}
          onValueChange={(values) => values[0] && setDays(Number(values[0]) as InsightWindow)}
        >
          {INSIGHT_WINDOWS.map((window) => (
            <SegmentedItem key={window} value={String(window)}>
              {t('{0} days', { 0: window })}
            </SegmentedItem>
          ))}
        </SegmentedControl>
      </div>
      {repos.map((repo) => (
        <RepoInsights key={repo.id} repoId={repo.id} name={repos.length > 1 ? repo.name : null} days={days} />
      ))}
    </div>
  )
}

function RepoInsights({ repoId, name, days }: { repoId: string; name: string | null; days: InsightWindow }) {
  const host = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ship.insights', repoId, days),
    queryFn: () => host.invoke('ship.insights', repoId, days),
    staleTime: 60_000,
    retry: false,
    // The other window's numbers stay shown in place while these are read.
    placeholderData: (previous) => previous,
  })
  const data = query.data
  const load = useLoadState({ hasData: !!data, loading: query.isFetching, error: query.isError })
  if (load.state === 'first-load') return load.skeleton ? <ContentSkeleton rows={3} /> : null
  if (load.state === 'error')
    return (
      <p role="alert" className="m-0 text-caption text-bad">
        {errorText(query.error)}
      </p>
    )
  if (!data) return null
  const rows = insightRows(data, t)
  return (
    <section
      className="flex flex-col gap-1.5 rounded-(--radius-s) bg-fill p-2"
      aria-label={name ?? t('Delivery insights')}
      aria-busy={load.refreshing || undefined}
    >
      {name && <span className="text-caption font-medium">{name}</span>}
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-caption">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="m-0 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <List title={t('Why work went back')} empty={t('Nothing went back.')}>
        {data.bounces.map((bounce) => (
          <li key={bounce.reason} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate">{t(BOUNCE_LABELS[bounce.reason])}</span>
            <span className="flex-none tabular-nums">{bounce.count}</span>
          </li>
        ))}
      </List>
      <List title={t('Slowest checks')} empty={t('No checks ran.')}>
        {data.slowestChecks.map((check) => (
          <li key={check.command} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate font-mono" title={check.command}>
              {check.command}
            </span>
            <span className="flex-none text-muted-foreground tabular-nums">{checkTiming(check, t)}</span>
          </li>
        ))}
      </List>
      <List title={t('Flaky tests')} empty={t('No flaky tests.')}>
        {data.flakyTests.map((test) => (
          <li key={test.name} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate font-mono" title={test.name}>
              {test.name}
            </span>
            <span className="flex-none text-muted-foreground tabular-nums">
              {t(test.count === 1 ? '{0} time' : '{0} times', { 0: test.count })}
            </span>
          </li>
        ))}
      </List>
    </section>
  )
}

function List({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div className="flex flex-col gap-0.5 text-caption">
      <span className="text-muted-foreground">{title}</span>
      {children.length ? <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{children}</ul> : <span>{empty}</span>}
    </div>
  )
}
