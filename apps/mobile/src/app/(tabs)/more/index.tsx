import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { pullRequestCounts } from '@ramu/shared/countBadges'
import { CalendarClock, ChevronRight, FileText, GitPullRequest, Settings } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES } from '../../../runtime/places'
import { useOpenPullRequestRows } from '../../../runtime/pullRequestsWaiting'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { CountBadge, Divider, ROW_INSET, Row, T } from '../../../components/ui'
import { space, useTheme } from '../../../theme'

const ICONS = { settings: Settings, pulls: GitPullRequest, routines: CalendarClock, docs: FileText } as const

/** The places that do not need a tab of their own: Settings, Pull requests, Routines and Docs. */
export default function MoreScreen() {
  const say = useSay()
  const router = useRouter()
  const { c } = useTheme()
  const edge = useScrolledUnderBar(40)
  // Pull requests waiting on the person are counted here, as the tab's badge counts them.
  const waiting = pullRequestCounts(useOpenPullRequestRows()).waiting
  return (
    <Screen>
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('More')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('More')}</LargeTitle>
        {MORE_PAGES.map((page, index) => {
          const Icon = ICONS[page.key]
          const count = page.key === 'pulls' ? waiting : 0
          return (
            <View key={page.key}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row
                accessibilityLabel={
                  count ? `${say(page.label)}, ${say('{0} need you', { 0: count })}` : say(page.label)
                }
                onPress={() => router.push(page.pathname)}
              >
                <Icon size={18} color={c.text2} />
                <T numberOfLines={1} style={{ flex: 1 }}>
                  {say(page.label)}
                </T>
                {count ? <CountBadge count={count} /> : null}
                <ChevronRight size={16} color={c.text3} />
              </Row>
            </View>
          )
        })}
      </PageScrollView>
    </Screen>
  )
}
