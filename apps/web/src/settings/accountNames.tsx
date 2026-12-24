// Whether provider logins are named on this device: one global setting (Settings › About › Privacy, and the command
// menu's Hide/Show account names), and an eye toggle in each place whose content is the logins. Kept on the device, not
// the host, since what may be shown depends on whose screen it is, such as one being shared.
import { useCallback, useSyncExternalStore } from 'react'
import {
  ACCOUNT_TOGGLE_PLACES,
  accountNamesToggleText,
  SHOW_ACCOUNT_NAMES_HELP,
  accountLabel,
  accountPlaceShown,
  type AccountPlace,
  type AccountTogglePlace,
} from '@ramu/shared/providers/accountLabel'
import type { AccountLogin, ProviderConfiguration } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { cn } from 'cn'
import { Eye, EyeOff } from '@/icons'
import { TOOLBAR_CONTROL_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { deviceStorage } from '../deviceStorage'
import { t, useLanguage } from '../i18n'
import { useAppSettings } from './AppSettings'

const GLOBAL_KEY = 'ramu.account-names'
const placeKey = (place: AccountTogglePlace) => `${GLOBAL_KEY}.${place}`

const flag = (key: string): boolean | undefined => {
  const value = deviceStorage.getItem(key)
  return value === 'shown' ? true : value === 'hidden' ? false : undefined
}
const subscribe = (listener: () => void) => deviceStorage.subscribe((key) => key.startsWith(GLOBAL_KEY) && listener())

/** Whether account names show by default: on unless turned off. */
export const showAccountNames = () => flag(GLOBAL_KEY) ?? true

/**
 * Changes the default. Each place's own choice is forgotten, so hiding names before sharing a screen hides them
 * everywhere, and showing them again shows them everywhere.
 */
export function setShowAccountNames(shown: boolean) {
  for (const place of ACCOUNT_TOGGLE_PLACES) deviceStorage.removeItem(placeKey(place))
  deviceStorage.setItem(GLOBAL_KEY, shown ? 'shown' : 'hidden')
}

export const useShowAccountNames = () => useSyncExternalStore(subscribe, showAccountNames, showAccountNames)

/** Whether a place shows names now: what its eye toggle was last set to on this device, else the default. */
export const accountNamesShownIn = (place: AccountPlace) =>
  place === 'mention' ? showAccountNames() : accountPlaceShown(showAccountNames(), flag(placeKey(place)))

export function useAccountNamesShown(place: AccountPlace) {
  const read = useCallback(() => accountNamesShownIn(place), [place])
  return useSyncExternalStore(subscribe, read, read)
}

export function setAccountNamesShownIn(place: AccountTogglePlace, shown: boolean) {
  deviceStorage.setItem(placeKey(place), shown ? 'shown' : 'hidden')
}

/**
 * Names a login as `place` does (see `accountLabel`), or null where only the provider shows. `config` is the host's
 * provider settings when the login belongs to another host than the one being worked on.
 */
export function useAccountLabel(place: AccountPlace) {
  useLanguage()
  const { preferences } = useAppSettings()
  const shown = useAccountNamesShown(place)
  return useCallback(
    (
      provider: AgentProvider,
      accountId: string | undefined,
      login?: AccountLogin,
      config: ProviderConfiguration | undefined = preferences.providerBinaries,
    ) => accountLabel({ config, provider, accountId, login, shown, place, say: t }),
    [preferences.providerBinaries, shown, place],
  )
}

/** The toggle of a place whose content is the logins: the same eye and words wherever it is, at the size of the row it is in. */
export function AccountNamesToggle({ place }: { place: AccountTogglePlace }) {
  useLanguage()
  const shown = useAccountNamesShown(place)
  const words = accountNamesToggleText(shown)
  const label = t(words.full)
  return (
    <Button
      variant="ghost"
      size={place === 'usage' ? 'default' : 'sm'}
      className={cn('min-w-0 max-w-40 flex-none', place === 'usage' && TOOLBAR_CONTROL_CLASS)}
      aria-label={label}
      title={label}
      onClick={() => setAccountNamesShownIn(place, !shown)}
    >
      {shown ? <Eye /> : <EyeOff />}
      <span className="min-w-0 truncate">{t(words.text)}</span>
    </Button>
  )
}

/** The global setting's row, in Settings › About › Privacy. */
export function ShowAccountNamesRow() {
  useLanguage()
  const shown = useShowAccountNames()
  return (
    <SettingsRow>
      <SettingsLabel title={t('Show account names')} help={t(SHOW_ACCOUNT_NAMES_HELP)} />
      <Switch aria-label={t('Show account names')} checked={shown} onCheckedChange={setShowAccountNames} />
    </SettingsRow>
  )
}
