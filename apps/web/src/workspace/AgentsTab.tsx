import { useCallback } from 'react'
import { Bot } from '@/icons'
import { Button } from '@/components/desktop-button'
import { agentHistory, openAgentsTab, popAgentHistory, useAgentsHost, type AgentsView } from '../chat/agentTabs'
import { t, useLanguage } from '../i18n'
import { AgentTaskPanel } from '../views/agent/components/AgentTaskPanel'
import { useEarlierRead } from '../views/agent/hooks/useEarlierRead'
import { ThreadProvider } from '../views/agent/lib/threadAgents'
import { useWorkspace } from './workspace'

const nothingEarlier = () => Promise.resolve()

/**
 * The Agents tab: the conversation's sub-agents list and transcripts in the workspace panel beside it.
 * A shared tab switches between agents in place (with a path back for nested agents); a dedicated tab holds one agent.
 */
export function AgentsTab({ view }: { view: AgentsView }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useAgentsHost(view.sessionId)
  const taskId = view.taskId ?? host?.taskId ?? ''
  const close = useCallback(() => {
    if (taskId) ws.closeView(taskId, view.id)
  }, [ws, taskId, view.id])
  const select = useCallback(
    (id: string | null, fromAgent?: string) => {
      if (!taskId) return
      if (id === null) {
        ws.closeView(taskId, view.id)
        return
      }
      openAgentsTab(ws, taskId, view.sessionId, id, { fromAgent })
    },
    [ws, taskId, view.sessionId, view.id],
  )
  const back = useCallback(() => {
    if (!taskId) return
    if (view.dedicated) {
      openAgentsTab(ws, taskId, view.sessionId, '*')
      return
    }
    const previous = popAgentHistory(view.sessionId)
    ws.openView(taskId, {
      kind: 'agents',
      sessionId: view.sessionId,
      taskId,
      agentId: previous,
    })
  }, [ws, taskId, view.sessionId, view.dedicated])
  const openInNewTab = useCallback(
    (agentId: string) => {
      if (!taskId) return
      openAgentsTab(ws, taskId, view.sessionId, agentId, { newTab: true })
    },
    [ws, taskId, view.sessionId],
  )
  const shown = view.agentId ? host?.tasks.find((task) => task.agentId === view.agentId) : undefined
  // The list has every agent of the thread, and one agent its first step, however long ago.
  const whole =
    !!shown &&
    (!shown.toolUseId ||
      !!host?.events.some((event) => event.kind === 'tool-use' && event.toolUseId === shown.toolUseId))
  useEarlierRead(!!host?.earlierLeft && !whole, host?.readEarlier ?? nothingEarlier)
  if (!host) {
    return (
      <section
        aria-label={t('Agents')}
        className="flex flex-1 min-h-0 min-w-0 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <Bot size={20} className="text-muted-foreground" aria-hidden="true" />
        <p className="m-0 text-control text-muted-foreground">{t('Open this thread to view its agents.')}</p>
        {view.taskId && (
          <Button variant="secondary" size="sm" onClick={() => ws.openTask(view.taskId!)}>
            {t('Open thread')}
          </Button>
        )}
      </section>
    )
  }
  const openId = view.agentId || '*'
  const history = view.dedicated ? [] : agentHistory(view.sessionId)
  const parentId = history.at(-1)
  const parentTask = parentId && parentId !== '*' ? host.tasks.find((entry) => entry.agentId === parentId) : undefined
  return (
    <ThreadProvider.Provider value={host.provider}>
      <AgentTaskPanel
        tasks={host.tasks}
        openId={openId}
        dedicated={!!view.dedicated}
        backLabel={parentTask ? t('Back to {0}', { '0': parentTask.name }) : t('All agents')}
        events={host.events}
        results={host.results}
        cwd={host.cwd}
        live={host.live}
        taskId={taskId || undefined}
        onSelect={select}
        onBack={back}
        onOpenNewTab={openInNewTab}
        onClose={close}
        onStop={host.onStopTask}
        onBackground={host.onBackground}
        readOnly={host.readOnly}
        sessionId={view.sessionId}
        onMessage={host.onMessageTask}
      />
    </ThreadProvider.Provider>
  )
}
