import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { useNavigationContainerRef, useRouter } from 'expo-router'
import { useStore } from '../runtime/store'
import { pushHref, pushTarget } from '../runtime/pushTarget'
import { foregroundNotificationBehavior } from '../runtime/foregroundNotification'
import { focusedStack, threadOpening } from '../runtime/threadOpening'
import { useAppPresence } from '../runtime/threadViewing'
import { afterDismissals, closeSurfaces } from '../runtime/presentation'
/**
 * Present foreground push notifications unless the person is already looking at that thread (or one of its detail
 * screens), and refresh the originating computer before opening a push deep link. While the app is open its hosts
 * still hear so, leaving desktops without duplicate system notifications.
 */
export function PushRouting() {
  const store = useStore(),
    router = useRouter(),
    navigation = useNavigationContainerRef()
  const runtime = useRef({ store, router, navigation })
  runtime.current = { store, router, navigation }
  const handled = useRef(new Map<string, number>())
  const ready = store.ready
  const knownHosts = store.computers.map((computer) => computer.id).join(',')
  useAppPresence(
    store.invoke,
    store.computers.filter((computer) => computer.status === 'online').map((computer) => computer.id),
  )
  useEffect(() => {
    if (!ready) return
    if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return
    let alive = true,
      remove: (() => void) | undefined
    void import('expo-notifications')
      .then(async (module) => {
        module.setNotificationHandler({
          handleNotification: async (notification) => {
            const { store, navigation } = runtime.current
            return foregroundNotificationBehavior({
              data: notification.request.content.data,
              knownComputers: store.computers.map((c) => c.id),
              focusedStack: focusedStack(navigation.isReady() ? navigation.getRootState() : undefined),
              resolveChat: store.resolveChat,
            })
          },
        })
        const route = async (response: import('expo-notifications').NotificationResponse) => {
          const { store, router, navigation } = runtime.current
          const key = JSON.stringify([response.notification.request.identifier, response.actionIdentifier])
          const now = Date.now()
          const previous = handled.current.get(key)
          if (!alive || (previous !== undefined && now - previous < 2000)) return
          const target = pushTarget(
            response.notification.request.content.data,
            store.computers.map((c) => c.id),
          )
          if (!target) return
          handled.current.set(key, now)
          // Bound session memory without losing deduplication of recent taps.
          if (handled.current.size > 100) handled.current.delete(handled.current.keys().next().value!)
          store.select(target.computerId)
          // A screen opened under a sheet or viewer would look like the tap did nothing, so those close first.
          const leave = (go: () => void) => {
            closeSurfaces()
            afterDismissals(go)
          }
          // A tab is gone to; an artifact opens over whatever is on screen.
          if (target.kind === 'artifact') return leave(() => router.push(pushHref(target)))
          if (target.kind !== 'thread') return leave(() => router.navigate(pushHref(target)))
          // The thread opens now, with what the phone holds, and reads itself; a tap never waits for its host.
          void store.refresh(target.computerId).catch(() => {})
          const id = store.resolveChat(target.computerId, target.taskId)
          // The thread already on screen stays as it is rather than stacking another copy of itself.
          const chat = store.chats.find((entry) => entry.id === id)
          const opening = threadOpening(focusedStack(navigation.isReady() ? navigation.getRootState() : undefined), id)
          // A thread waiting on an approval opens with its sheet up, the command and why first. One the phone has yet to
          // read raises it by itself once it has.
          const approve = chat?.inputSummary?.approvals ? { approve: '1' } : {}
          if (opening === 'back') leave(() => router.back())
          else if (opening === 'open') leave(() => router.push({ pathname: '/chat/[id]', params: { id, ...approve } }))
        }
        const listener = module.addNotificationResponseReceivedListener((response) => void route(response))
        remove = () => listener.remove()
        const last = await module.getLastNotificationResponseAsync()
        if (last) {
          await route(last)
          await module.clearLastNotificationResponseAsync()
        }
        if (!alive) remove()
      })
      .catch(() => {})
    return () => {
      alive = false
      remove?.()
    }
  }, [ready, knownHosts])
  return null
}
