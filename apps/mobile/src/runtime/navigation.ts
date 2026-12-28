import type { useRouter } from 'expo-router'

/** Deep links and completed actions may have no previous screen in this navigator. */
export function goBackOrHome(router: Pick<ReturnType<typeof useRouter>, 'canGoBack' | 'back' | 'replace'>): void {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/**
 * How a thread opened by its first message arrives on the chat screen: `rise` while the message is still in New thread's
 * message box (it rises into the thread as any sent message does), `shown` once New thread already drew it in the
 * thread's place while it chose a project.
 */
export type ThreadArrival = 'rise' | 'shown'

/** The chat screen takes over from New thread in place, with no transition, since it draws what was already there. */
export const arrivalAnimation = (arrival: unknown): 'none' | 'default' =>
  arrival === 'rise' || arrival === 'shown' ? 'none' : 'default'
