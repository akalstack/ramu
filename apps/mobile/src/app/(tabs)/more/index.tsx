import type { ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { pullRequestCounts } from '@ramu/shared/countBadges'
import { shortHostName } from '@ramu/shared/hostLabel'
import { CalendarClock, FileText, GitPullRequest, SlidersHorizontal } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES } from '../../../runtime/places'
import { useOpenPullRequestRows } from '../../../runtime/pullRequestsWaiting'
import { useStore } from '../../../runtime/store'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { CountBadge, InsetGroup, T } from '../../../components/ui'
import { GroupRow } from '../../../components/ListRow'
import { useSettingsAttention } from '../../../components/SettingsChrome'
import { font, space } from '../../../theme'

const ICONS = { settings: SlidersHorizontal, pulls: GitPullRequest, routines: CalendarClock, docs: FileText } as const

/**
 * The places that do not need a tab of their own: Settings, Pull requests, Routines and Docs, as one inset group. A row
 * says what waits under it where the phone already knows: what Settings needs set up on the selected host, and the
 * pull requests waiting on the person among the open ones.
 */
export default function MoreScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar(40)
  const { selected, computers } = useStore()
  const { attention } = useSettingsAttention()
  // Pull requests waiting on the person are counted here, as the tab's badge counts them.
  const { waiting, other } = pullRequestCounts(useOpenPullRequestRows())
  const hostName = shortHostName(computers.find((computer) => computer.id === selected)?.name ?? '')
  const need = (text: string) => (
    <T size={font.rowSecondary} weight="500" tone="need">
      {text}
    </T>
  )
  const joined = (first: ReactNode, rest: string) =>
    first ? (
      <>
        {first}
        {rest ? ` · ${rest}` : ''}
      </>
    ) : (
      rest || undefined
    )
  const details = {
    settings: joined(attention.length ? need(say('{0} to set up', { 0: attention.length })) : null, hostName),
    pulls: joined(
      waiting ? need(say('{0} wait on you', { 0: waiting })) : null,
      waiting + other ? say('{0} open', { 0: waiting + other }) : '',
    ),
    routines: undefined,
    docs: undefined,
  }
  return (
    <Screen>
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('More')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: space.s, paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('More')}</LargeTitle>
        <InsetGroup>
          {MORE_PAGES.map((page) => {
            const count = page.key === 'pulls' ? waiting : 0
            return (
              <GroupRow
                key={page.key}
                icon={ICONS[page.key]}
                title={say(page.label)}
                detail={details[page.key]}
                meta={count ? <CountBadge count={count} /> : null}
                accessibilityLabel={
                  count ? `${say(page.label)}, ${say('{0} need you', { 0: count })}` : say(page.label)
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
