import { ActionError } from './Screen'
import { AccountNamesToggle } from './AccountNamesToggle'
import { Spinner } from './Spinner'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { translate } from '@ramu/shared/i18n'
import { compatibilityPlan, incompatibleText } from '@ramu/shared/providers/compatibilityPlan'
import { providerName, type ProviderStatus } from '@ramu/shared/providers/providers'
import { useStore } from '../runtime/store'
import { providerEnabledEdits, providerSwitches } from '../runtime/settingsModel'
import { canWriteHost } from '../runtime/viewerAccess'
import { font, space } from '../theme'
import { Button, Card, Divider, SectionLabel, T, Toggle, iconRowDivider } from './ui'
import { Hint } from './SettingRows'
import { ProviderLogins } from './ProviderLogins'
import { ProviderIcon } from './Logos'
import { useHostSettings } from '../runtime/useHostSettings'

/** Last result per host, so an unreachable host still shows what was known, marked as stale. */
const lastKnown = new Map<string, ProviderStatus[]>()

/**
 * The providers to list: every one the host can switch, so one turned off can come back, with the last one on locked
 * since the host refuses to save none; before its settings load, the ones it reported as installed and on.
 */
export function providerRows(settings: ReturnType<typeof useHostSettings>, statuses: ProviderStatus[] | null) {
  if (settings.state.status !== 'ready')
    return {
      known: false,
      rows: (statuses ?? [])
        .filter((status) => status.installed && status.enabled)
        .map((status) => ({ provider: status.provider, enabled: true, locked: false })),
    }
  const paths = new Set(settings.state.settings.map((setting) => setting.path))
  return {
    known: true,
    rows: providerSwitches(settings.read).filter(({ provider }) => paths.has(`providerBinaries.${provider}.enabled`)),
  }
}

/**
 * The host's providers in one list, as one of the desktop's two groups. `accounts` (Settings › Accounts) lists each
 * provider that is on with its logins. `providers` (Settings › Providers) lists every provider with its switch and
 * version; a version Ramu cannot use says so with the fix, and every other version stays quiet. The last provider on
 * keeps its switch, since the host refuses to save none. Every probe and update runs on that host; the phone never
 * inspects itself. Path changes and Ramu updates stay on the host, so they appear as guidance.
 */
