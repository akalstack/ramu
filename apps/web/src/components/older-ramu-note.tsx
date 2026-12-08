import { RefreshCw } from '@/icons'
import { Button } from '@/components/desktop-button'
import { InlineNote } from '@/components/inline-note'
import { notifyError } from '../chat/Notifications'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { ramu } from '../ipc'
import { errorText, OLDER_RAMU } from '../lib/errors'

/**
 * Said where a view failed because its host runs an older Ramu than this app: on this computer that is the background
 * service still on the release it started under, which a restart brings up to date; another host updates from its
 * own About settings.
 */
export function OlderRamuNote({ hostId }: { hostId: string }) {
  useLanguage()
  const own = hostId === ownHostId()
  const act = () => {
    if (own)
      void ramu.invoke('background.restartService', 'keep').catch((reason: unknown) => notifyError(errorText(reason)))
    else window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'about', host: hostId } }))
  }
  return (
    <InlineNote
      icon={<RefreshCw />}
      actions={
        <Button size="sm" variant="secondary" onClick={act}>
          {own ? t('Restart service') : t('Update')}
        </Button>
      }
    >
      {t(OLDER_RAMU)}
    </InlineNote>
  )
}
