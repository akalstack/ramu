import { useRef } from 'react'
import { SquareTerminal } from '@/icons'
import { backgroundCommands, type BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { Button } from '@/components/desktop-button'
import { commandInput, useAgentsHost, type CommandView } from '../chat/agentTabs'
import { CommandThread } from '../chat/CommandOutput'
import { t, useLanguage } from '../i18n'
import { CommandPanel } from '../views/agent/components/CommandPanel'
import { useWorkspace } from './workspace'

/**
 * The Command output tab: a background command's input, state, live output and Stop in the workspace panel beside its
 * conversation. It keeps showing the last command seen in this session after it ends, and falls back calmly if gone.
 */
export function CommandTab({ view }: { view: CommandView }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useAgentsHost(view.sessionId)
  const lastCommand = useRef<BackgroundCommand | undefined>(undefined)
  const taskId = view.taskId ?? host?.taskId
  if (!host) {
    return (
      <section
        aria-label={t('Command')}
        className="flex flex-1 min-h-0 min-w-0 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <SquareTerminal size={20} className="text-muted-foreground" aria-hidden="true" />
        <p className="m-0 text-control text-muted-foreground">{t('Open this thread to view command output.')}</p>
        {view.taskId && (
          <Button variant="secondary" size="sm" onClick={() => ws.openTask(view.taskId!)}>
            {t('Open thread')}
          </Button>
        )}
      </section>
    )
  }
  const list = backgroundCommands(host.backgroundTerminals.all, host.providerCommands)
  const found = list.find((entry) => entry.kind === view.commandKind && entry.id === view.commandId)
  const remembered =
    lastCommand.current && lastCommand.current.kind === view.commandKind && lastCommand.current.id === view.commandId
      ? lastCommand.current
      : undefined
  const command = found ?? remembered
  lastCommand.current = command
  if (!command) {
    return (
      <section
        aria-label={t('Command')}
        className="flex flex-1 min-h-0 min-w-0 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <SquareTerminal size={20} className="text-muted-foreground" aria-hidden="true" />
        <p className="m-0 text-control font-medium text-foreground">{view.name ?? t('Command')}</p>
        <p className="m-0 max-w-[300px] text-caption text-muted-foreground">
          {t('This command is no longer running or its output is no longer available.')}
        </p>
        {taskId && (
          <Button variant="secondary" size="sm" onClick={() => ws.closeView(taskId, view.id)}>
            {t('Close')}
          </Button>
        )}
      </section>
    )
  }
  return (
    <CommandThread.Provider value={view.sessionId}>
      <CommandPanel
        key={`${command.kind}:${command.id}`}
        command={command}
        input={commandInput(command, host.events)}
        stale={host.backgroundTerminals.stale}
        error={host.backgroundTerminals.error}
        readOnly={host.readOnly}
        onStop={host.onStopCommand}
        onOpenTerminal={command.kind === 'terminal' ? () => host.backgroundTerminals.open(command.terminal) : undefined}
      />
    </CommandThread.Provider>
  )
}
