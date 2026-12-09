import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { Monitor } from '../../../icons'
import { useStore } from '../../../runtime/store'
import { useSay, useT } from '../../../i18n'
import { Header, Screen } from '../../../components/Screen'
import { Nothing } from '../../../components/NeedsYouParts'
import { Button } from '../../../components/ui'
import { WorkTabs } from '../../../components/WorkTabs'
import { WorkThreads } from '../../../components/WorkThreads'
import { workHref, workSegmentOf, workTabOf } from '../../../runtime/places'

/**
 * The Threads tab, where the app opens: the threads and the hosts, or the way to pair a host when none is left. The
 * route keeps its name `/work`, so a link to `/work?tab=…` naming a page that has its own tab or sits under More goes there.
 */
export default function WorkScreen() {
  const { tab: named, ...params } = useLocalSearchParams<Record<string, string>>()
  const store = useStore()
  const tab = workTabOf(named)
  if (tab !== 'work') return <Redirect href={workHref(tab, params)} />
  // One revoked pairing does not hide the hosts still paired; only when none is left does the list give way to pairing.
  if (!store.computers.some((pc) => pc.status !== 'revoked')) return <PairFirst />
  const segment = workSegmentOf(named)
  return <WorkThreads tabs={<WorkTabs value={segment} />} hosts={segment === 'hosts'} />
}

function PairFirst() {
  const store = useStore()
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const host = store.computers.find((pc) => pc.id === store.selected)
  return (
    <Screen>
      <Header title={say('Threads')} back={false} />
      {/* The button stays under the words: as its own row at the bottom it sat behind the floating tab bar. */}
      <Nothing
        icon={Monitor}
        title={host ? t.revokedTitle : t.noComputer}
        detail={host ? t.revokedHint : t.noComputerHint}
        action={<Button title={t.pair} onPress={() => router.push(host ? '/pair' : '/welcome')} />}
      />
    </Screen>
  )
}
