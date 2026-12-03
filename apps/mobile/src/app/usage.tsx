import { Platform } from 'react-native'
import { useSay } from '../i18n'
import { space } from '../theme'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { CostDashboard } from '../components/CostDashboard'

/**
 * Usage on every paired host, as the desktop's Usage page: what agents' work cost, what subscriptions saved and where
 * the tokens went, by period, account and host. It is opened from the Inbox and from plan usage, not from Settings.
 */
export default function UsageScreen() {
  const say = useSay()
  const edge = useScrolledUnderBar()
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
        <CostDashboard />
      </PageScrollView>
    </Screen>
  )
}
