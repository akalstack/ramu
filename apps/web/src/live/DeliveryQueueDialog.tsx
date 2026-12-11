import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { cn } from 'cn'
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import type { DeliveryQueue } from '@ramu/shared/ship'
import { ArrowDown, ArrowUp, FileDiff, GitMerge, ListOrdered, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { openThread } from '../navigation/openThread'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { deliveryAction } from '../workspace/deliverThread'
import { LandingPreviewDialog } from './LandingPreviewDialog'

/**
 * The Deliver queue: every repository's line to land on main, in order. The person moves a thread up or down, or takes
 * it out of the line; threads landing now keep their place.
 */
export function DeliveryQueueDialog({
  open,
  onOpenChange,
  highlight,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The thread the view was opened from, marked in its line. */
  highlight?: string
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const client = useQueryClient()
  const key = ipcQueryKeyOn(host.id, 'threads.deliveryQueues')
  const queues = useQuery({
    queryKey: key,
    queryFn: () => host.invoke('threads.deliveryQueues'),
    enabled: open,
    refetchInterval: open ? 3_000 : false,
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState<string | null>(null)
  const act = (taskId: string, run: () => Promise<unknown>) => {
    setBusy(taskId)
    void run()
      .catch((error: unknown) => notifyError(errorText(error), t('Deliver queue')))
      .finally(() => {
        setBusy(null)
        void client.invalidateQueries({ queryKey: key })
      })
  }
  const lines = queues.data ?? []
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100vh-48px)] flex-col">
        <DialogHeader>
          <DialogTitle>{t('Deliver queue')}</DialogTitle>
          <DialogDescription>
            {t('Ramu lands one batch at a time per repository, in this order. Threads landing now keep their place.')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto" data-delivery-queue>
          {!lines.length && (
            <p className="m-0 py-6 text-center text-control text-muted-foreground">
              {queues.isLoading ? t('Loading…') : t('Nothing is waiting to land.')}
            </p>
          )}
          {lines.map((line) => (
            <QueueLine
              key={line.repoId}
              line={line}
              highlight={highlight}
              busy={busy}
              onOpen={(taskId) => {
                onOpenChange(false)
                openThread(ws, taskId)
              }}
              onMove={(taskId, position) =>
                act(taskId, () => deliveryAction(host.invoke, taskId, { action: 'move', position }))
              }
              onRemove={(taskId) => act(taskId, () => deliveryAction(host.invoke, taskId, { action: 'stop' }))}
              onPreview={() => setPreviewing(line.repoId)}
            />
          ))}
        </div>
        {previewing && (
          <LandingPreviewDialog target={{ repoId: previewing }} onOpenChange={(next) => !next && setPreviewing(null)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function QueueLine({
  line,
  highlight,
  busy,
  onOpen,
  onMove,
  onRemove,
  onPreview,
}: {
  line: DeliveryQueue
  highlight?: string
  busy: string | null
  onOpen: (taskId: string) => void
  onMove: (taskId: string, position: number) => void
  onRemove: (taskId: string) => void
  onPreview: () => void
}) {
  const waiting = line.items.filter((item) => item.place.state === 'queued')
  const firstWaiting = waiting[0]?.place.position ?? 1
  const lastWaiting = waiting.at(-1)?.place.position ?? 1
  return (
    <section className="mb-3" aria-label={line.repo}>
      <h3 className="m-0 flex items-center gap-1.5 px-1 pb-1 text-caption font-medium text-muted-foreground">
        <GitMerge size={12} aria-hidden="true" />
        <span className="flex-1">{line.repo}</span>
        <Button
          size="xs"
          variant="ghost"
          onClick={onPreview}
          title={t('See exactly what this line would land on main')}
        >
          <FileDiff size={12} aria-hidden="true" />
          {t('Preview landing')}
        </Button>
      </h3>
      <ol className="m-0 flex list-none flex-col p-0">
        {line.items.map((item) => {
          const landing = item.place.state === 'landing'
          const position = item.place.position
          return (
            <li key={item.taskId} className="flex items-center gap-1" data-queue-item={item.taskId}>
              <RowButton
                size="sm"
                className={cn('flex-1', item.taskId === highlight && 'font-medium text-foreground')}
                aria-current={item.taskId === highlight ? 'true' : undefined}
                onClick={() => onOpen(item.taskId)}
              >
                <span className="w-4 flex-none text-right text-caption text-muted-foreground">{position}</span>
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="flex-none text-caption text-muted-foreground">
                  {landing && item.place.step ? t(DELIVERY_STEP_LABELS[item.place.step]) : t('Waiting')}
                </span>
              </RowButton>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('Move up')}
                title={t('Move up')}
                disabled={landing || position <= firstWaiting || busy === item.taskId}
                onClick={() => onMove(item.taskId, position - 1)}
              >
                <ArrowUp size={13} />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('Move down')}
                title={t('Move down')}
                disabled={landing || position >= lastWaiting || busy === item.taskId}
                onClick={() => onMove(item.taskId, position + 1)}
              >
                <ArrowDown size={13} />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('Remove from the line')}
                title={landing ? t('Stop it from its Delivering card') : t('Remove from the line')}
                disabled={landing || busy === item.taskId}
                onClick={() => onRemove(item.taskId)}
              >
                <X size={13} />
              </Button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Opens the Deliver queue from the Pull requests page while any thread waits to land, with how many do. */
export function DeliverQueueButton() {
  useLanguage()
  const ws = useWorkspace()
  const [open, setOpen] = useState(false)
  const waiting = ws.tasks.filter((task) => task.delivery).length
  if (!waiting && !open) return null
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} data-deliver-queue-button>
        <ListOrdered size={14} aria-hidden="true" />
        {t('Deliver queue · {0}', { 0: waiting })}
      </Button>
      {open && <DeliveryQueueDialog open onOpenChange={setOpen} />}
    </>
  )
}
