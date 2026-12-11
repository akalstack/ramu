import { Platform } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSay } from '../i18n'
import { space } from '../theme'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { MemoryManager } from '../components/MemoryManager'

/**
 * What agents remember on a host, to search, add, edit, delete and restore from its history. Settings links here;
 * `host` opens it on that host, and `note` opens that note.
 */
export default function MemoryScreen() {
  const say = useSay()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host?: string; note?: string }>()
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Memory')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Memory')}</LargeTitle>
        <MemoryManager
          {...(params.host ? { initialHost: params.host } : {})}
          {...(params.note ? { initialNote: params.note } : {})}
        />
      </PageScrollView>
    </Screen>
  )
}
