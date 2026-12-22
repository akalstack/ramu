import { t as translate } from '../../../i18n'
import { ArrowRightLeft, Settings2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { AgentSettings } from '@ramu/shared/types'
import { CONVERSATION_SEPARATOR_CLASS } from '../styles'
import { SettingsChange, SwitchBackButton } from './SettingsChange'

/**
 * A model change waiting for the next message (or, at a usage limit, on its way to the turn waiting there), drawn at the end of the chat like the separator it becomes once sent.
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
    <div className={CONVERSATION_SEPARATOR_CLASS} data-pending-settings>
      <span className="min-w-0">
        <span className="inline-flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <Icon size={14} className="flex-none" aria-hidden="true" />
          {handoff ? translate('Context handoff') : <span className="sr-only">{translate('Settings changed')}</span>}
          <SettingsChange next={next} previous={previous} />
          <SwitchBackButton
            previous={previous}
            next={next}
            title={translate('Cancel the change and keep the current model')}
            onClick={onCancel}
          />
        </span>
        <small>
          {onApplyNow ? (
            <>
              {translate(turn ? 'Applies when this turn ends' : 'Waits for sub-agents and commands')}{' '}
              <Button variant="link" onClick={onApplyNow}>
                {translate(turn ? 'Change now and restart the turn' : 'Change now and stop them')}
              </Button>
            </>
          ) : (
            translate(applying ? 'Switching now' : 'Applies when you send')
          )}
        </small>
      </span>
    </div>
  )
}
