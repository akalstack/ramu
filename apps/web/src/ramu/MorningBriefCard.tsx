import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { BriefAlert } from '@ramu/shared/morningBrief'
import { briefSummary, combineBriefs } from '@ramu/shared/combinedBrief'
import { Button } from '@/components/desktop-button'
import { CalendarClock, ChevronRight, CircleAlert, CircleCheck, Sunrise, Undo2, X } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { invokeOn } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { showRoutine } from '../routines/routineLinks'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from '../needs-you/NeedsYouParts'
import { briefItemMeta, cleanupLine } from './briefText'
import { showThreads } from '../sidebar/threadFilters'
import { BriefAccountsPart } from './BriefAccountsPart'
import { showPullRequest } from '../git/PullRequestsPage'
import { showUsage } from '../usage/showUsage'

/** The brief is read again now and then, so a card left open keeps up with what finishes and starts. */
const BRIEF_REFRESH_MS = 60_000

/** Every given host's brief, combined into one card, or null while none has one. */
export function useCombinedBrief(hosts: string[]) {
  const briefs = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.brief'),
      queryFn: () => queryInvokerFor(host)('threads.brief'),
      refetchInterval: BRIEF_REFRESH_MS,
    })),
  })
  return combineBriefs(
    hosts.flatMap((host, index) => {
      const brief = briefs[index]?.data
      return brief ? [{ host, brief }] : []
    }),
  )
}

/** The brief's one line: "1 needs you · 3 finished since yesterday · 2 running", and how many hosts it covers. */
export function briefLine(card: NonNullable<ReturnType<typeof combineBriefs>>) {
  const summary = briefSummary(card)
    .map((part) => t(part.label, part.values))
    .join(' · ')
  return card.hosts > 1 && summary ? t('{0}, across {1} hosts', { 0: summary, 1: card.hosts }) : summary
}

/**
 * Today's morning brief from every host in `hosts`, as one compact card as wide as the chat: one line of counts, then
 * what needs the person first (threads waiting on them and what needs a fix), the mail and meetings of the accounts the
 * person chose, a few of the newest finished threads each with its outcome, today's routines and one line of what
 * cleanup did. Every fact is the hosts'; only the
 * mail's reasons and reply drafts are written by a model. Absent before a brief goes out and once it is put away,
 * which puts it away on every host.
 */
