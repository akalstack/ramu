import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ArrowLeft } from '@/icons'
import { ramu } from './ipc'
import { ownHostId } from './hosts'
import { useHost } from './workspace/HostProvider'
import { t } from './i18n'
import { useHostRuntime, useWorkspace } from './workspace/workspace'
import { ipcQueryKeyOn } from './dataQueries'
import { useAgentStream } from './views/agent/hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from './views/agent/lib/derive'
import { QuestionDock } from './chat/QuestionCard'
import { PermissionRequestCard } from './views/agent/components/PermissionRequestCard'
import { ElicitationCard } from './chat/ElicitationCard'
import { notifyError } from './chat/Notifications'
import { errorText } from './lib/errors'
import { groupOf, type AgentGroup } from './agentGroups'

export function PendingInput({ sessionId }: { sessionId: string }) {
  const { events } = useAgentStream(sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
  const [open, setOpen] = useState(true)
  const questions = events.filter(
    (event): event is Extract<typeof event, { kind: 'question' }> =>
      event.kind === 'question' && !outcomes.has(event.requestId),
  )
  return (
    <div className="flex flex-col gap-2">
      {events
        .filter(
          (event): event is Extract<typeof event, { kind: 'permission-request' }> =>
            event.kind === 'permission-request' && !outcomes.has(event.requestId),
        )
        .map((event) => (
          <PermissionRequestCard
            key={event.requestId}
            event={event}
            sessionId={sessionId}
            pending
            outcome={undefined}
          />
        ))}
      <QuestionDock
        sessionId={sessionId}
        requests={questions}
        states={states}
        open={open}
        onOpenChange={setOpen}
        focus={null}
      />
      {events
        .filter(
          (event): event is Extract<typeof event, { kind: 'elicitation' }> =>
            event.kind === 'elicitation' && !outcomes.has(event.requestId),
        )
        .map((event) => (
          <ElicitationCard
            key={event.requestId}
            sessionId={sessionId}
            request={event}
            pending
            status={states.get(event.requestId) ?? { answers: {}, drafts: {}, waiting: true }}
          />
        ))}
    </div>
  )
}

/** Every live thread and helper (archived threads excluded), grouped by what it needs from you. Shared by Home and Inbox. */
export function useAgentOverview() {
  const ws = useWorkspace()
  const host = useHost()
  const { on } = useHostRuntime()
  const sessions = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'agent.all'),
    // Straight to the bridge: `invoke` would read through this same query key.
    queryFn: () => (host.id === ownHostId() ? ramu.invoke('agent.all') : ramu.invokeOn(host.id, 'agent.all')),
    refetchInterval: 5000,
  })
  const { refetch } = sessions
  useEffect(
    () =>
      on('workspace:changed', () => {
        void refetch()
      }),
    [refetch, on],
  )
  const groups = useMemo(() => {
    const out: Record<AgentGroup, AgentSessionInfo[]> = {
      'Waiting for your input': [],
      Running: [],
      'Limit reached': [],
      Done: [],
    }
    const lastActive = (session: AgentSessionInfo) =>
      ws.tasks.find((task) => task.id === session.taskId)?.lastActiveAt ?? 0
    for (const session of sessions.data ?? []) {
      const task = ws.tasks.find((entry) => entry.id === session.taskId)
      if (task && task.status !== 'archived') out[groupOf(session, task)].push(session)
    }
    for (const list of Object.values(out)) list.sort((a, b) => lastActive(b) - lastActive(a))
    return out
  }, [sessions.data, ws.tasks])
  return { groups, error: sessions.error, refetch }
}

export function HelperBreadcrumb({ parentId }: { parentId: string }) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  return (
    <div className="px-3 pt-2">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 text-muted-foreground hover:text-foreground"
        onClick={() => {
          void invoke('agent.get', parentId)
            .then((parent) => {
              ws.openTask(parent.taskId)
              ws.openView(parent.taskId, { kind: 'agent', sessionId: parent.id })
            })
            .catch((error) => notifyError(errorText(error)))
        }}
      >
        <ArrowLeft size={14} />
        {t('Back to parent thread')}
      </Button>
    </div>
  )
}
