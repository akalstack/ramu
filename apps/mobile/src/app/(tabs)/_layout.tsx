import { useCallback, useState } from 'react'
import { Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Tabs as JsTabs } from 'expo-router/js-tabs'
import { NativeTabs } from 'expo-router/native-tabs'
import { CircleDot, Ellipsis, GitPullRequest, Inbox, Layers } from '../../icons'
import { font } from '../../theme'
import { ScreenCovered } from '../../components/screenCovered'
import { HoldStore } from '../../runtime/store'
import { useTheme } from '../../theme'
import { HoldBackgroundWork, useBackgroundWork } from '../../runtime/backgroundWork'
import { useNeedsYouCount } from '../../runtime/needsYouWaiting'
import { PullRequestFeed, useOpenPullRequestRows } from '../../runtime/pullRequestsWaiting'
import { badgeText, needsYouThreadKeys, pullRequestsWaitingElsewhere } from '@ramu/shared/countBadges'
import { useSay, useT } from '../../i18n'

// The app's places, as a native tab bar at the bottom (Liquid Glass on iOS 26): Threads (where the app opens, its route
// still /work), Needs you, Pull requests, Issues and More, which holds Routines, Artifacts, Usage and limits, and
// Settings; on iOS, Search sits apart at the bar's end. Each tab holds its own stack, so a thread opened from any of
// them pushes on the root stack above the bar, full screen.
export default function TabsLayout() {
  // A chat, a thread, a sheet or Settings over the tabs: everything under it, the bar's counts included, keeps the store
  // and the background work as they were instead of following every change, and its working animations rest. Both
  // holds sit above the whole tab tree, so a reply streaming on screen draws nothing beneath it.
  const [covered, setCovered] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setCovered(false)
      return () => setCovered(true)
    }, []),
  )
  return (
    <HoldStore hold={covered}>
      <HoldBackgroundWork hold={covered}>
        <PullRequestFeed>
          <Tabs covered={covered} />
        </PullRequestFeed>
      </HoldBackgroundWork>
    </HoldStore>
  )
}

