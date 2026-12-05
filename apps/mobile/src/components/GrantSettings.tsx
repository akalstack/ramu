import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  grantHasSwitch,
  grantSettingEdit,
  ramuGrants,
  type Grant,
  type GrantInput,
  type GrantPreferences,
} from '@ramu/shared/grants'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { sectionById } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import type { useHostSettings } from '../runtime/useHostSettings'
import { space } from '../theme'
import { RowLabel, ToggleRow } from './SettingRows'
import { Button, Card, Divider, Row, SectionLabel } from './ui'

type Host = ReturnType<typeof useHostSettings>
type HostGrants = Omit<GrantInput, 'preferences'>

/** What the computer says about the grants that are not preferences; a part it cannot say stays unknown. */
export function useHostGrants(hostId: string): [HostGrants, () => void] {
  const store = useStore()
  const [state, setState] = useState<HostGrants>({})
  const read = useCallback(() => {
    const ask = <T,>(work: () => Promise<T>) => work().catch(() => null)
    void Promise.all([
      ask(() => store.invoke(hostId, 'computer.status')),
      ask(() => store.invoke(hostId, 'testDevices.status')),
      ask(() => store.invoke(hostId, 'plugins.list')),
      ask(() => store.invoke(hostId, 'channels.list')),
    ]).then(([computer, devices, connectors, channels]) =>
      setState({
        computer: computer && {
          enabled: computer.enabled,
          available: computer.runtime.available || !!computer.apps?.available,
          permissionsMissing: !!computer.appPermissions && !computer.appPermissions.allGranted,
        },
        testDevices: devices && { enabled: devices.enabled, installed: devices.installed },
        connectors:
          connectors &&
          connectors
            .filter((entry) => entry.source.kind === 'built-in')
            .map((connector) => ({
              id: connector.id,
              name: connector.name,
              enabled: connector.enabled,
              needsSignIn:
                !!connector.accounts?.some((account) => !account.signedIn) ||
                connector.credentials.some((credential) => credential.state !== 'saved'),
            })),
        channels:
          channels &&
          channels.channels.map((channel) => ({
            id: channel.id,
            kind: channel.kind,
            account: channel.account,
            linked: !!channel.owner,
          })),
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the computer changes
  }, [hostId, store.invoke])
  useEffect(read, [read])
  return [state, read]
}

/** The grant preferences as the host last confirmed them, each at its default until it has said. */
export function grantPreferences(host: Host): GrantPreferences {
  const read = <T,>(path: string, fallback: T) => (host.read(path) as T | undefined) ?? fallback
  const defaults = DEFAULT_APP_PREFERENCES
  return {
    browserControl: read('browserControl', defaults.browserControl),
    threadsStartThreads: read('threadsStartThreads', defaults.threadsStartThreads),
    keepAwake: read('keepAwake', defaults.keepAwake),
    defaultAccess: read('defaultAccess', defaults.defaultAccess),
    morningBrief: read('morningBrief', defaults.morningBrief),
    notifications: {
      ...defaults.notifications,
      muted: read('notifications.muted', defaults.notifications.muted),
    },
  }
}

/**
 * What Ramu can do on the selected computer, as the desktop lists it: each grant with a switch that applies at once with
 * Undo, or Set up, which opens the setting itself.
 */
export function GrantSettings({ host, locked }: { host: Host; locked: boolean }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const hostId = host.computerId
  const [state, read] = useHostGrants(hostId)
  if (host.state.status !== 'ready') return null
  const grants = ramuGrants({ ...state, preferences: grantPreferences(host) })
  const open = (grant: Grant) => {
    // A section the phone leaves to the host (Chat apps: a bot token to paste, a manifest to copy) says where it is.
    if (!sectionById(grant.section)) return showToast(say('{0} are set in Ramu on the host.', { 0: say(grant.title) }))
    router.push({
      pathname: '/settings/[section]',
      params: { section: grant.section, ...(grant.target ? { target: grant.target } : {}) },
    })
  }
  const turn = (grant: Grant, on: boolean) => {
    const edit = grantSettingEdit(grant, on)
    // A preference saves through the host's settings, which offer Undo themselves.
    if (edit) return host.set(edit[0], edit[1])
    const control = grant.control
    const call = (value: boolean) =>
      control.kind === 'connector'
        ? store.invoke(hostId, 'plugins.setEnabled', control.id, value)
        : control.kind === 'call'
          ? store.invoke(hostId, control.method, value)
          : Promise.resolve()
    void call(on)
      .then(() => {
        read()
        showToast(say(on ? '{0} turned on' : '{0} turned off', { 0: say(grant.title) }), {
          label: 'Undo',
          run: () => void call(!on).then(read, (reason: unknown) => showError(String(reason), { again: true })),
        })
      })
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason), { again: true }))
  }
  return (
    <>
      <SectionLabel>{say('What Ramu can do')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {grants.map((grant, index) => (
          <View key={grant.id}>
            {index ? <Divider inset={space.l} /> : null}
            {grantHasSwitch(grant) ? (
              <ToggleRow
                title={say(grant.title)}
                help={say(grant.detail, grant.values)}
                value={grant.state === 'on'}
                disabled={locked}
                onChange={(on) => turn(grant, on)}
              />
            ) : (
              <Row style={{ paddingVertical: space.m }} onPress={() => open(grant)}>
                <RowLabel title={say(grant.title)} help={say(grant.detail, grant.values)} />
                <Button
                  title={grant.state === 'setup' ? say('Set up') : say('Change')}
                  kind={grant.state === 'setup' ? 'primary' : 'secondary'}
                  onPress={() => open(grant)}
                />
              </Row>
            )}
          </View>
        ))}
      </Card>
    </>
  )
}
