import { HOST_PUSH_CHANNELS, STREAMING_KINDS } from '@ramu/shared/pushChannels'

/**
 * Channels the phone takes from a host only while a screen needs them, because they are frequent (file and Git changes, terminal
 * output, a turn's context size) and only one screen reads each. Everything else the phone uses is always subscribed.
 */
export const ON_DEMAND_CHANNELS: readonly string[] = [
  'fs:changed',
  'git:state',
  'aside:changed',
  'context:changed',
  'term:data',
  'term:behind',
  'agent:pointer',
]
/** Channels no phone screen reads: a host that streams them wastes the link. */
const UNUSED_CHANNELS: readonly string[] = [
  // The phone's own connection state, never sent by a host.
  'background:connection',
]
export const BASE_CHANNELS: string[] = HOST_PUSH_CHANNELS.filter(
  (channel) => !ON_DEMAND_CHANNELS.includes(channel) && !UNUSED_CHANNELS.includes(channel),
)

/**
 * What a thread not on screen leaves out: its streaming kinds, and its sub-agents' progress (`agent`), which only its
 * transcript shows and which a busy helper sends many times a minute. Opening the thread reads what it missed.
 */
export const BRIEF_SKIP: readonly string[] = [...STREAMING_KINDS, 'agent']

/**
 * Whether what a screen read from a host may be out of date: one of its channels says so, or the host was just reached
 * again. A new connection replays nothing, so whatever changed while the phone was away has no other event coming.
 */
export const saysChanged = (channel: string, ...channels: readonly string[]): boolean =>
  channel === 'background:connection' || channels.includes(channel)

/** A screen's need for some on-demand channels, optionally only for the resources (threads, terminals) it shows. */
export interface Interest {
  channels: readonly string[]
  keys?: Record<string, readonly string[]>
}

/** What the phone asks a host to send: the base channels plus whatever the screens now open have asked for. */
export function hostSubscription(interests: Iterable<Interest>): {
  channels: string[]
  keys?: Record<string, string[]>
  skip?: Record<string, string[]>
} {
  const channels = new Set(BASE_CHANNELS)
  // A channel one screen wants in full is delivered in full; otherwise only the union of the ids asked for.
  const keys = new Map<string, Set<string> | null>()
  for (const interest of interests)
    for (const channel of interest.channels) {
      channels.add(channel)
      const ids = interest.keys?.[channel]
      if (!ids) keys.set(channel, null)
      else if (keys.get(channel) !== null) keys.set(channel, new Set([...(keys.get(channel) ?? []), ...ids]))
    }
  const narrowed = Object.fromEntries([...keys].filter(([, ids]) => ids).map(([channel, ids]) => [channel, [...ids!]]))
  // Threads are followed in brief unless a screen wants every thread's transcript in full.
  const brief = keys.get('agent:event') !== null
  return {
    channels: [...channels],
    ...(Object.keys(narrowed).length ? { keys: narrowed } : {}),
    ...(brief ? { skip: { 'agent:event': [...BRIEF_SKIP] } } : {}),
  }
}
