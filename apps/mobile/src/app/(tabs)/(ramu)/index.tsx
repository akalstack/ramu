import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { Monitor } from '../../../icons'
import { useStore } from '../../../runtime/store'
import { useSay, useT } from '../../../i18n'
import { Header, Screen } from '../../../components/Screen'
import { Nothing } from '../../../components/NeedsYouParts'
import { RamuHome } from '../../../components/RamuHome'
import { Button } from '../../../components/ui'
import { space } from '../../../theme'

/** Where the app opens: Ramu's list of chats on the chosen host, or the way to pair one. */
export default function RamuScreen() {
  const store = useStore()
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const host = store.computers.find((pc) => pc.id === store.selected)
  if (host && host.status !== 'revoked') return <RamuHome key={host.id} computerId={host.id} />
  return (
    <Screen>
      <Header title={say('Ramu')} back={false} />
      <View style={{ flex: 1, justifyContent: 'center', padding: space.l, gap: space.l }}>
        <Nothing
          icon={Monitor}
          title={host ? t.revokedTitle : t.noComputer}
          detail={host ? t.revokedHint : t.noComputerHint}
        />
        <Button title={t.pair} onPress={() => router.push(host ? '/pair' : '/welcome')} />
      </View>
    </Screen>
  )
}