function Tabs({ covered }: { covered: boolean }) {
  const { c, scheme } = useTheme()
  const t = useT()
  const say = useSay()
  const { needsYou } = useBackgroundWork()
  const needsYouCount = useNeedsYouCount()
  // Needs you counts what its screen lists as waiting on the person; Pull requests counts the ones waiting on them that
  // no thread on Needs you holds, so one thing is never counted on both tabs (see packages/shared/src/countBadges.ts).
  const pullsWaiting = pullRequestsWaitingElsewhere(useOpenPullRequestRows(), needsYouThreadKeys(needsYou))
  const waitingLabel = (tab: string, count: number) =>
    count > 0 ? `${tab}, ${say('{0} need you', { 0: count })}` : undefined
  if (Platform.OS === 'web')
    return (
      <ScreenCovered value={covered}>
        <WebTabs needsYou={needsYouCount} pulls={pullsWaiting} waitingLabel={waitingLabel} />
      </ScreenCovered>
    )
  // iOS keeps UIKit's own (Liquid Glass) bar. Android gets the Material 3 navigation bar, coloured from our palette.
  const material =
    Platform.OS === 'android'
      ? {
          backgroundColor: c.raised2,
          labelVisibilityMode: 'labeled' as const,
          indicatorColor: scheme === 'dark' ? '#40376b' : '#e4dbff',
          // Material 3's pressed state layer (the text color at about 10%), not the platform's darker default.
          rippleColor: c.pressed,
          iconColor: { default: c.text2, selected: c.text },
          labelStyle: { default: { color: c.text2 }, selected: { color: c.text } },
          // The primary accent, as every count of what waits on the person is, on the desktop's rail too.
          badgeBackgroundColor: c.primary,
          badgeTextColor: c.primaryInk,
        }
      : {}
  return (
    // On iPad the bar can become UIKit's sidebar (iPadOS 18+), so a wide screen gets the side navigation iPad apps use.
    <ScreenCovered value={covered}>
      <NativeTabs tintColor={c.accent} minimizeBehavior="onScrollDown" sidebarAdaptable {...material}>
        <NativeTabs.Trigger name="work">
          <NativeTabs.Trigger.Icon sf={{ default: 'square.stack', selected: 'square.stack.fill' }} md="stacks" />
          <NativeTabs.Trigger.Label>{say('Threads')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="needs-you" accessibilityLabel={waitingLabel(t.needsYou, needsYouCount)}>
          <NativeTabs.Trigger.Icon sf={{ default: 'tray', selected: 'tray.fill' }} md="inbox" />
          <NativeTabs.Trigger.Label>{t.needsYouTab}</NativeTabs.Trigger.Label>
          {needsYouCount > 0 ? <NativeTabs.Trigger.Badge>{badgeText(needsYouCount)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="pulls" accessibilityLabel={waitingLabel(say('Pull requests'), pullsWaiting)}>
          <NativeTabs.Trigger.Icon sf="arrow.triangle.pull" md="merge" />
          <NativeTabs.Trigger.Label>{say('Pull requests')}</NativeTabs.Trigger.Label>
          {pullsWaiting > 0 ? <NativeTabs.Trigger.Badge>{badgeText(pullsWaiting)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="issues">
          <NativeTabs.Trigger.Icon
            sf={{ default: 'smallcircle.circle', selected: 'smallcircle.circle.fill' }}
            md="adjust"
          />
          <NativeTabs.Trigger.Label>{say('Issues')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="more">
          <NativeTabs.Trigger.Icon sf="ellipsis" md="more_horiz" />
          <NativeTabs.Trigger.Label>{say('More')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        {/* iOS sets search apart at the bar's end; Android keeps five places and Search in each page's top bar. */}
        {Platform.OS === 'ios' ? (
          <NativeTabs.Trigger name="search" role="search">
            <NativeTabs.Trigger.Label>{say('Search')}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ) : null}
      </NativeTabs>
    </ScreenCovered>
  )
}

/**
 * The web build's bar. Expo's native tabs draw a floating pill at the top on the web, which clipped the last tab; this
 * is the same five places at the bottom, as on iOS and Android, so the web build shows the app as the phone has it.
 */
function WebTabs({
  needsYou,
  pulls,
  waitingLabel,
}: {
  needsYou: number
  pulls: number
  waitingLabel: (tab: string, count: number) => string | undefined
}) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const badge = (count: number) => (count > 0 ? badgeText(count) : undefined)
  return (
    <JsTabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.text2,
        // Tall enough for the icon and a label in either language, so neither is cut at the bottom edge.
        tabBarStyle: { backgroundColor: c.page, borderTopColor: c.line, height: 68, paddingTop: 6, paddingBottom: 8 },
        tabBarLabelStyle: { fontSize: font.micro, lineHeight: 14, fontWeight: '500' },
        tabBarBadgeStyle: {
          backgroundColor: c.primary,
          color: c.primaryInk,
          fontSize: font.micro,
        },
        sceneStyle: { backgroundColor: c.stage },
      }}
    >
      <JsTabs.Screen
        name="work"
        options={{ title: say('Threads'), tabBarIcon: ({ color, size }) => <Layers size={size} color={color} /> }}
      />
      <JsTabs.Screen
        name="needs-you"
        options={{
          title: t.needsYouTab,
          tabBarBadge: badge(needsYou),
          tabBarAccessibilityLabel: waitingLabel(t.needsYou, needsYou),
          tabBarIcon: ({ color, size }) => <Inbox size={size} color={color} />,
        }}
      />
      <JsTabs.Screen
        name="pulls"
        options={{
          title: say('Pull requests'),
          tabBarBadge: badge(pulls),
          tabBarAccessibilityLabel: waitingLabel(say('Pull requests'), pulls),
          tabBarIcon: ({ color, size }) => <GitPullRequest size={size} color={color} />,
        }}
      />
      <JsTabs.Screen
        name="issues"
        options={{
          title: say('Issues'),
          tabBarIcon: ({ color, size }) => <CircleDot size={size} color={color} />,
        }}
      />
      <JsTabs.Screen
        name="more"
        options={{
          title: say('More'),
          tabBarIcon: ({ color, size }) => <Ellipsis size={size} color={color} />,
        }}
      />
      {/* iOS's search tab; the web build searches from each page's header, as Android does. */}
      <JsTabs.Screen name="search" options={{ href: null }} />
    </JsTabs>
  )
}
