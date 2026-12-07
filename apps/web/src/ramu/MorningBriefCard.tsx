import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import {
  briefAlerts,
  briefEmpty,
  type BriefAlert,
  type BriefItem,
  type BriefPart,
  type MorningBrief,
} from '@ramu/shared/morningBrief'
import { Button } from '@/components/desktop-button'
import { CalendarClock, CircleAlert, Sunrise, Undo2, X } from '@/icons'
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
import { briefItemDetail, cleanupLine } from './briefText'
import { BriefAccountsPart } from './BriefAccountsPart'
import { showPullRequest } from '../git/PullRequestsPage'
import { showUsage } from '../usage/showUsage'

/** The brief is read again now and then, so a card left open keeps up with what finishes and starts. */
const BRIEF_REFRESH_MS = 60_000

/**
 * Today's morning brief from each of `hosts`, as cards: what needs a fix, the mail and meetings of the accounts the
 * person chose, what finished since the brief before, what is running, today's routines and, once a week, what cleanup
 * did. Every fact is the host's; only the mail's reasons and reply drafts are written by a model. Absent before the brief goes out and once the person puts it away.
 */
export function MorningBriefCards({ hosts, className }: { hosts: string[]; className?: string }) {
  useLanguage()
  const briefs = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.brief'),
      queryFn: () => queryInvokerFor(host)('threads.brief'),
      refetchInterval: BRIEF_REFRESH_MS,
    })),
  })
  const shown = hosts.flatMap((host, index) => {
    const brief = briefs[index]?.data
    return brief && !briefEmpty(brief) ? [{ host, brief }] : []
  })
  if (!shown.length) return null
  return (
    <div className={`flex flex-col gap-3 ${className ?? ''}`}>
      {shown.map(({ host, brief }) => (
        <BriefCard key={`${host}:${brief.day}`} host={host} brief={brief} named={hosts.length > 1} />
      ))}
    </div>
  )
}

