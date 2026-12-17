// Where a tap on a push notification goes. No React Native in here, so it is unit tested.

export type PushRoute =
  | { kind: 'thread'; computerId: string; taskId: string }
  | { kind: 'routines'; computerId: string }
  | { kind: 'artifact'; computerId: string; artifactId: string }
  | { kind: 'needs-you'; computerId: string }
  | { kind: 'pull-requests'; computerId: string }
  | { kind: 'usage'; computerId: string }
  | { kind: 'devices'; computerId: string }
  | { kind: 'work'; computerId: string }

/** The lists a push that is not about one thread can open; each one lists what the push is about. */
const LISTS = ['needs-you', 'pull-requests', 'usage', 'devices', 'work'] as const

/**
 * The screen a notification opens, from the data the host sent. A push about one thread carries its `taskId`; one that is
 * not about a thread (a routine run that could not start, an artifact's own notice, several notices merged, a pull
 * request alert) carries a `target` instead. Anything from a host this phone is not paired with, or that is not
 * understood, opens nothing.
 */
export function pushTarget(data: unknown, knownComputers: readonly string[]): PushRoute | null {
  if (!data || typeof data !== 'object') return null
  const { computerId, taskId, target, artifactId } = data as Record<string, unknown>
  if (typeof computerId !== 'string' || !knownComputers.includes(computerId)) return null
  if (target === 'routines') return { kind: 'routines', computerId }
  if (typeof target === 'string' && (LISTS as readonly string[]).includes(target))
    return { kind: target as (typeof LISTS)[number], computerId }
  if (target === 'artifact' && typeof artifactId === 'string' && /^[\w-]{1,80}$/.test(artifactId))
    return { kind: 'artifact', computerId, artifactId }
  if (typeof taskId === 'string') return { kind: 'thread', computerId, taskId }
  return null
}

/**
 * The place a push that is not about one thread opens: a routine's run in More → Routines, merged notices and pull
 * request alert in Pull requests, merged notices in Needs you or Work, an artifact's own notice on its screen.
 */
export function pushHref(route: Exclude<PushRoute, { kind: 'thread' }>) {
  switch (route.kind) {
    case 'routines':
      return { pathname: '/more/routines' as const, params: {} }
    case 'needs-you':
      // Whatever the chip was left on, a push is about what waits on the person.
      return { pathname: '/needs-you' as const, params: { tab: 'brief' } }
    case 'pull-requests':
      return { pathname: '/pulls' as const, params: {} }
    case 'usage':
      return { pathname: '/usage' as const, params: {} }
    case 'devices':
      return { pathname: '/devices' as const, params: {} }
    case 'work':
      return { pathname: '/work' as const, params: {} }
    case 'artifact':
      return {
        pathname: '/artifact/[computer]/[id]' as const,
        params: { computer: route.computerId, id: route.artifactId },
      }
  }
}

/**
 * Delivered pushes whose notice has since been read or cleared, on this phone or the desktop, so they can leave the
 * notification list. A push stands for the host notice `agent:<session>`; only a notice the host has listed before and
 * no longer does counts as read, so a push that arrives ahead of its notice is kept.
 *
 * That says nothing of what happened while this phone was closed, or of a question the thread can go on working
 * without, which has no notice. For those the host says until when what a push was about was dealt with (`settled`,
 * by its own clock); a push sent later is still open. Until a host has said, nothing is guessed.
 * Several notices sent as one push (`keys`) leave once every one of them is dealt with.
 */
export function readPushes(
  presented: readonly { id: string; data: unknown }[],
  listed: ReadonlyMap<string, ReadonlySet<string>>,
  current: Readonly<Record<string, readonly { id: string }[] | undefined>>,
  settled: Readonly<Record<string, Readonly<Record<string, number>> | undefined>> = {},
): string[] {
  return presented
    .filter(({ data }) => {
      if (!data || typeof data !== 'object') return false
      const { computerId, sessionId, key, keys, sentAt } = data as Record<string, unknown>
      if (typeof computerId !== 'string') return false
      const over = (one: unknown) => typeof one === 'string' && (settled[computerId]?.[one] ?? -1) >= (sentAt as number)
      if (Array.isArray(keys) && typeof sentAt === 'number') return keys.length > 0 && keys.every(over)
      // A notice about no thread is over only by the host's word.
      if (typeof sessionId !== 'string') return typeof key === 'string' && typeof sentAt === 'number' && over(key)
      if (typeof key === 'string' && typeof sentAt === 'number') {
        if (over(key)) return true
        // The thread's notice says nothing about a question of its own.
        if (key !== `agent:${sessionId}`) return false
      }
      const notice = `agent:${sessionId}`
      const now = current[computerId]
      return !!now && !!listed.get(computerId)?.has(notice) && !now.some((entry) => entry.id === notice)
    })
    .map(({ id }) => id)
}
