import { useCallback, useEffect } from 'react'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
import { grantHasSwitch, grantSettingEdit, ramuGrants, type Grant, type GrantInput } from '@ramu/shared/grants'
import { setSettingValue } from '@ramu/shared/settingsCompatibility'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import type { AppPreferences } from '@ramu/shared/types'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { modelStepName, useModelSets } from '../models/ModelSets'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { changeWithUndo } from './applyNow'
import { useRemembered, useSettingsInvoke } from './SettingsScope'
import { SETTINGS_FORM_CLASS } from './constants'

type HostGrants = Omit<GrantInput, 'preferences'>

/** What the host says about the grants that are not preferences; a part it cannot say stays unknown. */
export function useHostGrants(active = true): [HostGrants, () => void] {
  const invoke = useSettingsInvoke()
  const [state, setState] = useRemembered<HostGrants>('grants', {})
  const read = useCallback(() => {
    void Promise.all([
      invoke('computer.status').then(
        (status) => ({ permissionsMissing: !!status.appPermissions && !status.appPermissions.allGranted }),
        () => null,
      ),
      invoke('testDevices.status').then(
        (status) => ({ enabled: status.enabled, installed: status.installed }),
        () => null,
      ),
      invoke('connectors.list').then(
        (list) =>
          list.map((connector) => ({
            id: connector.id,
            name: connector.name,
            enabled: connector.enabled,
            needsSignIn:
              connector.accounts.some((account) => !account.signedIn) ||
              connector.credentials.some((credential) => credential.state !== 'saved'),
          })),
        () => null,
      ),
      invoke('channels.list').then(
        (summary) =>
          summary.channels.map((channel) => ({
            id: channel.id,
            kind: channel.kind,
            account: channel.account,
            linked: !!channel.owner,
          })),
        () => null,
      ),
    ]).then(([computer, testDevices, connectors, channels]) =>
      setState({ computer, testDevices, connectors, channels }),
    )
  }, [invoke, setState])
  useEffect(() => {
    if (active) read()
  }, [read, active])
  return [state, read]
}

/**
 * What Ramu can do on this host: every grant with its state, a switch that applies at once with Undo, or Set up where it
 * is not set up, which opens the setting itself. Preference grants change through the draft, so they apply as every
 * other switch in Settings does; the rest call the host.
 */
export function GrantsSettings({
  draft,
  onChange,
  busy,
  onOpen,
}: {
  draft: AppPreferences
  onChange: (value: AppPreferences) => void
  busy: boolean
  onOpen: (section: SettingsMenuId, title: string) => void
}) {
  const invoke = useSettingsInvoke()
  const [host, reread] = useHostGrants()
  // Default access is pinned above the list with the default model, so it is not listed twice.
  const grants = ramuGrants({ ...host, preferences: draft }).filter((grant) => grant.id !== 'access')
  const { preferences: models, catalogs } = useModelSets()
  // A model chosen directly wins over the default preset's model, as for new threads.
  const defaultStep = models.defaultModel
    ? { ...models.defaultModel, id: 'default', name: '' }
    : (models.sets
        .find((set) => set.id === models.defaultSetId)
        ?.steps.find((step) => step.id === models.defaultStepId) ?? models.sets[0]?.steps[0])
  const turn = (grant: Grant, on: boolean) => {
    const edit = grantSettingEdit(grant, on)
    if (edit) {
      const next = structuredClone(draft)
      setSettingValue(next as unknown as Record<string, unknown>, edit[0], edit[1])
      return onChange(next)
    }
    const control = grant.control
    const call = (value: boolean) =>
      control.kind === 'connector'
        ? invoke('connectors.setEnabled', control.id, value).then(() => {})
        : control.kind === 'call'
          ? invoke(control.method, value)
          : Promise.resolve()
    const title = t(on ? '{0} turned on' : '{0} turned off', { 0: t(grant.title) })
    void changeWithUndo(
      title,
      async () => {
        await call(on)
        reread()
        return () => call(!on)
      },
      reread,
    ).catch((reason: unknown) => notifyError(errorText(reason)))
  }
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsGroupTitle>{t('New threads start with')}</SettingsGroupTitle>
      <SettingsRow>
        <SettingsLabel title={t('Default access')} help={t(ACCESS_LABELS[draft.defaultAccess])} />
        <Button size="xs" variant="secondary" onClick={() => onOpen('agent-setup', 'Default access')}>
          {t('Change')}
        </Button>
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Default model')}
          help={defaultStep ? modelStepName(defaultStep, catalogs) : t('Automatic')}
        />
        <Button size="xs" variant="secondary" onClick={() => onOpen('models', 'Default model')}>
          {t('Change')}
        </Button>
      </SettingsRow>
      <SettingsGroupTitle>{t('What Ramu can do')}</SettingsGroupTitle>
      {grants.map((grant) => (
        <SettingsRow key={grant.id} setting={grant.control.kind === 'setting' ? grant.control.path : undefined}>
          <SettingsLabel title={t(grant.title)} help={t(grant.detail, grant.values)} />
          <span className="flex flex-none items-center gap-2">
            {grantHasSwitch(grant) ? (
              <>
                <Button size="xs" variant="ghost" onClick={() => onOpen(grant.section, grant.target ?? grant.title)}>
                  {t('Open')}
                </Button>
                <Switch
                  aria-label={t(grant.title)}
                  checked={grant.state === 'on'}
                  disabled={busy}
                  onCheckedChange={(on) => turn(grant, on)}
                />
              </>
            ) : (
              <Button
                size="xs"
                variant={grant.state === 'setup' ? 'default' : 'secondary'}
                onClick={() => onOpen(grant.section, grant.target ?? grant.title)}
              >
                {grant.state === 'setup' ? t('Set up') : t('Change')}
              </Button>
            )}
          </span>
        </SettingsRow>
      ))}
    </div>
  )
}
