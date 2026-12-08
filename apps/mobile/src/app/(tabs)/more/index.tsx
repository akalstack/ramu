import { useRouter } from 'expo-router'
import { pullRequestCounts } from '@ramu/shared/countBadges'
import { AppWindow, CalendarClock, GitPullRequest, SlidersHorizontal } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES } from '../../../runtime/places'
import { useOpenPullRequestRows } from '../../../runtime/pullRequestsWaiting'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { CountBadge, InsetGroup } from '../../../components/ui'
import { GroupRow } from '../../../components/ListRow'
import { useSettingsAttention } from '../../../components/SettingsChrome'
import { space } from '../../../theme'

const ICONS = { settings: SlidersHorizontal, pulls: GitPullRequest, routines: CalendarClock, docs: AppWindow } as const

/**
 * The places that do not need a tab of their own: Settings, Pull requests, Routines and Artifacts, as one inset group of
 * one-line rows. A row counts only what waits under it: what Settings needs set up on the selected host, and the pull
 * requests waiting on the person.
 */
export default function MoreScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar(40)
  const { attention } = useSettingsAttention()
  // Pull requests waiting on the person are counted here, as the tab's badge counts them.
  const { waiting } = pullRequestCounts(useOpenPullRequestRows())
  // One line per page; only what waits on the person is counted at its end: Settings to set up, pull requests on you.
  const counts = { settings: attention.length, pulls: waiting, routines: 0, docs: 0 }
  const countLabel = { settings: '{0} to set up', pulls: '{0} wait on you', routines: '', docs: '' }
  return (
    <Screen>
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('More')} />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: space.s, paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('More')}</LargeTitle>
        <InsetGroup>
          {MORE_PAGES.map((page) => {
            const count = counts[page.key]
            return (
              <GroupRow
                key={page.key}
                icon={ICONS[page.key]}
                title={say(page.label)}
                meta={count ? <CountBadge count={count} /> : null}
                accessibilityLabel={
                  count ? `${say(page.label)}, ${say(countLabel[page.key], { 0: count })}` : say(page.label)
                }
                onPress={() => router.push(page.pathname)}
              />
            )
          })}
        </InsetGroup>
      </PageScrollView>
    </Screen>
  )
}
