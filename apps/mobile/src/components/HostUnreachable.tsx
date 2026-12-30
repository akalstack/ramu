import { useState, type ReactNode } from 'react'
import { View, type StyleProp, type TextStyle } from 'react-native'
import { useRouter } from 'expo-router'
import { noOtherHostNote } from '@ramu/shared/hostSwitch'
import { useSay } from '../i18n'
import { useStore, useStoreValue } from '../runtime/store'
import { space } from '../theme'
import { HostSheet } from './HostChip'
import { LoadingLine } from './LoadingLine'
import { Button, T } from './ui'

/** Whether the host is being connected to and not known to be away, so nothing should call it offline yet. */
export const useHostConnecting = (hostId: string | null | undefined): boolean =>
  useStoreValue((store) => {
    const host = store.computers?.find((entry) => entry.id === hostId)
    return host?.status === 'connecting' && !host.again
  })

/** Says why a host's part of a screen is missing: that it is being connected to, or `children` once it is away. */
export function OfflineNote({
  hostId,
  style,
  children,
}: {
  hostId: string | null | undefined
  style?: StyleProp<TextStyle>
  children: ReactNode
}) {
  const say = useSay()
  const connecting = useHostConnecting(hostId)
  return (
    <T tone="text2" style={style}>
      {connecting ? say('Connecting…') : children}
    </T>
  )
}

/**
 * In place of what a screen cannot show while its host is down: why, and the ways on from here. Another host is only
 * ever chosen by the person, in the usual host sheet; `onChoose` is for a screen with a host choice of its own.
 */
export function HostUnreachable({
  hostId,
  message,
  onChoose,
}: {
  hostId: string
  message: string
  onChoose?: (host: string) => void
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const computer = store.computers.find((entry) => entry.id === hostId)
  const connecting = useHostConnecting(hostId)
  const others = store.computers.filter((entry) => entry.id !== hostId && entry.status !== 'revoked')
  const note = noOtherHostNote(others.map((entry) => entry.status === 'online'))
  if (connecting) return <LoadingLine label={say('Connecting…')} style={{ marginVertical: space.xl }} />
  return (
    <View style={{ padding: space.xl, gap: space.m, alignItems: 'center' }}>
      <T tone="text2" style={{ textAlign: 'center', lineHeight: 21 }}>
        {note ? `${message} ${say(note)}` : message}
      </T>
      {others.length ? <Button title={say('Choose another host')} onPress={() => setOpen(true)} /> : null}
      {computer?.status === 'offline' ? (
        <Button kind="ghost" title={say('Try again')} onPress={() => store.retry(hostId)} />
      ) : null}
      {!others.length ? (
        <Button kind="ghost" title={say('Pair a computer')} onPress={() => router.push('/pair')} />
      ) : null}
      <HostSheet open={open} onClose={() => setOpen(false)} value={hostId} onChoose={onChoose ?? store.select} />
    </View>
  )
}
