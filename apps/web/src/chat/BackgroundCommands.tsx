import { keepReading, lastReading } from '../lib/lastReading'
import { RowButton } from '@/components/row-button'
import { useEffect, useRef, useState } from 'react'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import { commandAwaited, commandState, type BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { Button } from '@/components/desktop-button'
import { SquareTerminal } from 'lucide-react'
import { ComposerTraySection, TRAY_LIST_CLASS } from '../composer/ComposerTraySection'
import { helperActions } from '@ramu/shared/chat/helperPresentation'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { canForceStop, isLiveTerminal, readBackgroundTerminals } from './backgroundTerminalState'

/** The commands Ramu runs for a thread, kept current from the host: those still `running`, and `all` it knows of. */
export function useBackgroundTerminals(taskId: string | undefined) {
  useLanguage()
  const { id: hostId, invoke, status } = useHost()
  const runtime = useHostRuntime()
  const ws = useWorkspace()
  const scope = `${hostId}:${taskId ?? ''}`
  const [reading, setReading] = useState({ scope, terminals: [] as BackgroundTerminalInfo[], stale: false })
  const latest = useRef(reading)
  latest.current = reading
  const refresh = useRef<{ scope: string; run: () => Promise<void> } | null>(null)
  const all =
    reading.scope === scope ? reading.terminals : (lastReading<BackgroundTerminalInfo[]>('terminals', scope) ?? [])
  const stale = reading.scope !== scope || reading.stale || status !== 'connected'
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setError(null)
    if (!taskId) return
    let active = true
    let revision = 0
    let previous = latest.current.scope === scope ? latest.current.terminals : []
    const load = async () => {
      const mine = ++revision
      const next = await readBackgroundTerminals(invoke as never, taskId, previous)
      if (!active || mine !== revision) return
      previous = next.terminals
      keepReading('terminals', scope, next.terminals)
      setReading({ scope, ...next })
    }
    refresh.current = { scope, run: load }
    void load()
    const off = runtime.on('term:changed', (event) => {
      if (event.taskId === taskId) void load()
    })
    return () => {
      active = false
      off()
    }
  }, [scope, taskId, runtime, invoke, status])

  const stop = async (terminal: BackgroundTerminalInfo, force: boolean) => {
    setError(null)
    try {
      await invoke('term.background.stop', taskId!, terminal.id, force)
    } catch (e) {
      setError(errorText(e))
    }
    if (refresh.current?.scope === scope) void refresh.current.run()
  }
  // Opens the terminal view for this command, with its colours; closing that view later leaves the command running.
  const open = (terminal: BackgroundTerminalInfo) => {
    if (!taskId) return
    // Terminal tabs belong to the thread's workspace, which several threads can share.
    const shown = ws.taskUi[ws.workspaceOf(taskId)]?.views.find(
      (view) =>
        view.kind === 'terminal' &&
        (view.backgroundId === terminal.id || runtime.terminals.shellOf(view.id) === terminal.id),
    )
    // A tab opened before it named its thread could not find the command; it is replaced.
    if (shown?.kind === 'terminal' && shown.backgroundId && !shown.backgroundTaskId) ws.closeView(taskId, shown.id)
    else if (shown) return ws.activateView(taskId, shown.id)
    ws.openView(taskId, {
      kind: 'terminal',
      backgroundId: terminal.id,
      backgroundTaskId: taskId,
      ...(terminal.repoId ? { repoId: terminal.repoId } : {}),
    })
  }
  return { all, running: all.filter(isLiveTerminal), stale, error, stop, open }
}

/** A command's state in words: the agent's wait, that it keeps running, or how it ended. */
export const commandStateText = (command: BackgroundCommand) =>
  commandState(command)
    .map((part) => t(part))
    .join(' · ')

/**
 * The thread's running commands as one tray section, whoever runs them, shown while there are some, even once the
 * agent is idle. Each opens with its output.
 */
export function BackgroundCommandsSection({
  commands,
  stale,
  error,
  readOnly = false,
  onOpen,
  onStop,
}: {
  commands: BackgroundCommand[]
  /** The host has not confirmed what Ramu runs, so those rows show what was last known and cannot be acted on. */
  stale: boolean
  error: string | null
  readOnly?: boolean
  onOpen: (command: BackgroundCommand) => void
  onStop: (command: BackgroundCommand, force: boolean) => void
}) {
  useLanguage()
  return (
    <ComposerTraySection
      aria-label={t('Background commands')}
      title={t('Background commands')}
      chip={t('Commands')}
      count={commands.length}
      icon={<SquareTerminal />}
      actions={
        stale && <span className="text-muted-foreground text-caption">{t('Offline · last-known activity')}</span>
      }
    >
      {error && (
        <p role="alert" className="m-0 px-2 pb-1 text-caption text-bad">
          {error}
        </p>
      )}
      <ul className={TRAY_LIST_CLASS}>
        {commands.map((command) => (
          <li key={`${command.kind}:${command.id}`} className="flex min-h-8 items-center gap-2 text-control">
            <RowButton
              size="sm"
              stacked
              className="w-auto flex-1 min-w-0 px-1.5 py-1"
              title={t('Open output')}
              onClick={() => onOpen(command)}
            >
              <code className="w-full truncate text-foreground" title={command.name}>
                {command.name}
              </code>
              <span className={`text-caption ${commandAwaited(command) ? 'text-foreground' : 'text-muted-foreground'}`}>
                {commandStateText(command)}
              </span>
            </RowButton>
            {!readOnly && <CommandStops command={command} stale={stale} onStop={onStop} />}
          </li>
        ))}
      </ul>
    </ComposerTraySection>
  )
}

/** A command's Stop, and Force stop for one Ramu runs that a normal stop has not ended. */
export function CommandStops({
  command,
  stale,
  onStop,
}: {
  command: BackgroundCommand
  stale: boolean
  onStop: (command: BackgroundCommand, force: boolean) => void
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const terminal = command.kind === 'terminal' ? command.terminal : null
  const stoppable =
    command.kind === 'terminal'
      ? command.terminal.capabilities.stop && isLiveTerminal(command.terminal)
      : helperActions(command.task, !offline).canStop
  return (
    <>
      {stoppable && (
        <Button
          variant="ghost"
          size="sm"
          className="min-h-6 px-2 py-0 text-caption"
          disabled={!!terminal && (stale || terminal.state === 'stopping')}
          aria-label={t('Stop {0}', { 0: command.name })}
          onClick={() => onStop(command, false)}
        >
          {t('Stop')}
        </Button>
      )}
      {terminal && canForceStop(terminal) && (
        <Button
          variant="ghost"
          size="sm"
          className="min-h-6 px-2 py-0 text-caption text-bad"
          disabled={stale}
          title={t('Force stop ends the command immediately without letting it clean up.')}
          onClick={() => onStop(command, true)}
        >
          {t('Force stop')}
        </Button>
      )}
    </>
  )
}