export function ProviderCompatibility({
  hostId,
  locked,
  view,
}: {
  hostId: string
  locked: boolean
  view: 'accounts' | 'providers'
}) {
  const store = useStore()
  const t = (key: string, values?: Record<string, string>) => translate(store.language, key, values)
  const online = store.isOnline(hostId)
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(() => lastKnown.get(hostId) ?? null)
  const [stale, setStale] = useState(!online)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const runtime = useRef(store)
  runtime.current = store
  const settings = useHostSettings(hostId)

  const load = useCallback(
    async (refresh: boolean) => {
      const mine = ++generation.current
      setError('')
      try {
        const result = await runtime.current.invoke(hostId, 'providers.status', undefined, false, refresh)
        // A late answer for a previous host selection or an older request is dropped.
        if (mine !== generation.current) return
        lastKnown.set(hostId, result)
        setStatuses(result)
        setStale(false)
      } catch (reason) {
        if (mine !== generation.current) return
        const message = reason instanceof Error ? reason.message : String(reason)
        setStale(true)
        setError(message)
      } finally {
        if (mine === generation.current) setBusy(null)
      }
    },
    [hostId],
  )
  useEffect(() => {
    setStatuses(lastKnown.get(hostId) ?? null)
    setStale(!online)
    if (online) void load(false)
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++generation.current
    }
  }, [hostId, online, load])

  // A sign-in runs in the host's terminal; coming back from it reads every login again.
  const signing = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!signing.current) return
      signing.current = false
      void load(true)
    }, [load]),
  )

  const update = async (provider: ProviderStatus['provider']) => {
    setBusy(provider)
    try {
      await runtime.current.invoke(hostId, 'providers.update', provider)
    } catch (reason) {
      Alert.alert(t('Update'), reason instanceof Error ? reason.message : String(reason))
    }
    await load(true)
  }
  const checkAgain = (provider: string) => {
    setBusy(provider)
    void load(true)
  }

  const writable = !locked && canWriteHost(store.computers.find((computer) => computer.id === hostId))
  const all = providerRows(settings, statuses)
  const known = all.known
  const logins = view === 'accounts'
  // Accounts names only the providers in use; one that is off comes back from Providers.
  const rows = logins ? all.rows.filter((row) => row.enabled) : all.rows
  return (
    <>
      {logins ? (
        <SectionLabel right={<AccountNamesToggle place="accounts" />}>{t('Provider logins')}</SectionLabel>
      ) : (
        <SectionLabel>{t('Providers')}</SectionLabel>
      )}
      <Card style={{ marginHorizontal: space.l }}>
        {!rows.length ? (
          <View style={{ padding: space.m }}>
            {!statuses && online && !error ? (
              <Spinner />
            ) : (
              <T size={font.control} tone="text2">
                {statuses
                  ? t('No providers are installed on this computer.')
                  : error || t('Reconnect to check provider compatibility.')}
              </T>
            )}
          </View>
        ) : (
          rows.map(({ provider, enabled, locked: last }, index) => {
            const status = statuses?.find((entry) => entry.provider === provider)
            const installed = !!status?.installed
            // A custom executable path is set on the host; its own status already withholds updates for it.
            const plan =
              status && installed && enabled
                ? compatibilityPlan(status, { customBinary: false, canUpdate: online && !status.updateError })
                : null
            const problem = status && plan ? incompatibleText(status, plan, t) : null
            // What to do about it, in one paragraph, instead of a stack of notes.
            const guidance = problem
              ? [
                  problem,
                  plan?.actions.includes('update-ramu')
                    ? t('Update Ramu on the host to change this bundled runtime.')
                    : '',
                  plan?.actions.includes('change-path') ? t('Change the executable path in Ramu on the host.') : '',
                ]
                  .filter(Boolean)
                  .join(' ')
              : null
            const line = !enabled
              ? t('Off')
              : status && !installed
                ? t('Not installed')
                : problem
                  ? t('Cannot be used with this Ramu release')
                  : logins
                    ? // A working version says nothing here; the logins under it are what the person acts on.
                      ''
                    : last
                      ? t('Keep at least one provider turned on')
                      : (status?.version ?? '')
            return (
              <View key={provider}>
                {index ? <Divider {...iconRowDivider(22, space.m)} /> : null}
                <View
                  style={{
                    paddingHorizontal: space.m,
                    paddingTop: space.m,
                    // The logins' last row (Add account) is already a tall tap target, so it needs no padding under it.
                    paddingBottom: logins && status && installed && enabled ? space.xs : space.m,
                    gap: space.s,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                    <View style={{ width: 22, alignItems: 'center', opacity: enabled ? 1 : 0.5 }}>
                      <ProviderIcon provider={provider} size={20} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T weight="600" tone={enabled ? undefined : 'text2'}>
                        {providerName(provider)}
                      </T>
                      {line ? (
                        <T size={font.caption} tone={problem ? 'bad' : 'text2'}>
                          {line}
                        </T>
                      ) : null}
                    </View>
                    {known && !logins ? (
                      <Toggle
                        accessibilityLabel={providerName(provider)}
                        value={enabled}
                        disabled={!writable || last}
                        onValueChange={(next) => settings.setAll(providerEnabledEdits(settings.read, provider, next))}
                      />
                    ) : null}
                  </View>
                  {logins && status && installed && enabled ? (
                    // Each login with how it signs in now (plan or API key), and a switch to stop using it.
                    // Its dividers end where the ones between providers do.
                    <View style={{ paddingLeft: 22 + space.m, marginRight: -space.m }}>
                      <ProviderLogins
                        status={status}
                        settings={settings}
                        disabled={!online || !writable}
                        onSignIn={() => (signing.current = true)}
                        onSignedIn={() => void load(true)}
                      />
                    </View>
                  ) : null}
                  {guidance && !logins ? (
                    <ActionError size={font.caption} style={{ paddingLeft: 22 + space.m }}>
                      {guidance}
                    </ActionError>
                  ) : null}
                  {!logins && status && plan?.actions.length ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingLeft: 22 + space.m }}>
                      {plan.actions.includes('update') ? (
                        <Button
                          kind="secondary"
                          disabled={!online || busy === provider}
                          title={status.latestVersion ? t('Update to {0}', { '0': status.latestVersion }) : t('Update')}
                          onPress={() => void update(provider)}
                        />
                      ) : null}
                      <Button
                        kind="ghost"
                        disabled={!online || busy === provider}
                        title={t('Check again')}
                        onPress={() => checkAgain(provider)}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            )
          })
        )}
      </Card>
      {stale && statuses && !error ? <Hint>{t('Showing the last result; the host is not reachable.')}</Hint> : null}
      {error && statuses ? <Hint>{error}</Hint> : null}
    </>
  )
}