export function MorningBriefCard({ hosts }: { hosts: string[] }) {
  useLanguage()
  const queries = useQueryClient()
  const { select, activeHost } = useHostSelection()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const computers = useComputers()?.computers ?? []
  const [busy, setBusy] = useState(false)
  const card = useCombinedBrief(hosts)
  if (!card) return null
  // Rows name their host only when the card's rows come from more than one.
  const many = card.hosts > 1
  const hostName = (host: string) => (many ? computers.find((computer) => computer.id === host)?.name : undefined)
  const act = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .then(() =>
        Promise.all(hosts.map((host) => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'threads.brief') }))),
      )
      .catch((error) => notifyError(errorText(error), t('Morning brief')))
      .finally(() => setBusy(false))
  }
  const alertTitle = (alert: BriefAlert) =>
    alert.kind === 'check'
      ? t('Checks failed: {0}', { 0: alert.title })
      : alert.kind === 'review'
        ? t('Review requested: {0}', { 0: alert.title })
        : alert.title
  const openAlert = (host: string, alert: BriefAlert) => {
    if (alert.kind === 'usage') showUsage()
    else if (alert.url && host === activeHost) showPullRequest(ws, alert.url, false)
    else if (alert.taskId) select(host, { kind: 'task', taskId: alert.taskId })
    else select(host, { kind: 'host' })
  }
  const fix = (host: string, alert: BriefAlert) =>
    act(async () => {
      const { taskId } = await invokeOn(host, 'notices.fix', alert.id)
      if (taskId) select(host, { kind: 'task', taskId })
    })
  const alertAction = (host: string, alert: BriefAlert) =>
    alert.action === 'fix' ? (
      !viewOnly && (
        <Button size="xs" disabled={busy} onClick={() => fix(host, alert)}>
          {t('Fix it')}
        </Button>
      )
    ) : (
      <Button variant="ghost" size="xs" onClick={() => openAlert(host, alert)}>
        {alert.action === 'usage' ? t('Open Usage') : alert.action === 'review' ? t('Review') : t('Open')}
      </Button>
    )
  const line = briefLine(card)
  const link = (label: string, onClick: () => void) => (
    <Button variant="link" size="xs" className="h-auto gap-0.5 p-0 text-caption" onClick={onClick}>
      {label}
      <ChevronRight size={12} />
    </Button>
  )
  return (
    <section
      aria-label={t('Morning brief')}
      className="morning-brief flex w-full min-w-0 flex-col gap-3 rounded-(--radius-m) border border-(--line) bg-surface p-4 text-left"
    >
      <header className="flex items-center gap-2">
        <NeedsYouMark tone="ok">
          <Sunrise />
        </NeedsYouMark>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="m-0 truncate text-body font-medium">{t('Morning brief')}</h2>
          {line && <p className="m-0 text-caption text-muted-foreground">{line}</p>}
        </div>
        {!viewOnly && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Dismiss')}
            title={t('Dismiss')}
            disabled={busy}
            onClick={() =>
              act(() => Promise.all(card.days.map(({ host, day }) => invokeOn(host, 'threads.dismissBrief', day))))
            }
          >
            <X size={14} />
          </Button>
        )}
      </header>
      {card.waiting.length > 0 && (
        <NeedsYouList label={t('Needs you')}>
          {card.waiting.map(({ host, item }) => (
            <NeedsYouRow
              key={`${host}:${item.taskId}`}
              mark={
                <NeedsYouMark tone={item.kind === 'waiting' ? 'warn' : item.kind === 'failed' ? 'bad' : undefined}>
                  <CircleAlert />
                </NeedsYouMark>
              }
              title={item.title}
              wrapTitle
              meta={briefItemMeta(item, hostName(host))}
              at={item.at}
              onOpen={() => select(host, { kind: 'task', taskId: item.taskId })}
            />
          ))}
        </NeedsYouList>
      )}
      {card.waitingCount > card.waiting.length &&
        link(t('All {0} in Needs you', { 0: card.waitingCount }), () => ws.showSection('needs-you', null))}
      {card.alerts.length > 0 && (
        <NeedsYouList label={t('Needs a fix')}>
          {card.alerts.map(({ host, alert }) => (
            <NeedsYouRow
              key={`${host}:${alert.id}`}
              mark={
                <NeedsYouMark tone={alert.kind === 'review' ? undefined : 'bad'}>
                  <CircleAlert />
                </NeedsYouMark>
              }
              title={alertTitle(alert)}
              meta={[alert.kind === 'check' || alert.kind === 'review' ? '' : alert.body, hostName(host)]
                .filter(Boolean)
                .join(' · ')}
              at={alert.at}
              onOpen={() => openAlert(host, alert)}
              actions={alertAction(host, alert)}
            />
          ))}
        </NeedsYouList>
      )}
      {card.accounts.map(({ host, accounts }) => (
        <BriefAccountsPart
          key={host}
          accounts={accounts}
          hostName={hostName(host)}
          busy={busy}
          viewOnly={viewOnly}
          act={act}
          host={host}
          openChat={(taskId) => select(host, { kind: 'task', taskId })}
        />
      ))}
      {card.finished.length > 0 && (
        <NeedsYouList label={t('Finished since yesterday')}>
          {card.finished.map(({ host, item }) => (
            <NeedsYouRow
              key={`${host}:${item.taskId}`}
              mark={
                <NeedsYouMark tone="ok">
                  <CircleCheck />
                </NeedsYouMark>
              }
              title={item.title}
              wrapTitle
              meta={briefItemMeta(item, hostName(host))}
              metaTitle={item.outcome}
              at={item.at}
              onOpen={() => select(host, { kind: 'task', taskId: item.taskId })}
            />
          ))}
        </NeedsYouList>
      )}
      {(card.finishedCount > card.finished.length || card.runningCount > 0) && (
        // The lists themselves are in Threads, filtered, rather than repeated here.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {/* Finished threads are both waiting for review and done, so the full list is every thread's. */}
          {card.finishedCount > card.finished.length &&
            link(t('All {0} finished in Threads', { 0: card.finishedCount }), () => showThreads({ status: 'all' }))}
          {card.runningCount > 0 &&
            link(t('{0} running in Threads', { 0: card.runningCount }), () => showThreads({ status: 'active' }))}
        </div>
      )}
      {card.routines.length > 0 && (
        <NeedsYouList label={t('Today’s routines')}>
          {card.routines.map(({ host, routine }) => (
            <NeedsYouRow
              key={`${host}:${routine.routineId}`}
              mark={
                <NeedsYouMark>
                  <CalendarClock />
                </NeedsYouMark>
              }
              title={routine.name}
              meta={hostName(host)}
              trailing={
                <span className="flex-none text-caption text-muted-foreground tabular-nums">
                  {new Date(routine.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </span>
              }
              onOpen={() => (host === activeHost ? showRoutine(ws, routine.routineId) : select(host, { kind: 'host' }))}
            />
          ))}
        </NeedsYouList>
      )}
      {card.cleanup && (
        <div className="flex min-h-7 items-center gap-2 text-caption text-muted-foreground">
          <span className="min-w-0 flex-1">{cleanupLine(card.cleanup)}</span>
          {card.cleanup.undoHosts.length > 0 && !viewOnly && (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              title={t('Bring back the threads cleanup archived this week')}
              onClick={() =>
                act(() => Promise.all(card.cleanup!.undoHosts.map((host) => invokeOn(host, 'threads.undoCleanup'))))
              }
            >
              <Undo2 data-icon="inline-start" />
              {t('Undo')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
