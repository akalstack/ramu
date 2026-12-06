import { Linking, View } from 'react-native'
import {
  accountDisplayName,
  unnamedLogin,
  planName,
  providerAccountRows,
  type ProviderAccount,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { correlationId } from '../runtime/correlationId'
import { useSetupCommand } from '../runtime/setupCommand'
import { useStore } from '../runtime/store'
import type { useHostSettings } from '../runtime/useHostSettings'
import { font, space } from '../theme'
import { Button, T, Toggle } from './ui'

/**
 * Providers whose login is a terminal command that shows a link and then a code to paste or type, so it can be finished
 * from the phone's browser. Cursor and Antigravity sign in through a browser on the host itself.
 */
const PHONE_SIGN_IN = new Set<ProviderStatus['provider']>(['claude-code', 'codex', 'opencode'])

/**
 * A provider's logins in the order they are tried, each with how it signs in, Sign in when it is not, and a switch to
 * stop using it, as on the desktop. Signing in runs the provider's own login in a terminal on the host, which the phone
 * opens; API keys stay on the host, since they are secrets.
 */
export function ProviderLogins({
  status,
  settings,
  disabled,
  onSignIn,
}: {
  status: ProviderStatus
  settings: ReturnType<typeof useHostSettings>
  disabled: boolean
  /** Told when a sign-in starts, so the list reads every login again once the person comes back. */
  onSignIn(): void
}) {
  const say = useSay()
  const store = useStore()
  const setup = useSetupCommand()
  const provider = status.provider
  const base = `providerBinaries.${provider}`
  const accounts = (settings.read(`${base}.accounts`) as ProviderAccount[] | undefined) ?? []
  const defaultOn = settings.read(`${base}.defaultAccountEnabled`) !== false
  const config = {
    [provider]: {
      binary: '',
      accounts,
      accountOrder: settings.read(`${base}.accountOrder`) as string[] | undefined,
      defaultAccountEnabled: defaultOn,
    },
  }
  const ids = providerAccountRows(config, provider)
  const on = (id: string) => (id === 'default' ? defaultOn : accounts.find((a) => a.id === id)?.enabled !== false)
  const onCount = ids.filter(on).length
  const ready = settings.state.status === 'ready'
  const phoneSignIn = PHONE_SIGN_IN.has(provider) && ready && !disabled
  const signIn = (accountId: string, logins = accounts) => {
    onSignIn()
    // The login's own folder and variables come from this; the executable stays the one the host already uses.
    const configuration = {
      [provider]: {
        binary: (settings.read(`${base}.binary`) as string | undefined) ?? '',
        accounts: logins,
        accountId,
      },
    }
    void setup(
      settings.computerId,
      store.invoke(settings.computerId, 'providers.loginCommand', provider, configuration, true),
    )
  }
  const add = () => {
    const id = correlationId()
    const logins = [...accounts, { id }]
    settings.setAll([
      [`${base}.accounts`, logins],
      [`${base}.accountOrder`, [...ids, id]],
    ])
    signIn(id, logins)
  }
  const toggle = (id: string, enabled: boolean) =>
    id === 'default'
      ? settings.set(`${base}.defaultAccountEnabled`, enabled)
      : settings.set(
          `${base}.accounts`,
          accounts.map((account) => (account.id === id ? { ...account, enabled } : account)),
        )
  return (
    <View style={{ gap: space.xs }}>
      {ids.map((id) => {
        const login = status.signIn?.[id]
        const shown = accountDisplayName(config, provider, id, login?.email)
        const name = shown.name || unnamedLogin(shown, say, login?.apiKey)
        const state = !login
          ? ''
          : !login.signedIn
            ? say('Not signed in')
            : login.apiKey
              ? `${say('Signed in')} · ${say('API key')}`
              : `${say('Signed in')}${login.plan ? ` · ${planName(login.plan)}` : ''}`
        return (
          <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <View style={{ flex: 1, opacity: on(id) ? 1 : 0.6 }}>
              <T size={font.control} numberOfLines={1}>
                {name}
              </T>
              {state ? (
                <T size={font.caption} tone={login?.signedIn ? 'accent' : 'muted'}>
                  {state}
                </T>
              ) : null}
            </View>
            {phoneSignIn && login && !login.signedIn ? (
              <Button kind="secondary" title={say('Sign in')} onPress={() => signIn(id)} />
            ) : null}
            {login?.signedIn && login.upgradeUrl ? (
              <Button
                kind="ghost"
                title={say('Upgrade plan')}
                onPress={() => void Linking.openURL(login.upgradeUrl!).catch(() => {})}
              />
            ) : null}
            {ids.length > 1 ? (
              <Toggle
                accessibilityLabel={say('Turn account {0} on or off', { '0': name })}
                value={on(id)}
                disabled={disabled || !ready || (on(id) && onCount <= 1)}
                onValueChange={(enabled) => toggle(id, enabled)}
              />
            ) : null}
          </View>
        )
      })}
      {phoneSignIn ? (
        <Button kind="ghost" title={say('Add account')} onPress={add} style={{ alignSelf: 'flex-start' }} />
      ) : null}
    </View>
  )
}
