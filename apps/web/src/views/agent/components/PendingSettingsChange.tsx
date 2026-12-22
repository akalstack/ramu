import { t as translate } from '../../../i18n'
import { ArrowRightLeft, Settings2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { AgentSettings } from '@ramu/shared/types'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { SettingsChange, SwitchBackButton } from './SettingsChange'

/**
 * A model change waiting for the next message (or, at a usage limit, on its way to the turn waiting there), drawn at the end of the chat like the row it becomes once sent.
 * Another provider hands the conversation over, so it reads "Context handoff". One the host holds (`onApplyNow`), while the
 * provider's own sub-agents run or the turn waits on the person, can be applied at once, since that may take long.
 */
export function PendingSettingsChange({
  next,
  previous,
  onCancel,
  onApplyNow,
  turn = false,
  applying = false,
}: {
  next: AgentSettings
  previous: AgentSettings
  onCancel: () => void
  onApplyNow?: () => void
  /** Held until the turn that waits on the person ends, not for sub-agents. */
  turn?: boolean
  /** Already on its way to the host, as at a usage limit, where the waiting turn takes it. */
  applying?: boolean
}) {
  const handoff = next.provider !== previous.provider
  const Icon = handoff ? ArrowRightLeft : Settings2
  return (
    <TranscriptRow
      label={translate(handoff ? 'Context handoff' : 'Settings changed')}
      role="status"
      icon={<Icon />}
      state={handoff ? { text: translate('Context handoff'), tone: 'muted' } : undefined}
      title={<SettingsChange next={next} previous={previous} />}
      note={translate(
        onApplyNow
          ? turn
            ? 'Applies when this turn ends'
            : 'Waits for sub-agents and commands'
          : applying
            ? 'Switching now'
            : 'Applies when you send',
      )}
      ongoing
      actions={
        <>
          {onApplyNow && (
            <Button variant="ghost" size="xs" onClick={onApplyNow}>
              {translate(turn ? 'Change now and restart the turn' : 'Change now and stop them')}
            </Button>
          )}
          <SwitchBackButton
            previous={previous}
            next={next}
            title={translate('Cancel the change and keep the current model')}
            onClick={onCancel}
          />
        </>
      }
      data-pending-settings=""
    />
  )
}
