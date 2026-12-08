import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChoreStep } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Undo2, X } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { conversationLoad } from '@ramu/shared/chat/conversationLoad'
import { ConversationState } from '../chat/ConversationState'
import { stepCount } from './choreStep'

/** Undo offers the newest few steps of the last half hour; older ones stay recoverable from the Ramu folder's trash. */
const RECENT_STEPS = 3
const RECENT_MS = 5 * 60_000

/**
 * The host's own Ramu chat: the host makes it on first ask (and again if it was deleted), so the page only needs its
 * thread.
 */
export function useRamuChat(enabled: boolean) {
  const host = useHost()
  return useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ramuChat.get'),
    queryFn: () => queryInvokerFor(host.id)('ramuChat.get'),
    enabled: enabled && host.status !== 'offline',
    staleTime: 60_000,
  })
}

/** While the chat is being found or made, when it could not be, or when its host is away. */
export function RamuChatStatus({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { offline, connecting, name } = useHostConnection()
  return (
    <ConversationState
      state={conversationLoad({
        shown: false,
        loading: true,
        connecting,
        offline: offline && !connecting,
        error: !!error,
      })}
      error={error ? errorText(error) : null}
      hostName={name}
      onRetry={onRetry}
    />
  )
}

/** The chat's newest chore steps not undone yet, each with Undo, so a tidy-up is one click from reversed. */
export function ChoreSteps({ taskId }: { taskId: string }) {
  useLanguage()
  const host = useHost()
  const queries = useQueryClient()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const key = ipcQueryKeyOn(host.id, 'chores.steps', taskId)
  const steps = useQuery({
    queryKey: key,
    queryFn: () => queryInvokerFor(host.id)('chores.steps', taskId),
    // The host does not announce new steps, so a step the chat just took shows within a few seconds.
    refetchInterval: 5_000,
  })
  const [undoing, setUndoing] = useState<string | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  // Undo here is for a step just taken: it leaves after five minutes or when closed, and every step keeps its Undo in
  // the chat's Changes.
  const since = Date.now() - RECENT_MS
  const recent = (steps.data ?? [])
    .filter((step) => !step.undone && step.at >= since && !closed.has(step.id))
    .slice(0, RECENT_STEPS)
  if (!recent.length || viewOnly) return null
  const undo = (step: ChoreStep) => {
    if (!canWrite()) return
    setUndoing(step.id)
    void host
      .invoke('chores.undo', step.id)
      .then(() => queries.invalidateQueries({ queryKey: key }))
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setUndoing(null))
  }
  return (
    <section
      aria-label={t('Recent chores')}
      className="flex flex-none flex-col gap-0.5 border-t border-(--line) px-4 py-2 text-caption"
    >
      {recent.map((step) => (
        <div key={step.id} className="flex min-h-7 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-muted-foreground" title={step.why}>
            {step.why}
          </span>
          <span className="flex-none text-muted-foreground tabular-nums">
            {`${stepCount(step)} · ${timeAgo(step.at)}`}
          </span>
          <Button variant="ghost" size="xs" disabled={undoing !== null} onClick={() => undo(step)}>
            <Undo2 data-icon="inline-start" />
            {t('Undo')}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Close')}
            title={t('Close · Undo stays in Changes')}
            onClick={() => setClosed((ids) => new Set([...ids, step.id]))}
          >
            <X size={13} />
          </Button>
        </div>
      ))}
    </section>
  )
}
