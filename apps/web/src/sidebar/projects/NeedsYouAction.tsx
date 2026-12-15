import { useState } from 'react'
import type { Task, ThreadInputRequest } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../../chat/Notifications'
import { useViewOnly } from '../../composer/useViewOnly'
import { t, useLanguage } from '../../i18n'
import { errorText } from '../../lib/errors'
import { useHost } from '../../workspace/HostProvider'
import { useHostSelection } from '../../workspace/HostSelection'
import { runThreadAction } from '../../workspace/threadActions'
import { useRowStore } from '../../workspace/workspace'

/** The request a thread's row answers: the most urgent one it waits on, approvals first, or null while it waits on none. */
export function rowRequest(task: Pick<Task, 'inputSummary' | 'doneAt' | 'status'>): ThreadInputRequest | null {
  if (task.doneAt || task.status === 'archived') return null
  return task.inputSummary?.requests[0] ?? null
}

/** What the row's second line says the thread waits for: the request itself, or its kind when it has no words. */
export const rowRequestText = (request: ThreadInputRequest) =>
  request.title ||
  (request.kind === 'approval' ? t('Approval') : request.kind === 'connector' ? t('Connector request') : t('Question'))

export interface RowAction {
  key: 'allow' | 'deny' | 'sign-in'
  label: string
  /** Names the request too, since a list reads many rows' buttons in a row. */
  ariaLabel: string
  primary: boolean
  run: () => Promise<unknown> | void
}

/**
 * The steps a row takes for its request, through the same calls the thread's own cards make: an approval is allowed once
 * or denied right there, and a sign-in opens the thread on its card. A question has none: the row itself opens it.
 */
export function rowActions(
  request: ThreadInputRequest,
  { invoke, openRequest }: { invoke: ReturnType<typeof useHost>['invoke']; openRequest: () => void },
): RowAction[] {
  const name = rowRequestText(request)
  if (request.kind === 'approval')
    return [
      {
        key: 'allow',
        label: t('Allow once'),
        ariaLabel: t('Allow once: {0}', { 0: name }),
        primary: true,
        run: () => invoke('agent.replyPermission', request.sessionId, request.requestId, true, undefined, 'once'),
      },
      {
        key: 'deny',
        label: t('Deny'),
        ariaLabel: t('Deny: {0}', { 0: name }),
        primary: false,
        run: () => invoke('agent.replyPermission', request.sessionId, request.requestId, false, undefined, 'once'),
      },
    ]
  if (request.kind === 'question') return []
  return [
    {
      key: 'sign-in',
      label: t('Sign in'),
      ariaLabel: t('Open to answer: {0}', { 0: name }),
      primary: true,
      run: openRequest,
    },
  ]
}

/**
 * The buttons a thread's row in the list carries while it waits on an approval or a sign-in. Nothing while it waits on
 * a question or on nothing, or on a device that may only watch.
 */
export function NeedsYouAction({ task, disabled = false }: { task: Task; disabled?: boolean }) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const store = useRowStore()
  const { select } = useHostSelection()
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState(false)
  const request = rowRequest(task)
  if (!request || viewOnly) return null
  const actions = rowActions(request, {
    invoke,
    openRequest: () =>
      select(hostId, { kind: 'task', taskId: task.id, sessionId: request.sessionId, requestId: request.requestId }),
  })
  if (!actions.length) return null
  const take = (action: RowAction) => {
    // A decision leaves the row at once; the host confirms after, and a refusal brings the request back with Retry.
    if (action.key !== 'sign-in' && store) {
      void runThreadAction(
        store,
        task.id,
        { answered: request.requestId },
        async () => action.run(),
        `${task.id}:answer:${request.requestId}`,
      )
      return
    }
    const result = action.run()
    if (!result) return
    setBusy(true)
    void result.catch((error: unknown) => notifyError(errorText(error))).finally(() => setBusy(false))
  }
  return (
    <span className="needs-you-action flex flex-none items-center gap-1" data-needs-you-action="">
      {actions.map((action) => (
        <Button
          key={action.key}
          variant={action.primary ? 'default' : 'ghost'}
          size="xs"
          disabled={disabled || busy}
          aria-label={action.ariaLabel}
          title={action.ariaLabel}
          // The row opens its thread on click and Enter; these answer instead, so neither reaches it.
          onClick={(e) => {
            e.stopPropagation()
            take(action)
          }}
          onKeyDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {action.label}
        </Button>
      ))}
    </span>
  )
}
