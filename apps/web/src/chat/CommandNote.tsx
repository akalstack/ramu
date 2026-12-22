import { OctagonX, SquareTerminal } from '@/icons'
import { commandLine } from '@ramu/shared/chat/commandLine'
import { t, useLanguage } from '../i18n'
import { CommandOutput } from './CommandOutput'
import { TOOL_CARD_CLASS } from '../views/agent/styles'
import { TranscriptRow } from './TranscriptRow'
import { RepeatCount } from '../views/agent/components/RepeatCount'

/**
 * A background command that finished, failed or was asked to stop, what happened, the command's first line beside it, and the whole command when opened. On the phone it reads the same.
 */
export function CommandNote({
  command,
  commandId,
  state,
  repeats,
}: {
  command: string
  /** The command the provider ran, whose output the host can still have. */
  commandId?: string
  state: 'finished' | 'failed' | 'stop'
  repeats?: number
}) {
  useLanguage()
  const Icon = state === 'stop' ? OctagonX : SquareTerminal
  const label =
    state === 'stop' ? t('Stop requested') : state === 'failed' ? t('Command failed') : t('Command finished')
  return (
    <TranscriptRow
      label={label}
      role="status"
      icon={<Icon className={state === 'failed' ? 'text-bad' : undefined} />}
      state={{ text: label, tone: state === 'failed' ? 'bad' : 'muted' }}
      title={<span className="font-mono text-caption">{commandLine(command)}</span>}
      titleText={command}
      aside={repeats && repeats > 1 ? <RepeatCount count={repeats} /> : undefined}
      // Named by its command, so it stays as the person left it when its turn folds or its row is drawn again.
      memoryKey={commandId && `command:${commandId}`}
    >
      {/* As a command's tool row opens: what ran, then what it printed, in one card. */}
      <div className={`${TOOL_CARD_CLASS} w-full`}>
        <div className="space-y-1.5 p-[10px_12px]">
          <span className="text-caption font-medium text-muted-foreground">{t('Input')}</span>
          <pre className="m-0 max-h-48 overflow-auto scroll-fade-y whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-caption text-foreground">
            {`$ ${command}`}
          </pre>
        </div>
        {commandId && (
          <div className="border-t border-border">
            <CommandOutput commandId={commandId} inTool />
          </div>
        )}
      </div>
    </TranscriptRow>
  )
}
