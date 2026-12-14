import { ChevronRight, OctagonX, SquareTerminal } from '@/icons'
import { commandLine } from '@ramu/shared/chat/commandLine'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from './FoldPanel'
import { ChatActivityButton } from './ChatActivity'
import { t, useLanguage } from '../i18n'
import { CommandOutput } from './CommandOutput'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { TOOL_CARD_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../views/agent/styles'
import { RepeatCount } from '../views/agent/components/RepeatCount'

/**
 * A background command that finished, failed or was asked to stop, as a goal's note reads: its icon, what happened, the
 * command's first line beside it, and the whole command when opened. On the phone it reads the same.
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
  // Named by its command, so it stays as the person left it when its turn folds or its row is drawn again.
  const [open, setOpen] = useRememberedOpen(commandId && `command:${commandId}`)
  const Icon = state === 'stop' ? OctagonX : SquareTerminal
  const label =
    state === 'stop' ? t('Stop requested') : state === 'failed' ? t('Command failed') : t('Command finished')
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="command-note chat-activity-disclosure"
      aria-label={label}
      role="status"
    >
      <CollapsibleTrigger render={<ChatActivityButton />}>
        <Icon size={14} className={`flex-none ${state === 'failed' ? 'text-bad' : 'text-muted-foreground'}`} />
        <span className="tool-group-label text-[length:inherit]">{label}</span>
        <span
          className="chat-activity-meta flex-initial min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono"
          title={command}
        >
          {commandLine(command)}
        </span>
        <RepeatCount count={repeats} />
        <ChevronRight
          size={14}
          className="caret flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] [[data-open]>_[data-slot='collapsible-trigger']_&]:[transform:rotate(90deg)]"
        />
      </CollapsibleTrigger>
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS}>
        {/* As a command's tool row opens: what ran, then what it printed, in one card. */}
        <div className={TOOL_CARD_CLASS}>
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
      </FoldPanel>
    </Collapsible>
  )
}
