import { WifiOff } from '@/icons'
import { t } from '../i18n'

/** On a row last read from a host that is offline now. The line above the list says since when. */
export function OfflineMark() {
  return (
    <span role="img" aria-label={t('Offline')} title={t('Offline')} className="inline-flex flex-none">
      <WifiOff size={12} aria-hidden="true" />
    </span>
  )
}
