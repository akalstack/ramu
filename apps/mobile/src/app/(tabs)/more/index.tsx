import { useRouter } from 'expo-router'
import { AppWindow, CalendarClock, Cpu, Gauge, ListChecks, Plug, Settings } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES, MORE_SETTINGS } from '../../../runtime/places'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { InsetGroup } from '../../../components/ui'
import { GroupRow } from '../../../components/ListRow'
import { space } from '../../../theme'

const ICONS = {
  routines: CalendarClock,
  docs: AppWindow,
  usage: Gauge,
  resources: Cpu,
  customize: Plug,
} as const

/**
 * The places that do not need a tab of their own (Routines, Artifacts, Usage and limits, Resources, Customize) as one inset group of
 * one-line rows, and Settings in its own group under them.
 */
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
        contentContainerStyle={{ paddingTop: space.s, paddingBottom: space.xl * 2, gap: space.l }}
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
        <InsetGroup>
          <GroupRow
            icon={Settings}
            title={say(MORE_SETTINGS.label)}
            accessibilityLabel={say(MORE_SETTINGS.label)}
            onPress={() => router.push(MORE_SETTINGS.pathname)}
          />
          <GroupRow
            icon={ListChecks}
            title={say('Getting started')}
            accessibilityLabel={say('Getting started')}
            onPress={() => router.push('/first-run')}
          />
        </InsetGroup>
      </PageScrollView>
    </Screen>
  )
}
