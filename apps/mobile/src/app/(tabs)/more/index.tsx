import { useRouter } from 'expo-router'
import { AppWindow, CalendarClock } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES } from '../../../runtime/places'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { InsetGroup } from '../../../components/ui'
import { GroupRow } from '../../../components/ListRow'
import { space } from '../../../theme'

const ICONS = { routines: CalendarClock, docs: AppWindow } as const

/** The places that do not need a tab of their own, Routines and Artifacts, as one inset group of one-line rows. */
export default function MoreScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar(40)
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
          {MORE_PAGES.map((page) => (
            <GroupRow
              key={page.key}
              icon={ICONS[page.key]}
              title={say(page.label)}
              accessibilityLabel={say(page.label)}
              onPress={() => router.push(page.pathname)}
            />
          ))}
        </InsetGroup>
      </PageScrollView>
    </Screen>
  )
}
