import { ChevronRight, OctagonX, SquareTerminal } from 'lucide-react'
import { commandLine } from '@ramu/shared/chat/commandLine'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChatActivityButton } from './ChatActivity'
import { t, useLanguage } from '../i18n'
import { CommandOutput } from './CommandOutput'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../views/agent/styles'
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
  const Icon = state === 'stop' ? OctagonX : SquareTerminal
  const label =
    state === 'stop'
      ? t('Stop requested')
      : state === 'failed'
        ? t('Background command failed')
        : t('Background command finished')
  return (
    <Collapsible className="command-note chat-activity-disclosure" aria-label={label} role="status">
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
      <CollapsibleContent className={TOOL_DISCLOSURE_PANEL_CLASS}>
        <pre className="m-0 ml-[22px] max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-(--radius-s) bg-(--code-bg) p-[8px_12px] font-mono text-caption text-soft">
          {command}
        </pre>
        {commandId && (
          <div className="mt-2 ml-[22px]">
            <CommandOutput commandId={commandId} />
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
