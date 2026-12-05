import { useCallback, useState } from 'react'
import { Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import { ScreenCovered } from '../../components/screenCovered'
import { HoldStore } from '../../runtime/store'
import { useTheme } from '../../theme'
import { useBackgroundWork } from '../../runtime/backgroundWork'
import { usePullRequestsWaiting } from '../../runtime/pullRequestsWaiting'
import { useSay, useT } from '../../i18n'

// The app's places, as a native tab bar (Liquid Glass on iOS 26), the same four the desktop has: Ramu, Work, Needs you and
// Settings. Each tab holds its own stack, so a thread opened from any of them pushes on the root stack above the bar.
export default function TabsLayout() {
  const { c, scheme } = useTheme()
  const t = useT()
  const say = useSay()
  const { needsYou } = useBackgroundWork()
  const pullsWaiting = usePullRequestsWaiting()
  // A thread, a sheet or Settings over the tabs: what is under it waits for the store, instead of following every
  // change, and its working animations rest.
  const [covered, setCovered] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setCovered(false)
      return () => setCovered(true)
    }, []),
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
          iconColor: { default: c.muted, selected: c.text },
          labelStyle: { default: { color: c.muted }, selected: { color: c.text } },
          badgeBackgroundColor: c.bad,
          badgeTextColor: '#ffffff',
        }
      : {}
  return (
    // On iPad the bar can become UIKit's sidebar (iPadOS 18+), so a wide screen gets the side navigation iPad apps use.
    <HoldStore hold={covered}>
      <ScreenCovered value={covered}>
        <NativeTabs tintColor={c.accent} minimizeBehavior="onScrollDown" sidebarAdaptable {...material}>
          <NativeTabs.Trigger name="(ramu)">
            <NativeTabs.Trigger.Icon sf={{ default: 'bubble.left', selected: 'bubble.left.fill' }} md="chat_bubble" />
            <NativeTabs.Trigger.Label>{say('Ramu')}</NativeTabs.Trigger.Label>
            {/* Ramu's chat says what needs the person, so its tab carries the same count. */}
            {needsYou.needsYou > 0 ? (
              <NativeTabs.Trigger.Badge>{String(needsYou.needsYou)}</NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="work">
            <NativeTabs.Trigger.Icon sf={{ default: 'square.stack', selected: 'square.stack.fill' }} md="stacks" />
            <NativeTabs.Trigger.Label>{say('Work')}</NativeTabs.Trigger.Label>
            {pullsWaiting > 0 ? <NativeTabs.Trigger.Badge>{String(pullsWaiting)}</NativeTabs.Trigger.Badge> : null}
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="needs-you">
            <NativeTabs.Trigger.Icon sf={{ default: 'tray', selected: 'tray.fill' }} md="inbox" />
            <NativeTabs.Trigger.Label>{t.needsYou}</NativeTabs.Trigger.Label>
            {needsYou.needsYou > 0 ? (
              <NativeTabs.Trigger.Badge>{String(needsYou.needsYou)}</NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="settings">
            <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
            <NativeTabs.Trigger.Label>{t.settings}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        </NativeTabs>
      </ScreenCovered>
    </HoldStore>
  )
}
