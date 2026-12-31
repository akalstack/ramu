import { CHANNEL_APP_NAMES } from '@ramu/shared/types/channels'
import type { AgentEvent } from '@ramu/shared/types'
import { Attachments } from '../../../composer/Attachments'
import { t, useLanguage } from '../../../i18n'

/** Files that went with a reply to a chat app, shown as the ones people attach are. */
export function FilesSentRow({ event }: { event: Extract<AgentEvent, { kind: 'files-sent' }> }) {
  useLanguage()
  return (
    <div className="flex flex-col gap-1.5">
      <Attachments files={event.files} />
      <span className="text-caption text-muted-foreground">
        {t('Sent on {0}', { 0: CHANNEL_APP_NAMES[event.app] })}
      </span>
    </div>
  )
}
