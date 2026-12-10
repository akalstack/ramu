import { useCallback, useState } from 'react'
import { Platform, RefreshControl } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSay } from '../i18n'
import { space, useTheme } from '../theme'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { HostResources } from '../components/HostResources'

/**
 * Resources on every connected host, as the desktop's Resources page: Ramu's total, the host's memory, CPU, room for
 * agents and storage, then what each thread holds, heaviest first. Reachable from More next to Usage and limits.
 */
export default function ResourcesScreen() {
  const say = useSay()
  const { c } = useTheme()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host?: string }>()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const onRefresh = useCallback(() => {
    setRefreshing(true)
    setRefreshKey((value) => value + 1)
  }, [])
  const onRefreshed = useCallback(() => setRefreshing(false), [])
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Resources')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.text2} />}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Resources')}</LargeTitle>
        <HostResources host={params.host ?? null} refreshKey={refreshKey} onRefreshed={onRefreshed} />
      </PageScrollView>
    </Screen>
  )
}
