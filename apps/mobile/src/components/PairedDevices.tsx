import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { osLine } from '@ramu/shared/deviceOs'
import type { NetworkStatus } from '@ramu/shared/types'
import { ChevronRight } from '../icons'
import { ago, useSay } from '../i18n'
import { deviceRows, devicesAccess } from '../runtime/hostDevices'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { DeviceIcon } from './DeviceIcon'
import { RowLabel } from './SettingRows'
import { Card, Divider, Row, SectionLabel, T, iconRowDivider } from './ui'
import { useHostChanges } from '../runtime/useHostChanges'

/**
 * The phones and computers paired with the chosen host, listed on the host's own page so the person sees them without
 * opening anything; Devices renames, removes and connects them. Without the Change settings permission the row says
 * how to see them instead, and a view-only phone shows nothing, since the host would not answer it.
 */
export function PairedDevices({ computerId, name }: { computerId: string; name: string }) {
  const say = useSay()
  const router = useRouter()
  const { c } = useTheme()
  const store = useStore()
  const { invoke } = store
  const host = store.computers.find((computer) => computer.id === computerId)
  const access = devicesAccess(host?.access, store.permissions[computerId], Date.now())
  const online = host?.status === 'online'
  const [status, setStatus] = useState<NetworkStatus | null>(null)
  const [changes, setChanges] = useState(0)
  useHostChanges(computerId, ['devices:changed'], () => setChanges((value) => value + 1))
  // Kept through a re-read; only another host's card starts empty.
  useEffect(() => setStatus(null), [computerId])
  useEffect(() => {
    if (!online || access !== 'manage') return
    let live = true
    void invoke(computerId, 'network.status').then(
      (next) => live && setStatus(next),
      () => {},
    )
    return () => {
      live = false
    }
  }, [computerId, online, access, invoke, changes])
  if (access === 'viewer') return null
  const rows = status ? deviceRows(status) : []
  const open = () => router.push('/devices')
  return (
    <>
      <SectionLabel>{say('Paired with {0}', { 0: name })}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {rows.map((row, index) => (
          <View key={row.device.id}>
            {index ? <Divider {...iconRowDivider(24)} /> : null}
            <Row onPress={open}>
              <View style={{ width: 24, alignItems: 'center' }}>
                <DeviceIcon os={row.device.os} name={row.device.name} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T numberOfLines={1}>{row.self ? say('{0} (this device)', { 0: row.device.name }) : row.device.name}</T>
                <T size={font.caption} tone="text2" numberOfLines={1}>
                  {[
                    osLine(row.device.os),
                    row.self
                      ? ''
                      : row.device.lastSeenAt
                        ? say('last seen {0}', { 0: ago(row.device.lastSeenAt) })
                        : say('never seen'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </T>
              </View>
            </Row>
          </View>
        ))}
        {rows.length ? <Divider inset={space.l} /> : null}
        <Row onPress={open}>
          <RowLabel
            title={access === 'request' ? say('See paired devices') : say('Manage devices and linked hosts')}
            help={
              access === 'request'
                ? say('{0} allows this device once, then you can rename, remove or connect them here.', { 0: name })
                : !online
                  ? say('Connect to {0} to manage its devices.', { 0: name })
                  : say('Connect or remove devices, and choose which hosts can start threads here.')
            }
          />
          <ChevronRight size={16} color={c.text2} />
        </Row>
      </Card>
    </>
  )
}
