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

type Router = ReturnType<typeof useRouter>

/** Puts another thread in the place of the one on screen, so Back goes where it went before. */
export const showInPlace = (router: Pick<Router, 'setParams'>, id: string): void =>
  // What the thread before was opened with is not this one's.
  router.setParams({
    id,
    started: undefined,
    approve: undefined,
    asks: undefined,
    view: undefined,
    tab: undefined,
    details: undefined,
    threads: undefined,
  })

/** How many screens up the thread `id` is from the one on top; 0 when it is not under it. */
export function screensAbove(
  state: { index: number; routes: readonly { name: string; params?: object }[] } | undefined,
  id: string,
): number {
  if (!state) return 0
  const at = state.routes.findLastIndex(
    (route, index) =>
      index < state.index &&
      route.name === 'chat/[id]/index' &&
      (route.params as { id?: string } | undefined)?.id === id,
  )
  return at < 0 ? 0 : state.index - at
}
