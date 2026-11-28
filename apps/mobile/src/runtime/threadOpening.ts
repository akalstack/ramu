type Route = { name: string; params?: object; state?: NavState }
type NavState = { index?: number; routes: Route[] }

/** The stack the person is looking at: the focused route at each level, down to the innermost navigator. */
export function focusedStack(state: NavState | undefined): Route[] {
  let routes: Route[] = []
  let current = state
  while (current?.routes.length) {
    routes = current.routes
    const focused = current.routes[current.index ?? current.routes.length - 1]
    current = focused?.state
  }
  return routes
}

const isThread = (route: Route | undefined, id: string) =>
  !!route &&
  (route.name === 'chat/[id]' || route.name === 'chat/[id]/index') &&
  (route.params as { id?: unknown } | undefined)?.id === id

/**
 * How a notification or Live Activity opens a thread: nothing when it is already on screen, back to it when it sits just
 * under the screen opening it, otherwise open it. Opening it again would stack a second copy of the same thread.
 */
export function threadOpening(stack: readonly Route[], id: string): 'stay' | 'back' | 'open' {
  if (isThread(stack.at(-1), id)) return 'stay'
  if (isThread(stack.at(-2), id)) return 'back'
  return 'open'
}
