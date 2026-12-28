import { t, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import type { AgentSettings } from '@ramu/shared/types'
import { ThreadDividerRow } from './ThreadDividerRow'

/**
 * A model change waiting for the next message (or, at a usage limit, on its way to the turn waiting there), drawn at the
 * end of the chat as the divider it becomes once sent. One the host holds (`onApplyNow`), while the provider's own
 * sub-agents run or the turn waits on the person, can be applied at once, since that may take long.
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
  useLanguage()
  return (
    <div data-pending-settings="">
      <ThreadDividerRow
        events={[{ kind: 'settings', settings: next, previous, reason: '', handoff: false }]}
        note={t(
          onApplyNow
            ? turn
              ? 'Applies when this turn ends'
              : 'Waits for sub-agents and commands'
            : applying
              ? 'Switching now'
              : 'Applies when you send',
        )}
        back={onApplyNow ? undefined : { label: t('Cancel the change and keep the current model'), run: onCancel }}
      />
      {onApplyNow && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button variant="ghost" size="xs" onClick={onApplyNow}>
            {t(turn ? 'Change now and restart the turn' : 'Change now and stop them')}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label={t('Cancel the change and keep the current model')}
            onClick={onCancel}
          >
            {t('Cancel')}
          </Button>
        </div>
      )}
    </div>
  )
}
