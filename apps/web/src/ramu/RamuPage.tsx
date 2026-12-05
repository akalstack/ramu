import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChoreStep, RamuTopic } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { TopicActions } from './TopicTabs'
import { TopicTabsList } from './TopicTabsList'
import { selectTopic } from './topics'
import { Button } from '@/components/desktop-button'
import { ChevronDown, RotateCcw, Search, Undo2 } from '@/icons'
import { DeviceIcon } from '@/components/device-icon'
import { PageHeader } from '@/components/page-header'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Menu, timeAgo } from '../Menu'
import { formatKeys } from '../commands'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'

/** Undo offers the newest few steps of the last half hour; older ones stay recoverable from the Ramu folder's trash. */
const RECENT_STEPS = 3
const RECENT_MS = 30 * 60_000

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

/**
 * The Ramu page's header row: Ramu on this host and a host picker when there is a choice, the topic tabs when there are
 * topics, then a topic's own actions, Find and Start fresh.
 */
export function RamuHeader({ topics, topic }: { topics: RamuTopic[]; topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const reachable = computers.filter((computer) => computer.status === 'connected')
  const name = computers.find((computer) => computer.id === host.id)?.name
  const queries = useQueryClient()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const startFresh = () => {
    if (!canWrite()) return
    setBusy(true)
    // An argument left undefined would reach the host as null, so the main chat is asked for with none.
    void (topic ? host.invoke('ramuChat.startFresh', topic.taskId) : host.invoke('ramuChat.startFresh'))
      .then((chat) => queries.setQueryData(ipcQueryKeyOn(host.id, 'ramuChat.get'), chat))
      .catch((error) => notifyError(errorText(error), 'Ramu'))
      .finally(() => setBusy(false))
  }
  const { model } = useNeedsYouModel({ everyHost: true })
  return (
    <PageHeader
      tabs={
        <TopicTabsList
          topics={topics}
          counts={topicNeedsYou(model, host.id)}
          value={topic?.id ?? null}
          onValueChange={(topicId) => selectTopic(host.id, topicId)}
        />
      }
      actions={
        <>
          {topic && <TopicActions topic={topic} topics={topics} />}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('Find in conversation')}
            title={t('Find in conversation ({0})', { '0': formatKeys('mod+f') })}
            onClick={() => window.dispatchEvent(new Event('ramu:find-in-chat'))}
          >
            <Search />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            disabled={busy || viewOnly}
            title={t('Start a new session; the next message carries the last few exchanges.')}
            onClick={startFresh}
          >
            <RotateCcw data-icon="inline-start" />
            {t('Start fresh')}
          </Button>
        </>
      }
      title={
        <>
          {/* With topic tabs, their Ramu tab and the rail already say where this is; the host is all that's left to say. */}
          {topics.length === 0 && <span className="text-control font-medium text-foreground">Ramu</span>}
          {reachable.length > 1 ? (
            <Menu
              standard
              label={t('Choose host')}
              items={reachable.map((computer) => ({
                key: computer.id,
                selected: computer.id === host.id,
                label: (
                  <span className="inline-flex items-center gap-2">
                    <DeviceIcon name={computer.name} size={14} />
                    {computer.name}
                  </span>
                ),
                onSelect: () => select(computer.id, { kind: 'ramu' }),
              }))}
              className="flex min-h-7 items-center gap-1.5 rounded-(--radius-s) px-2 text-control text-muted-foreground hover:bg-hover hover:text-foreground"
              icon={
                <>
                  {name}
                  <ChevronDown size={12} aria-hidden />
                </>
              }
            />
          ) : (
            // With only this host reachable, naming it says nothing the person does not know.
            name &&
            reachable.length !== 1 && <span className="truncate text-control text-muted-foreground">{name}</span>
          )}
        </>
      }
    />
  )
}

/** While the chat is being found or made, or when this host cannot run it. */
export function RamuChatStatus({ error }: { error: unknown }) {
  useLanguage()
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-control text-muted-foreground" role="status">
      {error ? errorText(error) : t('Loading…')}
    </div>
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
  // Undo is for a step just taken; a strip that never cleared would sit under the chat for good.
  const since = Date.now() - RECENT_MS
  const recent = (steps.data ?? []).filter((step) => !step.undone && step.at >= since).slice(0, RECENT_STEPS)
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
          <span className="min-w-0 flex-1 truncate text-soft" title={step.why}>
            {step.why}
          </span>
          <span className="flex-none text-muted-foreground tabular-nums">
            {(step.kind === 'trash'
              ? t(step.count === 1 ? '1 item to the trash' : '{0} items to the trash', { 0: step.count })
              : t(step.count === 1 ? '1 file backed up' : '{0} files backed up', { 0: step.count })) +
              ` · ${timeAgo(step.at)}`}
          </span>
          <Button variant="ghost" size="xs" disabled={undoing !== null} onClick={() => undo(step)}>
            <Undo2 data-icon="inline-start" />
            {t('Undo')}
          </Button>
        </div>
      ))}
    </section>
  )
}
