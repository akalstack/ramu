import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { deliverySummary, type DeliveryMode } from '@ramu/shared/ship'
import type { Task } from '@ramu/shared/types'
import { Check, CircleX, FileDiff, GitMerge, GitPullRequest, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { SplitButton } from '@/components/split-button'
import { ipcQueryKeyOn } from '../../../dataQueries'
import { t, useLanguage } from '../../../i18n'
import { useHost } from '../../../workspace/HostProvider'
import {
  DELIVER_MODES,
  clearDeliveryError,
  deliverThread,
  type PendingDelivery,
} from '../../../workspace/deliverThread'
import { DeliveryCardView } from './DeliveryCard'
import { LandingPreviewDialog } from '../../../live/LandingPreviewDialog'

/**
 * What Deliver does in this thread's project by default and why: the mode, and the line naming it with who decided it
 * ("Approved pull request (you merge) · Set by you"), with the note when `ramu.json` overrides what the person chose.
 */
export function useDeliverMode(projectId: string | undefined): {
  mode: DeliveryMode | undefined
  summary: ReturnType<typeof deliverySummary> | null
} {
  const host = useHost()
  const status = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ship.project', projectId),
    queryFn: () => host.invoke('ship.project', projectId!),
    staleTime: 5 * 60_000,
    retry: false,
    enabled: !!projectId,
  })
  const delivery = status.data?.delivery
  return { mode: status.data?.deliverMode, summary: delivery ? deliverySummary(delivery, t) : null }
}

/** Deliver's tooltip: what it does here and why, or the general words on a host that does not say. */
export function deliverTitle(summary: ReturnType<typeof deliverySummary> | null): string {
  if (!summary) return t('Deliver this thread along the project’s delivery')
  return [t('Deliver: {0}', { 0: summary.text }), summary.overridden].filter(Boolean).join('\n')
}

/** The Deliver menu's choices, the project's own mode first and marked. */
export function deliverMenu(mode: DeliveryMode | undefined, deliver: (mode: DeliveryMode) => void) {
  const order: DeliveryMode[] = ['merge', 'push', 'pr']
  return order.map((choice) => ({
    key: `deliver:${choice}`,
    label: (
      <>
        {choice === 'pr' ? <GitPullRequest size={14} /> : <GitMerge size={14} />}
        {t(DELIVER_MODES[choice].label)}
      </>
    ),
    selected: choice === (mode ?? 'pr'),
    onSelect: () => deliver(choice),
  }))
}

/**
 * The end of a thread's conversation, where the person's eyes are when its work is done: **Ready to deliver** with a
 * one-line summary and Deliver, and the moment Deliver is pressed, the Delivering card in the same place, so nothing
 * jumps when the host's card takes over.
 */
export function DeliverFooter({
  task,
  pending,
  filesChanged,
}: {
  task: Task
  pending: PendingDelivery | undefined
  filesChanged: number | null
}) {
  useLanguage()
  const { invoke } = useHost()
  const { mode, summary: delivery } = useDeliverMode(task.projectId)
  const [previewing, setPreviewing] = useState(false)
  if (pending && !pending.error)
    return (
      <div data-delivery-pending>
        <DeliveryCardView
          entries={[{ step: 'requested', by: 'person', at: pending.at }]}
          deliveryId="pending"
          task={task}
          controls={false}
        />
      </div>
    )
  const deliver = (chosen?: DeliveryMode) => {
    clearDeliveryError(task.id)
    void deliverThread(invoke, task.id, chosen).catch(() => {})
  }
  const verified = !!task.lifecycle?.verified
  const commits = task.lifecycle?.undelivered?.commits ?? 0
  const summary = [
    filesChanged !== null
      ? t(filesChanged === 1 ? '{0} file changed' : '{0} files changed', { 0: filesChanged })
      : commits
        ? t(commits === 1 ? '{0} commit' : '{0} commits', { 0: commits })
        : null,
    verified ? t('Checks passed') : t('Checks not run yet'),
    delivery ? delivery.text : t(DELIVER_MODES[mode ?? 'pr'].target),
  ].filter(Boolean)
  return (
    <section
      className="my-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-(--radius-s) border border-line px-3 py-2 text-control"
      aria-label={t('Ready to deliver')}
      data-ready-to-deliver
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-medium">
          <GitMerge size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
          {t('Ready to deliver')}
        </div>
        <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
          {verified && <Check size={11} className="text-ok" aria-hidden="true" />}
          {summary.join(' · ')}
        </p>
        {delivery?.overridden && <p className="m-0 mt-0.5 text-caption text-warn">{delivery.overridden}</p>}
        {pending?.error && (
          <p className="m-0 mt-1 flex items-start gap-1.5 text-caption text-bad" role="alert">
            <CircleX size={12} className="mt-0.5 flex-none" aria-hidden="true" />
            <span className="min-w-0 flex-1">{pending.error}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Dismiss')}
              onClick={() => clearDeliveryError(task.id)}
            >
              <X size={12} />
            </Button>
          </p>
        )}
      </div>
      {mode && mode !== 'pr' && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setPreviewing(true)}
          title={t('See exactly what would land on main')}
        >
          <FileDiff size={14} aria-hidden="true" />
          {t('Preview landing')}
        </Button>
      )}
      {previewing && (
        <LandingPreviewDialog target={{ threadId: task.id }} onOpenChange={(open) => setPreviewing(open)} />
      )}
      <SplitButton
        onClick={() => deliver()}
        title={deliverTitle(delivery)}
        menuLabel={t('Deliver another way')}
        items={deliverMenu(mode, deliver)}
      >
        <GitMerge size={14} aria-hidden="true" />
        {t('Deliver')}
      </SplitButton>
    </section>
  )
}
