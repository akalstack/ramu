import type { PushEvents } from '@ramu/shared/api'
import type { HostPushChannel } from '@ramu/shared/pushChannels'
import { ownHostId } from '../hosts'

/** A host's push events, as `ramu.on`, a host's runtime and `onHostEvent` all offer them. */
type Listen = <E extends HostPushChannel>(channel: E, listener: (payload: PushEvents[E]) => void) => () => void

/**
 * Runs `reload` when one of `channels` says what was read changed, and when the host is back after a gap whose events
 * were lost: no later event says what changed meanwhile. Reading the first time stays the caller's.
 */
export function onHostChanges(on: Listen, channels: readonly HostPushChannel[], reload: () => void): () => void {
  const offs = [
    ...channels.map((channel) => on(channel, () => reload())),
    on('background:connection', ({ connected, resumed }) => {
      if (connected && !resumed) reload()
    }),
  ]
  return () => offs.forEach((off) => off())
}

/** Runs `reload` when routines or their runs may have changed; a turn's recorded changes touch neither. */
export function onRoutineChanges(on: Listen, reload: () => void): () => void {
  const offs = [
    on('background:changed', (change) => {
      if (change?.scope !== 'reviews') reload()
    }),
    onHostChanges(on, [], reload),
  ]
  return () => offs.forEach((off) => off())
}

/** One host's events, for a page that reads a host other than the one it is shown in. */
export const eventsOf =
  (host: string): Listen =>
  (channel, listener) =>
    window.ramu.on(channel, (payload, from) => {
      if ((from ?? ownHostId()) === host) listener(payload)
    })
