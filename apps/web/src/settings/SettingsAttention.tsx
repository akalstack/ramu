import { useContext, useEffect } from 'react'
import { CircleAlert } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ramuGrants, settingsAttention, type SettingsAttention } from '@ramu/shared/grants'
import { providerEnabled, providerName } from '@ramu/shared/providers/providers'
import { SETTINGS_MENU, type SettingsMenuGroup, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import { t } from '../i18n'
import { useComputers } from '../workspace/computers'
import { onHostChanges } from '../workspace/hostChanges'
import { useHostGrants } from './GrantsSettings'
import { SettingsScopeContext, useRemembered, useSettingsEvents, useSettingsInvoke } from './SettingsScope'

const groupOf = (section: SettingsMenuId): SettingsMenuGroup =>
  SETTINGS_MENU.find((entry) => entry.id === section)!.group

/** The group's own reads: each group asks the host only about what it can fix. */
function useGroupAttention(group: SettingsMenuGroup, section: SettingsMenuId): SettingsAttention[] {
  const scope = useContext(SettingsScopeContext)
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const computers = useComputers()
  const [signedOut, setSignedOut] = useRemembered<string[]>('attention:signed-out', [])
  const [appUpdate, setAppUpdate] = useRemembered<string | null>('attention:app-update', null)
  const [accountEndedAt, setAccountEndedAt] = useRemembered<number | null>('attention:account-ended', null)
  const [host] = useHostGrants(group === 'Tools')
  const preferences = scope?.preferences
  useEffect(() => {
    if (group === 'You' && preferences)
      void invoke('providers.status').then(
        (statuses) =>
          setSignedOut(
            statuses
              .filter(
                (status) =>
                  status.installed &&
                  providerEnabled(preferences.providerBinaries, status.provider) &&
                  status.signIn?.default?.signedIn === false &&
                  // Bundled with Ramu, it is there whether or not the person uses it: only a login that ended needs them.
                  (!status.bundled || !!status.signIn.default.detail),
              )
              .map((status) => providerName(status.provider)),
          ),
        () => {},
      )
    if (group === 'App')
      void invoke('updates.status').then(
        (status) =>
          setAppUpdate(
            status.phase === 'available' || status.phase === 'ready' ? (status.release?.version ?? null) : null,
          ),
        () => {},
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the group or the host changes
  }, [group, invoke])
  // Signing in again takes the notice away at once.
  useEffect(() => {
    if (group !== 'You') return
    const read = () =>
      void invoke('account.status').then(
        (status) => setAccountEndedAt(status.endedAt ?? null),
        () => {},
      )
    read()
    return onHostChanges(on, ['account:changed'], read)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the group or the host changes
  }, [group, invoke, on])
  if (!preferences) return []
  const items = settingsAttention({
    ...(group === 'You' ? { signedOut } : {}),
    // The Ramu account's own page says it in full, beside its Sign in button.
    ...(group === 'You' && accountEndedAt && section !== 'account'
      ? { accountEnded: { on: new Date(accountEndedAt).toLocaleDateString(), device: 'host' as const } }
      : {}),
    ...(group === 'Tools' ? { grants: ramuGrants({ ...host, preferences }) } : {}),
    ...(group === 'Hosts and devices'
      ? {
          outdatedHosts: (computers?.computers ?? [])
            .filter((computer) => computer.status === 'hostOutdated')
            .map((computer) => computer.name),
        }
      : {}),
    ...(group === 'App' ? { appUpdate } : {}),
  })
  return items.filter((item) => item.group === group)
}

/**
 * The top of each settings group: what needs the person there, each with the button that fixes it, before the settings
 * themselves. Nothing shows when nothing needs them.
 */
export function SettingsAttentionNotice({
  section,
  onOpen,
}: {
  section: SettingsMenuId
  onOpen: (section: SettingsMenuId, title?: string) => void
}) {
  const group = groupOf(section)
  const items = useGroupAttention(group, section)
  if (!items.length) return null
  return (
    <section
      aria-label={t('Needs you in {0}', { 0: t(group) })}
      className="mb-5 flex flex-col gap-1 rounded-(--radius-m) border border-(--line) bg-fill p-2"
    >
      {items.map((item) => (
        <div
          key={`${item.section}:${item.text}:${JSON.stringify(item.values)}`}
          className="flex items-center gap-2 px-2 py-1"
        >
          <CircleAlert size={14} className="flex-none text-need" />
          <span className="min-w-0 flex-1 text-control">{t(item.text, item.values)}</span>
          <Button size="xs" variant="secondary" onClick={() => onOpen(item.section, item.target)}>
            {t(item.action)}
          </Button>
        </div>
      ))}
    </section>
  )
}
