import { useCallback, useState } from 'react'
import { Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import { ScreenCovered } from '../../components/screenCovered'
import { HoldStore } from '../../runtime/store'
import { useTheme } from '../../theme'
import { HoldBackgroundWork, useBackgroundWork } from '../../runtime/backgroundWork'
import { useNeedsYouCount } from '../../runtime/needsYouWaiting'
import { PullRequestFeed, useOpenPullRequestRows } from '../../runtime/pullRequestsWaiting'
import { badgeText, needsYouThreadKeys, pullRequestsWaitingElsewhere } from '@ramu/shared/countBadges'
import { useSay, useT } from '../../i18n'
import chatMark from '../../../assets/tabs/chat.png'
import chatMarkSelected from '../../../assets/tabs/chat-selected.png'

// The app's places, as a native tab bar (Liquid Glass on iOS 26), the same four the desktop has: Chat, Work, Needs you and
// Settings. Each tab holds its own stack, so a thread opened from any of them pushes on the root stack above the bar.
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
  // Needs you counts what its screen lists as waiting on the person; Work counts the pull requests waiting on them that
  // no thread on Needs you holds, so one thing is never counted on both tabs (see packages/shared/src/countBadges.ts).
  const workWaiting = pullRequestsWaitingElsewhere(useOpenPullRequestRows(), needsYouThreadKeys(needsYou))
  const waitingLabel = (tab: string, count: number) =>
    count > 0 ? `${tab}, ${say('{0} need you', { 0: count })}` : undefined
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
          badgeBackgroundColor: c.bad,
          badgeTextColor: '#ffffff',
        }
      : {}
  return (
    // On iPad the bar can become UIKit's sidebar (iPadOS 18+), so a wide screen gets the side navigation iPad apps use.
    <ScreenCovered value={covered}>
      <NativeTabs tintColor={c.accent} minimizeBehavior="onScrollDown" sidebarAdaptable {...material}>
        <NativeTabs.Trigger name="(ramu)">
          {/* Ramu's r., as on the desktop's rail: a template image tinted like the symbols beside it, heavier when selected. */}
          <NativeTabs.Trigger.Icon src={{ default: chatMark, selected: chatMarkSelected }} renderingMode="template" />
          <NativeTabs.Trigger.Label>{say('Chat')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="work" accessibilityLabel={waitingLabel(say('Work'), workWaiting)}>
          <NativeTabs.Trigger.Icon sf={{ default: 'square.stack', selected: 'square.stack.fill' }} md="stacks" />
          <NativeTabs.Trigger.Label>{say('Work')}</NativeTabs.Trigger.Label>
          {workWaiting > 0 ? <NativeTabs.Trigger.Badge>{badgeText(workWaiting)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="needs-you" accessibilityLabel={waitingLabel(t.needsYou, needsYouCount)}>
          <NativeTabs.Trigger.Icon sf={{ default: 'tray', selected: 'tray.fill' }} md="inbox" />
          <NativeTabs.Trigger.Label>{t.needsYou}</NativeTabs.Trigger.Label>
          {needsYouCount > 0 ? <NativeTabs.Trigger.Badge>{badgeText(needsYouCount)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="settings">
          <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
          <NativeTabs.Trigger.Label>{t.settings}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    </ScreenCovered>
  )
}
