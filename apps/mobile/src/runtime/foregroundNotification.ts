import { pushTarget } from './pushTarget'
import type { NavRoute } from './threadOpening'

export type ForegroundNotificationBehavior = {
  shouldShowBanner: boolean
  shouldShowList: boolean
  shouldPlaySound: boolean
  shouldSetBadge: boolean
}

const SHOW: ForegroundNotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
}

const HIDE: ForegroundNotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
}

const isThreadRoute = (route: NavRoute | undefined): route is NavRoute & { params: { id: string } } =>
  !!route &&
  (route.name === 'chat/[id]' || route.name.startsWith('chat/[id]/')) &&
  typeof (route.params as { id?: unknown } | undefined)?.id === 'string'

/**
 * How a push notification presents while Ramu is open in the foreground.
 * Always shows as a normal system banner, except when the focused screen on top belongs to the same thread
 * (the chat itself or one of its detail/aside screens). Older or incomplete payloads without a target are shown.
 */
export function foregroundNotificationBehavior(input: {
  data: unknown
  knownComputers: readonly string[]
  focusedStack: readonly NavRoute[]
  resolveChat: (computerId: string, taskId: string) => string
}): ForegroundNotificationBehavior {
  const target = pushTarget(input.data, input.knownComputers)
  if (!target || target.kind !== 'thread') return SHOW
  const top = input.focusedStack.at(-1)
  if (!isThreadRoute(top)) return SHOW
  const chatId = input.resolveChat(target.computerId, target.taskId)
  return top.params.id === chatId ? HIDE : SHOW
}
