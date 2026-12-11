// Whether provider logins are named on this phone: one global setting (Settings › About › Privacy), and an eye toggle
// in each place whose content is the logins (Usage, Accounts, the model & account picker). Kept on the phone, since
// what may be shown depends on whose screen it is.
import { useCallback, useSyncExternalStore } from 'react'
import {
  ACCOUNT_TOGGLE_PLACES,
  accountLabel,
  accountPlaceShown,
  type AccountPlace,
  type AccountTogglePlace,
} from '@ramu/shared/providers/accountLabel'
import type { AccountLogin, ProviderConfiguration } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { readAccountNames, saveAccountNames } from '../storage'
import { useSay } from '../i18n'
import { useStore } from './store'

const values = new Map<string, boolean | undefined>()
const listeners = new Set<() => void>()
const read = (place: string) => {
  if (!values.has(place)) values.set(place, readAccountNames(place))
  return values.get(place)
}
const save = (place: string, shown: boolean | undefined) => {
  values.set(place, shown)
  saveAccountNames(place, shown)
}
const changed = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether account names show by default: on unless turned off. */
export const showAccountNames = () => read('') ?? true

/**
 * Changes the default. Each place's own choice is forgotten, so hiding names before sharing a screen hides them
 * everywhere, and showing them again shows them everywhere.
 */
export function setShowAccountNames(shown: boolean) {
  for (const place of ACCOUNT_TOGGLE_PLACES) save(place, undefined)
  save('', shown)
  changed()
}

export function setAccountNamesShownIn(place: AccountTogglePlace, shown: boolean) {
  save(place, shown)
  changed()
}

/** Whether a place shows names now: what its eye toggle was last set to on this phone, else the default. */
export const accountNamesShownIn = (place: AccountPlace) =>
  place === 'mention' ? showAccountNames() : accountPlaceShown(showAccountNames(), read(place))

export const useShowAccountNames = () => useSyncExternalStore(subscribe, showAccountNames, showAccountNames)

export function useAccountNamesShown(place: AccountPlace) {
  const current = useCallback(() => accountNamesShownIn(place), [place])
  return useSyncExternalStore(subscribe, current, current)
}

/**
 * Names a login of a host as `place` does (see `accountLabel`), or null where only the provider shows. `config` stands
 * in for the host's provider settings, such as a draft being edited.
 */
export function useAccountLabel(computerId: string | undefined, place: AccountPlace) {
  const store = useStore()
  const say = useSay()
  const shown = useAccountNamesShown(place)
  const hostConfig = computerId ? store.appPreferences[computerId]?.providerBinaries : undefined
  return useCallback(
    (
      provider: AgentProvider,
      accountId: string | undefined,
      login?: AccountLogin,
      config: ProviderConfiguration | undefined = hostConfig,
    ) => accountLabel({ config, provider, accountId, login, shown, place, say }),
    [hostConfig, shown, place, say],
  )
}
