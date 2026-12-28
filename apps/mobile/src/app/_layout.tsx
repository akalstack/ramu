import { PhoneBackup } from '../components/PhoneBackup'
import { SettingQueue } from '../components/SettingQueue'
import { AccountRenewal } from '../components/AccountRenewal'
import { PhoneThemeSync } from '../components/PhoneThemeSync'
import { ComputerUseProvider } from '../runtime/computerUse'
import { LiveActivityMonitor } from '../components/LiveActivityMonitor'
import { Alerts } from '../components/Alerts'
import { StartupScreen } from '../components/StartupScreen'
import { PushRouting } from '../components/PushRouting'
import { NoticeBanner } from '../components/NoticeBanner'
import { UndoToast } from '../components/UndoToast'
import { showError } from '../runtime/toast'
import { Overlays } from '../components/Overlays'
import { NeedsYouBadge } from '../components/NeedsYouBadge'
import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider as NavigationThemeProvider,
  type Href,
  usePathname,
  useRouter,
} from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { arrivalAnimation, routeTitle } from '../runtime/navigation'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardMotion } from '../components/Keyboard'
import { ThemeProvider, statusBarStyle, useTheme } from '../theme'
import { ThemeBackground } from '../theme/ThemeBackground'
import { ToneReader } from '../theme/ToneReader'
import { useEffect, useMemo, useRef } from 'react'
import { Platform } from 'react-native'
import { setHapticsEnabled } from '../components/ui'
import { StoreProvider, useStore } from '../runtime/store'
import { usePhoneUsageSharing } from '../runtime/usageSharing'
import { installPhoneCrashReports, usePhoneCrashReports } from '../runtime/problemReports'
import { BackgroundWorkProvider } from '../runtime/backgroundWork'
import { NeedsYouWaitingProvider } from '../runtime/needsYouWaiting'
import { WELCOME_DISMISSED, showWelcome } from '../runtime/pairingModel'
import { ONBOARDING_STEP, resumesOnboarding } from '../runtime/onboardingModel'
import { OPEN_ON_KEY, isStartPath, openOnOf, placeToKeep, placeToOpen } from '../runtime/openOn'
import { readLastPlace, saveLastPlace } from '../storage'

// Deep links (and notification taps) into a sheet or chat still get the tabs underneath,
// so sheets present as sheets and back always has somewhere to go.
export const unstable_settings = { anchor: '(tabs)' }

// A crash anywhere below shows a recoverable screen instead of the developer error screen.
export { AppErrorBoundary as ErrorBoundary } from '../components/AppErrorBoundary'

/**
 * Opens the first-run steps once per launch on a phone with no host, or one that left them part way after pairing, unless
 * a link opened another screen. Otherwise, with Open Ramu on set to Where you left off, it goes back to the tab or thread
 * on screen when the app last closed.
 */
function WelcomeGate() {
  const store = useStore()
  const router = useRouter()
  const path = usePathname()
  const checked = useRef(false)
  const openOn = openOnOf(store.drafts[OPEN_ON_KEY])
  usePhoneUsageSharing(store.ready, store.language, store.computers.length)
  useEffect(() => {
    if (!store.ready || checked.current) return
    checked.current = true
    const hosts = store.computers.length
    if (Platform.OS === 'web' && !hosts) {
      if (path === '/pair') return
      const frame = requestAnimationFrame(() => router.replace('/pair'))
      return () => cancelAnimationFrame(frame)
    }
    // A first run left part way after pairing (before notifications or done) resumes where it was.
    const resuming = resumesOnboarding(store.drafts[ONBOARDING_STEP], hosts) && isStartPath(path)
    const welcome =
      resuming || showWelcome({ hosts, dismissed: store.drafts[WELCOME_DISMISSED] === 'yes', start: isStartPath(path) })
    const place = welcome ? null : placeToOpen({ openOn, saved: readLastPlace(), path, hosts })
    if (!welcome && !place) return
    const frame = requestAnimationFrame(() => (place ? router.navigate(place as Href) : router.push('/welcome')))
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once, when the saved state has loaded
  }, [store.ready])
  // Kept only once the start above was decided, so the threads tab every launch begins on does not replace the saved place.
  useEffect(() => {
    if (openOn !== 'last' || !checked.current) return
    const place = placeToKeep(path)
    if (place) saveLastPlace(place)
  }, [openOn, path])
  return null
}

installPhoneCrashReports()

