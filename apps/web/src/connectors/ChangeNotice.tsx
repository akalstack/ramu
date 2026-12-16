import { Lock } from '@/icons'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { t, useLanguage } from '../i18n'
import { useAdminister } from '../settings/administerNote'
import { PermissionNeeded, useMayUse } from '../settings/DevicePermissions'
import { changeNotice } from './customizeAccess'
import type { ToolSettingsSection } from './openToolSettings'

/**
 * Said once above the page, where the buttons that would refuse are: why they are off and what to do about it, instead
 * of disabled controls that give no reason.
 */
export function ChangeNotice({ page }: { page: ToolSettingsSection }) {
  useLanguage()
  // The same read the section counts take, so the page asks the host once.
  const { hostId, canAdminister, block } = useAdminister()
  const maySettings = useMayUse('settings')
  const notice = changeNotice({ page, canAdminister, block, maySettings })
  if (!notice) return null
  return (
    <Alert className="mb-4">
      <Lock aria-hidden="true" />
      <AlertDescription>
        {notice.kind === 'permission' ? (
          <PermissionNeeded host={hostId} permission="settings" />
        ) : (
          <span data-testid="change-notice">{t(notice.text)}</span>
        )}
      </AlertDescription>
    </Alert>
  )
}
