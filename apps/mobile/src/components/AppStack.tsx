import { type ComponentProps } from 'react'
import { Platform } from 'react-native'
import { Stack } from 'expo-router'
import { useTheme } from '../theme'
import { useSay, useT } from '../i18n'
import { openingTimes } from '../runtime/openingTimes'
import { useLatestStore } from '../runtime/store'
import { openingOver, previousScreenName, screenName, type NavigationNode } from '../runtime/screenNames'

type StackProps = ComponentProps<typeof Stack>
type OverrideRouter = NonNullable<StackProps['UNSTABLE_router']>
type Pushed = { name: string; params?: object }

/** A push of the screen already showing leaves the stack as it is, so Back never leads to a second copy of a place. */
export const oneCopyOnTop: OverrideRouter = (original) => ({
  getStateForAction(state, action, options) {
    const opened = () => original.getStateForAction(state, action, options)
    const pushed = action.type === 'PUSH' ? (action.payload as Pushed | undefined) : undefined
    const current = state.routes[state.index]
    if (!pushed || !current) return opened()
    const over = openingOver(current, pushed)
    if (over === 'stay') return { state, affectedRouteKey: current.key }
    openingTimes.asked(pushed.name)
    const result = opened()
    if (over === 'open' || !result || typeof result !== 'object') return result
    const routes = result.state.routes.filter((route) => route.key !== current.key)
    return {
      state: { ...result.state, routes, index: result.state.index - 1 } as typeof state,
      affectedRouteKey: result.affectedRouteKey,
    }
  },
})

const slideTimes = {
  transitionStart: (event: { data?: { closing?: boolean } }) => {
    if (!event.data?.closing) openingTimes.mark('slide')
  },
  transitionEnd: (event: { data?: { closing?: boolean } }) => {
    if (!event.data?.closing) openingTimes.mark('settled')
  },
} as StackProps['screenListeners']

/**
 * The stack every screen of the app opens on, the tabs' own included: the app's bar colours, the round Back with no
 * words beside it, and a name for each earlier screen in the menu held open on it (src/runtime/screenNames.ts).
 */
export function AppStack({ children }: Pick<StackProps, 'children'>) {
  const { c } = useTheme()
  const say = useSay()
  const t = useT()
  const latest = useLatestStore()
  return (
    <Stack
      UNSTABLE_router={oneCopyOnTop}
      screenListeners={slideTimes}
      screenOptions={({ navigation, route }) => {
        const state = navigation.getState() as NavigationNode
        const words = { say, t, store: latest() }
        return {
          // The tabs draw no bar, so their title shows nowhere; UIKit lists it when the screen over them has none either.
          title: route.name === '(tabs)' ? screenName(state, route.key ?? '', words) : '',
          headerBackButtonDisplayMode: 'minimal',
          // Never beside the button, only in its menu, so the bar on screen stays the same as a title loads.
          headerBackTitle: previousScreenName(state, route.key ?? '', words),
          headerShown: Platform.OS !== 'web',
          headerStyle: { backgroundColor: c.page },
          contentStyle: { backgroundColor: c.stage },
        }
      }}
    >
      {children}
    </Stack>
  )
}