function Navigator() {
  const { c, scheme } = useTheme()
  const store = useStore()
  usePhoneCrashReports()
  useEffect(() => setHapticsEnabled(store.drafts.haptics !== 'off'), [store.drafts.haptics])
  // The root view (behind the splash's hand-over, transitions and the keyboard) is the window color the splash and
  // the startup mark show, in either appearance, so nothing flashes a different shade.
  useEffect(() => {
    if (Platform.OS !== 'web') void SystemUI.setBackgroundColorAsync(c.window).catch(() => {})
  }, [c.window])
  // The native bars (header, tab bar) read this theme, so it carries our palette instead of the stock one.
  const navigationTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme
    return {
      ...base,
      colors: { ...base.colors, primary: c.accent, background: c.stage, card: c.page, text: c.text, border: c.line },
    }
  }, [scheme, c])
  // Errors show as a toast under the header and clear themselves.
  const error = store.error
  useEffect(() => {
    if (!error) return
    showError(error)
    store.dismissError()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shows each new error once; the store's methods are stable
  }, [error])
  return (
    <StartupScreen ready={store.ready}>
      <NoticeBanner />
      <UndoToast />
      <Overlays />
      <NeedsYouBadge />
      <PushRouting />
      <LiveActivityMonitor />
      <PhoneBackup />
      <SettingQueue />
      <AccountRenewal />
      <PhoneThemeSync />
      <WelcomeGate />
      <ToneReader />
      <StatusBar style={statusBarStyle(c.window, scheme)} />
      <ThemeBackground />
      <NavigationThemeProvider value={navigationTheme}>
        <Stack
          screenOptions={{
            title: '',
            headerBackButtonDisplayMode: 'minimal',
            headerShown: Platform.OS !== 'web',
            headerStyle: { backgroundColor: c.page },
            contentStyle: { backgroundColor: c.stage },
          }}
        >
          <Stack.Screen name="(tabs)" options={({ route }) => ({ headerShown: false, title: routeTitle(route) })} />
          <Stack.Screen name="activity" />
          <Stack.Screen name="explorer" />
          <Stack.Screen name="file" />
          <Stack.Screen name="host-files" />
          <Stack.Screen name="scratchpad" />
          <Stack.Screen
            name="chat/[id]/index"
            options={({ route }) => ({
              animation: arrivalAnimation((route.params as { started?: string } | undefined)?.started),
            })}
          />
          <Stack.Screen name="chat/[id]/threads" />
          <Stack.Screen name="chat/[id]/work" />
          <Stack.Screen name="chat/[id]/changes" />
          <Stack.Screen name="chat/[id]/file" />
          <Stack.Screen name="chat/[id]/aside" />
          <Stack.Screen name="chat/[id]/agent" />
          <Stack.Screen name="chat/[id]/terminal" />
          <Stack.Screen name="terminal" />
          <Stack.Screen name="chat/[id]/scm" />
          <Stack.Screen name="chat/[id]/revision" />
          <Stack.Screen name="chat/[id]/pull-request" />
          <Stack.Screen name="chat/[id]/pull-requests" />
          <Stack.Screen name="usage" />
          <Stack.Screen name="memory" />
          <Stack.Screen name="resources" />
          <Stack.Screen name="problems" />
          <Stack.Screen name="chat-app" />
          <Stack.Screen name="archived" />
          <Stack.Screen name="project-settings" />
          <Stack.Screen name="report" options={{ presentation: 'modal' }} />
          <Stack.Screen name="instructions" options={{ presentation: 'modal' }} />
          <Stack.Screen name="chat-context" options={{ presentation: 'modal' }} />
          <Stack.Screen name="project-group" options={{ presentation: 'modal' }} />
          <Stack.Screen name="tidy-up" options={{ presentation: 'modal' }} />
          <Stack.Screen name="customize" />
          <Stack.Screen name="routines/[id]" />
          <Stack.Screen name="pull-request" />
          <Stack.Screen name="chat/[id]/conflict" />
          <Stack.Screen name="new" options={{ presentation: 'card' }} />
          <Stack.Screen name="new-chat" />
          <Stack.Screen name="search" />
          <Stack.Screen name="arrange" />
          <Stack.Screen name="routine-edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="devices" options={{ presentation: 'modal' }} />
          <Stack.Screen name="folders" options={{ presentation: 'modal' }} />
          <Stack.Screen name="first-run" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pair" options={{ presentation: 'modal' }} />
          <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', headerShown: false }} />
          <Stack.Screen name="settings/index" />
          <Stack.Screen name="settings/[section]" />
        </Stack>
      </NavigationThemeProvider>
    </StartupScreen>
  )
}

// A development build keeps the screen on while it runs (Expo's dev tools hold a wake lock); released apps never do.
// Let it go, so testing shows the same sleep and battery behavior people get.
if (__DEV__)
  void import('expo-keep-awake')
    .then(({ deactivateKeepAwake, ExpoKeepAwakeTag }) =>
      setTimeout(() => void deactivateKeepAwake(ExpoKeepAwakeTag).catch(() => {}), 1000),
    )
    .catch(() => {})

export default function RootLayout() {
  return (
    // Native tap and pan gestures (the composer's Send) are recognised from this root down.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardMotion>
          <ThemeProvider>
            <StoreProvider>
              <BackgroundWorkProvider>
                <NeedsYouWaitingProvider>
                  <ComputerUseProvider>
                    <Navigator />
                    <Alerts />
                  </ComputerUseProvider>
                </NeedsYouWaitingProvider>
              </BackgroundWorkProvider>
            </StoreProvider>
          </ThemeProvider>
        </KeyboardMotion>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
