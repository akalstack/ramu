import { useCallback, useEffect, useState } from 'react'
import type { AccountStatus } from '@ramu/shared/account'
import { Button } from '@/components/desktop-button'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { notifyError } from '../../chat/Notifications'
import { useViewOnly } from '../../composer/useViewOnly'
import { t } from '../../i18n'
import { errorText } from '../../lib/errors'
import { useSettingsEvents, useSettingsInvoke } from '../SettingsScope'
import { AccessSection } from './AccessSection'
import { onHostChanges } from '../../workspace/hostChanges'

const openAccount = () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'account' } }))

/**
 * Whether devices signed in to this host's Ramu account may ask to pair without knowing its address. Listing the host
 * is what lets them find it, so turning it off unlists it. A person allows each one. Nothing for a host too old to have
 * the account.
 */
export function AccountDevices() {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const viewOnly = useViewOnly()
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [saving, setSaving] = useState<boolean | null>(null)
  const reload = useCallback(() => invoke('account.status').then(setStatus, () => setStatus(null)), [invoke])
  useEffect(() => {
    void reload()
    return onHostChanges(on, ['account:changed'], () => void reload())
  }, [on, reload])
  if (!status) return null
  const title = t('Devices on your Ramu account')
  const label = t('Let devices on my Ramu account ask to connect')
  if (!status.signedIn)
    return (
      <AccessSection title={title}>
        <SettingsRow>
          <SettingsLabel
            title={label}
            help={t(
              'Sign in to your Ramu account and your phone and other computers signed in to it find this host without its address.',
            )}
          />
          <Button variant="secondary" size="sm" onClick={openAccount}>
            {t('Sign in…')}
          </Button>
        </SettingsRow>
      </AccessSection>
    )
  const listed = saving ?? status.listed
  const set = (next: boolean) => {
    setSaving(next)
    void invoke('account.setListed', next)
      .then(reload, (cause) => notifyError(errorText(cause), t('Ramu account')))
      .finally(() => setSaving(null))
  }
  const email = status.user?.email ?? ''
  return (
    <AccessSection title={title}>
      <SettingsRow className="settings-toggle">
        <SettingsLabel
          title={label}
          help={
            listed
              ? t(
                  'Devices signed in to {0} find this host and ask. Each waits until you allow it here or on a paired device, after both show the same number.',
                  { 0: email },
                )
              : t('Your phone and other computers signed in to {0} pair with a code, like any device.', { 0: email })
          }
        />
        <Switch aria-label={label} checked={listed} disabled={viewOnly || saving !== null} onCheckedChange={set} />
      </SettingsRow>
      {status.listed && status.listingError && (
        <SettingsRow>
          <SettingsLabel title={t('Your account’s devices can’t reach this host')} help={status.listingError} />
        </SettingsRow>
      )}
    </AccessSection>
  )
}