function BriefCard({ host, brief, named }: { host: string; brief: MorningBrief; named: boolean }) {
  const queries = useQueryClient()
  const { select, activeHost } = useHostSelection()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const computers = useComputers()?.computers ?? []
  const name = named ? computers.find((computer) => computer.id === host)?.name : undefined
  const [busy, setBusy] = useState(false)
  const act = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .then(() => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'threads.brief') }))
      .catch((error) => notifyError(errorText(error), t('Morning brief')))
      .finally(() => setBusy(false))
  }
  const open = (item: BriefItem) => select(host, { kind: 'task', taskId: item.taskId })
  // What the host saw for itself, each with the one step that deals with it.
  const alertTitle = (alert: BriefAlert) =>
    alert.kind === 'check'
      ? t('Checks failed: {0}', { 0: alert.title })
      : alert.kind === 'review'
        ? t('Review requested: {0}', { 0: alert.title })
        : alert.title
  const openAlert = (alert: BriefAlert) => {
    if (alert.kind === 'usage') showUsage()
    else if (alert.url && host === activeHost) showPullRequest(ws, alert.url, false)
    else if (alert.taskId) select(host, { kind: 'task', taskId: alert.taskId })
    else select(host, { kind: 'host' })
  }
  const fix = (alert: BriefAlert) =>
    act(async () => {
      const { taskId } = await invokeOn(host, 'notices.fix', alert.id)
      if (taskId) select(host, { kind: 'task', taskId })
    })
  const alertAction = (alert: BriefAlert) =>
    alert.action === 'fix' ? (
      !viewOnly && (
        <Button size="xs" disabled={busy} onClick={() => fix(alert)}>
          {t('Fix it')}
        </Button>
      )
    ) : (
      <Button variant="ghost" size="xs" onClick={() => openAlert(alert)}>
        {alert.action === 'usage' ? t('Open Usage') : alert.action === 'review' ? t('Review') : t('Open')}
      </Button>
    )
  const alerts = briefAlerts(brief)
  const part = (label: string, entry: BriefPart) =>
    entry.count > 0 && (
      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 text-caption font-medium text-muted-foreground">
          {label} · {entry.count}
        </h3>
        <NeedsYouList>
          {entry.items.map((item) => (
            <NeedsYouRow
              key={item.taskId}
              title={item.title}
              meta={[briefItemDetail(item), item.project].filter(Boolean).join(' · ')}
              at={item.at}
              onOpen={() => open(item)}
              actions={
                <Button variant="ghost" size="xs" onClick={() => open(item)}>
                  {t('Open')}
                </Button>
              }
              actionsOnHover
            />
          ))}
        </NeedsYouList>
        {entry.count > entry.items.length && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('+{0} more', { 0: entry.count - entry.items.length })}
          </p>
        )}
      </div>
    )
  return (
    <section
      aria-label={t('Morning brief')}
      className="flex flex-col gap-4 rounded-(--radius-m) border border-(--line) bg-canvas p-4"
    >
      <header className="flex items-center gap-2">
        <NeedsYouMark tone="ok">
          <Sunrise />
        </NeedsYouMark>
        <h2 className="m-0 flex-1 truncate text-body font-medium">
          {t('Morning brief')}
          {name ? <span className="text-muted-foreground"> · {name}</span> : null}
        </h2>
        {!viewOnly && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Dismiss')}
            title={t('Dismiss')}
            disabled={busy}
            onClick={() => act(() => invokeOn(host, 'threads.dismissBrief', brief.day))}
          >
            <X size={14} />
          </Button>
        )}
      </header>
      {alerts.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 text-caption font-medium text-muted-foreground">
            {t('Needs a fix')} · {alerts.length}
          </h3>
          <NeedsYouList>
            {alerts.map((alert) => (
              <NeedsYouRow
                key={alert.id}
                mark={
                  <NeedsYouMark tone={alert.kind === 'review' ? undefined : 'bad'}>
                    <CircleAlert />
                  </NeedsYouMark>
                }
                title={alertTitle(alert)}
                meta={alert.kind === 'check' || alert.kind === 'review' ? undefined : alert.body}
                at={alert.at}
                onOpen={() => openAlert(alert)}
                actions={alertAction(alert)}
              />
            ))}
          </NeedsYouList>
        </div>
      )}
      {brief.accounts && (brief.accounts.items.length > 0 || brief.accounts.failed.length > 0) && (
        <BriefAccountsPart
          accounts={brief.accounts}
          hostName={name}
          busy={busy}
          viewOnly={viewOnly}
          act={act}
          host={host}
          openChat={(taskId) => select(host, { kind: 'task', taskId })}
        />
      )}
      {part(t('Finished since the last brief'), brief.finished)}
      {part(t('Running now'), brief.running)}
      {brief.routines.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 text-caption font-medium text-muted-foreground">{t('Today’s routines')}</h3>
          <NeedsYouList>
            {brief.routines.map((routine) => (
              <NeedsYouRow
                key={routine.routineId}
                mark={
                  <NeedsYouMark>
                    <CalendarClock />
                  </NeedsYouMark>
                }
                title={routine.name}
                trailing={
                  <span className="flex-none text-caption text-muted-foreground tabular-nums">
                    {new Date(routine.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </span>
                }
                onOpen={() =>
                  host === activeHost ? showRoutine(ws, routine.routineId) : select(host, { kind: 'host' })
                }
              />
            ))}
          </NeedsYouList>
        </div>
      )}
      {brief.cleanup && (
        <div className="flex min-h-7 items-center gap-2 text-caption text-muted-foreground">
          <span className="min-w-0 flex-1">{cleanupLine(brief.cleanup)}</span>
          {brief.cleanup.undoable > 0 && !viewOnly && (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              title={t('Bring back the threads cleanup archived this week')}
              onClick={() => act(() => invokeOn(host, 'threads.undoCleanup'))}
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
