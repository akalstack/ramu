import { useState } from 'react'
import { Platform } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSay } from '../i18n'
import { space } from '../theme'
import { useStore } from '../runtime/store'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { Segmented } from '../components/ui'
import { CostDashboard } from '../components/CostDashboard'
import { PlanLimits } from '../components/PlanUsage'

type UsageTab = 'limits' | 'cost'

/**
 * Usage on every paired host, as the desktop's Usage page, in two tabs: each login's plan limits now, and what agents'
 * work cost, what subscriptions saved and where the tokens went, by period, account and host. It is opened from the
 * Needs you and from plan usage, not from Settings; a link may open it on the cost tab.
 */
export default function UsageScreen() {
  const say = useSay()
  const store = useStore()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ tab?: string }>()
  const [tab, setTab] = useState<UsageTab>(params.tab === 'cost' ? 'cost' : 'limits')
  const hosts = store.computers.filter((computer) => computer.status !== 'revoked').map((computer) => computer.id)
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Usage')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Usage')}</LargeTitle>
        <Segmented<UsageTab>
          style={{ marginHorizontal: space.l, marginBottom: space.s }}
          value={tab}
          onChange={setTab}
          options={[
            { key: 'limits', label: say('Plan limits') },
            { key: 'cost', label: say('Cost & tokens') },
          ]}
        />
        {tab === 'limits' ? <PlanLimits hosts={hosts} active /> : <CostDashboard />}
      </PageScrollView>
    </Screen>
  )
}
