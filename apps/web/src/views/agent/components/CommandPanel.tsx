import { useEffect } from 'react'
import { SquareTerminal, X } from '@/icons'
import type { BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { CommandStops, commandStateText } from '../../../chat/BackgroundCommands'
import { CommandOutput, TerminalOutput } from '../../../chat/CommandOutput'
import { t, useLanguage } from '../../../i18n'
import { useHostConnection } from '../../../workspace/HostProvider'
import { useElapsed } from '../hooks/useElapsed'
import { formatDuration } from '../lib/format'
import {
  GHOST_TEXT_BUTTON_CLASS,
  ICON_BUTTON_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_TITLE_CLASS,
  SIDE_PANEL_CLASS,
} from '../styles'

/**
 * One background command beside the chat, whoever runs it: its state, what it was given, what it prints, and Stop. It
 * stays open once the command ends, with how it ended.
 */
export function CommandPanel({
  command,
  input,
  stale,
  error,
  readOnly = false,
  onStop,
  onOpenTerminal,
  onClose,
}: {
  command: BackgroundCommand
  input: string
  /** The host has not confirmed a command Ramu runs, so its last known state is shown and cannot be acted on. */
  stale: boolean
  error: string | null
  readOnly?: boolean
  onStop: (command: BackgroundCommand, force: boolean) => void
  /** Opens a command Ramu runs in a terminal, with its colours. */
  onOpenTerminal?: () => void
  onClose: () => void
}) {
  useLanguage()
  const { offline } = useHostConnection()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const terminal = command.kind === 'terminal' ? command.terminal : null
  const status = command.kind === 'terminal' ? command.terminal.state : command.task.status
  const running = status === 'running' || status === 'stopping'
  const elapsed = useElapsed(command.startedAt, running && !offline)
  return (
    <aside className={SIDE_PANEL_CLASS} aria-label={t('Command')}>
      <header className={cn(PANEL_HEADER_CLASS, 'min-h-14 gap-2.5 py-2 [border-bottom:1px_solid_var(--line)]')}>
        <span
          className="grid size-7 flex-none place-items-center rounded-(--radius-s) bg-accent text-muted-foreground"
          aria-hidden="true"
        >
          <SquareTerminal size={15} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={PANEL_TITLE_CLASS} title={command.name}>
            {command.name}
          </span>
          <span className={`text-caption ${status === 'failed' ? 'text-bad' : 'text-muted-foreground'}`}>
            {[
              ...(offline || (terminal && stale) ? [t('Last known')] : []),
              commandStateText(command),
              ...(terminal?.exitCode ? [t('Exit code {0}', { 0: terminal.exitCode })] : []),
              ...(elapsed ? [formatDuration(elapsed)] : []),
            ].join(' · ')}
          </span>
        </span>
        {!readOnly && <CommandStops command={command} stale={stale} onStop={onStop} />}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={t('Close')}
          title={t('Close (Esc)')}
          onClick={onClose}
        >
          <X size={14} />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3.5">
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-none flex-col gap-1">
          <span className="text-caption font-medium text-muted-foreground">{t('Input')}</span>
          <pre
            tabIndex={0}
            aria-label={t('Input')}
            className="m-0 max-h-40 overflow-auto scroll-fade-y whitespace-pre-wrap break-words rounded-(--radius-s) bg-(--code-bg) p-[8px_12px] font-mono text-caption text-muted-foreground"
          >
            {input}
          </pre>
        </div>
        {terminal ? (
          <TerminalOutput termId={terminal.id} running={running} fill />
        ) : (
          <CommandOutput commandId={command.id} running={running} fill />
        )}
        {onOpenTerminal && (
          <Button
            variant="ghost"
            size="sm"
            className={cn(GHOST_TEXT_BUTTON_CLASS, 'flex-none self-start')}
            onClick={onOpenTerminal}
          >
            <SquareTerminal size={13} />
            {t('Open in terminal')}
          </Button>
        )}
      </div>
    </aside>
  )
}
