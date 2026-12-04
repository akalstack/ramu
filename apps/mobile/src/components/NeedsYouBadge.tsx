import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { readPushes } from '../runtime/pushTarget'

/**
 * Puts what needs you on the app icon, as on Needs you tab, and takes pushes out of the notification list once their
 * notice is read here or on the desktop. Not available in Expo Go or on the web, and harmless without permission.
 */
export function NeedsYouBadge() {
  const { needsYou } = useBackgroundWork()
  const store = useStore()
  const notices = store.notices
  const invoke = useRef(store.invoke)
  invoke.current = store.invoke
  const count = needsYou.needsYou
  const listed = useRef(new Map<string, Set<string>>())
  useEffect(() => {
    if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return
    void import('expo-notifications').then((notifications) => notifications.setBadgeCountAsync(count)).catch(() => {})
  }, [count])
  useEffect(() => {
    if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return
    const before = new Map([...listed.current].map(([id, seen]) => [id, new Set(seen)]))
    /** Asks each connected host a delivered push came from; one that is away or older is asked again later. */
    const settledOn = async (pushes: { data: Record<string, unknown> | null }[]) => {
      const hosts = new Set(
        pushes.flatMap(({ data }) =>
          (typeof data?.key === 'string' || Array.isArray(data?.keys)) &&
          typeof data.computerId === 'string' &&
          notices[data.computerId]
            ? [data.computerId]
            : [],
        ),
      )
      const answers = await Promise.all(
        [...hosts].map((host) =>
          invoke.current(host, 'notifications.settled').then(
            (settled) => [host, settled] as const,
            () => [host, undefined] as const,
          ),
        ),
      )
      return Object.fromEntries(answers)
    }
    void import('expo-notifications')
      .then(async (notifications) => {
        const presented = await notifications.getPresentedNotificationsAsync()
        const pushes = presented.map((entry) => ({
          id: entry.request.identifier,
          data: entry.request.content.data as Record<string, unknown> | null,
        }))
        // As this effect began: what is listed while the hosts answer is for the next look.
        const read = readPushes(pushes, before, notices, await settledOn(pushes))
        await Promise.all(read.map((id) => notifications.dismissNotificationAsync(id)))
      })
      .catch(() => {})
    for (const [computerId, list] of Object.entries(notices)) {
      const seen = listed.current.get(computerId) ?? new Set<string>()
      for (const notice of list) seen.add(notice.id)
      // Bounded: the oldest notices are long read.
      while (seen.size > 500) seen.delete(seen.values().next().value!)
      listed.current.set(computerId, seen)
    }
  }, [notices])
  return null
}
