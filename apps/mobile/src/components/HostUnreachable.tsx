import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { noOtherHostNote } from '@ramu/shared/hostSwitch'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { HostSheet } from './HostChip'
import { Button, T } from './ui'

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
  const others = store.computers.filter((entry) => entry.id !== hostId && entry.status !== 'revoked')
  const note = noOtherHostNote(others.map((entry) => entry.status === 'online'))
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
