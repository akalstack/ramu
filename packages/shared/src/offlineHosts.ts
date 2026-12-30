// How a page that lists several hosts says that some are offline: one quiet line however many there are, with each host
// and when it was last read in the list the line opens. The desktop and the phone draw it; the wording is here.

import { hostAway } from '@ramu/shared/chat/waitingSend'

type Translate = (text: string, values?: Record<string, string | number>) => string

/**
 * How long a host that is being connected to has before it counts as offline: a busy host can leave an attempt
 * unanswered for a while, and a host that is slow, or not tried yet, is not a host that is gone.
 */
export const OFFLINE_AFTER_MS = 30_000

/**
 * The time each host has to answer, the same on the desktop and the phone. It begins with the app, a dropped
 * connection, a new network, waking up or a try the person asked for, and not with the retries in between, so a host
 * that is off goes from Connecting to Offline once. `ended` hears of a host whose time ran out.
 */
export function connectGrace(ended: (id: string) => void) {
  const waits = new Map<string, ReturnType<typeof setTimeout>>()
  const end = (id: string) => {
    clearTimeout(waits.get(id))
    waits.delete(id)
  }
  return {
    begin(id: string) {
      end(id)
      waits.set(
        id,
        setTimeout(() => {
          waits.delete(id)
          ended(id)
        }, OFFLINE_AFTER_MS),
      )
    },
    /** The host answered, or said something that waiting does not change. */
    end,
    /** Whether the host still has time: a failed try then leaves it connecting. */
    holds: (id: string) => waits.has(id),
    endAll() {
      for (const id of [...waits.keys()]) end(id)
    },
  }
}

/**
 * Whether a host counts as offline. One still connecting does not, except while it is tried again after it was already
 * offline (`again`): Try again must not make the offline line come and go.
 */
export const hostAwayNow = ({ status, again }: { status: string; again?: boolean }): boolean =>
  hostAway(status) || (status === 'connecting' && !!again)

/** Which of these hosts count as offline. */
export const awayHosts = (hosts: readonly { id: string; status: string; again?: boolean }[]): ReadonlySet<string> =>
  new Set(hosts.filter(hostAwayNow).map(({ id }) => id))

/** What a page still shows of a host it cannot reach: when it was last read, or null when that was not recorded. */
export interface SavedList {
  at: number | null
}

export interface OfflineHost {
  id: string
  name: string
  /** What the page kept of it; null when it has nothing. */
  saved: SavedList | null
}

/** An age as both apps write it in lists, down to the minute. */
function age(at: number, t: Translate, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 60) return t('{count}m', { count: minutes })
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? t('{count}h', { count: hours }) : t('{count}d', { count: Math.floor(hours / 24) })
}

const fresh = (at: number, now: number) => now - at < 60_000

export type OfflineNotice =
  /** The line above the list: `text` may be cut when there is no room, `when` never is. */
  | { kind: 'line'; text: string; when: string | null }
  /** Nothing to list at all: the page's empty state says why instead of a line. */
  | { kind: 'empty'; title: string; detail: string }

/**
 * How a page says that some of the `total` hosts it lists are offline; null when none is. A single host is named, and
 * the line says how old the list is when every offline host's part of it can carry one time. A host with nothing saved
 * is only counted here, and named in the opened list.
 */
export function offlineNotice(
  offline: readonly OfflineHost[],
  total: number,
  t: Translate,
  now = Date.now(),
): OfflineNotice | null {
  if (!offline.length) return null
  const all = offline.length >= total
  const saved = offline.flatMap((host) => (host.saved ? [host.saved] : []))
  if (all && !saved.length)
    return total === 1
      ? {
          kind: 'empty',
          title: t('{0} is offline', { 0: offline[0]!.name }),
          detail: t('Nothing from it is saved on this device. This page fills in once it is back.'),
        }
      : {
          kind: 'empty',
          title: t('All hosts offline'),
          detail: t('Nothing from them is saved on this device. This page fills in once a host is back.'),
        }
  const text =
    offline.length === 1
      ? saved.length
        ? t('{0} is offline', { 0: offline[0]!.name })
        : t('1 host offline')
      : all
        ? t('All hosts offline')
        : t('{0} hosts offline', { 0: offline.length })
  if (!saved.length) return { kind: 'line', text, when: null }
  // Several hosts' lists are of different ages; with none answering, the newest is when the page itself last changed.
  const at = all || offline.length === 1 ? Math.max(...saved.map((list) => list.at ?? 0)) : 0
  return {
    kind: 'line',
    text,
    when: !at
      ? t('showing saved lists')
      : fresh(at, now)
        ? t('updated just now')
        : t('updated {time} ago', { time: age(at, t, now) }),
  }
}

/** What the opened list says of one offline host's part of the page. */
export function savedListText(saved: SavedList | null, t: Translate, now = Date.now()): string {
  if (!saved) return t('Nothing saved from it yet')
  if (!saved.at) return t('Showing its saved list')
  return fresh(saved.at, now) ? t('Updated just now') : t('Updated {time} ago', { time: age(saved.at, t, now) })
}

/** The one explanation of the line, said once in the opened list. */
export const OFFLINE_LISTS_NOTE =
  'What you see of an offline host is what this device last read. It updates by itself once the host is back.'
