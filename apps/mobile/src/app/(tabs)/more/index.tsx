import { useRouter } from 'expo-router'
import { AppWindow, Bell, CalendarClock, Cpu, Gauge, ListChecks, Plug, Settings } from '../../../icons'
import { useSay } from '../../../i18n'
import { MORE_PAGES, MORE_SETTINGS } from '../../../runtime/places'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../../../components/Screen'
import { InsetGroup, T } from '../../../components/ui'
import { notificationCount } from '../../../runtime/notificationList'
import { useStoreFields } from '../../../runtime/store'
import { GroupRow } from '../../../components/ListRow'
import { ROW_FONT_LIMIT, font, space } from '../../../theme'

const ICONS = {
  notifications: Bell,
  routines: CalendarClock,
  docs: AppWindow,
  usage: Gauge,
  resources: Cpu,
  customize: Plug,
} as const

/**
 * The places that do not need a tab of their own (Notifications with its count, Routines, Artifacts, Usage and limits, Resources, Customize) as one inset group of
 * one-line rows, and Settings in its own group under them.
 */
export default function MoreScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar(40)
  // As the desktop's status bar counts them: how many notices the hosts are keeping.
  const { unread } = useStoreFields((store) => ({
    unread: notificationCount(
      store.notices,
      store.computers.map((pc) => pc.id),
    ),
  }))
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
              accessibilityLabel={
                page.key === 'notifications' && unread ? `${say(page.label)}, ${unread}` : say(page.label)
              }
              meta={
                page.key === 'notifications' && unread ? (
                  <T
                    maxFontSizeMultiplier={ROW_FONT_LIMIT}
                    size={font.control}
                    tone="text3"
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {unread}
                  </T>
                ) : undefined
              }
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
