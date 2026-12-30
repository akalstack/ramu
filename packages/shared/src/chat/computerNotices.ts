import { NOTICE_EVENTS, NOTICE_SWITCH, type NoticeEvent, type NoticeSwitches } from './noticeRouting'

/** Device-state key for this computer's notification choices, kept by its desktop app and never sent to a host. */
export const COMPUTER_NOTICES_KEY = 'ramu.notifications.computer'

/**
 * How one event shows on this computer: a system notification while the person is in another app (and a toast while they
 * are in Ramu), only the toast, or neither. **Needs you** and the thread's row show it either way.
 */
export type ComputerNotice = 'banner' | 'app' | 'off'
export const COMPUTER_NOTICE_OPTIONS: { value: ComputerNotice; label: string }[] = [
  { value: 'banner', label: 'Banner' },
  { value: 'app', label: 'Only in Ramu' },
  { value: 'off', label: 'Off' },
]

export interface ComputerNotices {
  events: Record<NoticeEvent, ComputerNotice>
  /** Whether system notifications play the system's sound. Ramu plays none of its own. */
  sound: boolean
  /** Bounce the Dock icon with a banner that needs the person (macOS). */
  bounceDock: boolean
}

/**
 * The events that were **Only in Ramu** by default before they showed a banner. Every computer saved that default, so a
 * value without the `bannerDefaults` mark reads their `app` as `banner`; `app` picked since then stays.
 */
const ONCE_IN_APP: readonly NoticeEvent[] = ['routines', 'reviews', 'artifacts']

export const DEFAULT_COMPUTER_NOTICES: ComputerNotices = {
  events: {
    'needs-you': 'banner',
    failures: 'banner',
    finished: 'off',
    routines: 'banner',
    reviews: 'banner',
    artifacts: 'banner',
  },
  sound: true,
  bounceDock: false,
}

const howOf = (value: unknown) => COMPUTER_NOTICE_OPTIONS.find((option) => option.value === value)?.value

/** Needs you is saved as the approvals and questions of earlier apps, both alike; where they differ, the louder counts. */
function needsYou(events: Record<string, unknown> | undefined) {
  const fallback = DEFAULT_COMPUTER_NOTICES.events['needs-you']
  const halves = [howOf(events?.approvals) ?? fallback, howOf(events?.questions) ?? fallback]
  return COMPUTER_NOTICE_OPTIONS.find((option) => halves.includes(option.value))?.value
}

/** The choices as this computer saves them, which an earlier app also reads. */
export function savedComputerNotices({ events, sound, bounceDock }: ComputerNotices): string {
  const { 'needs-you': both, ...others } = events
  return JSON.stringify({
    events: { ...others, approvals: both, questions: both },
    sound,
    bounceDock,
    bannerDefaults: true,
  })
}

/** The saved choices, each at its default when missing or not understood; null before anything was saved. */
export function computerNoticesFrom(saved: string | null | undefined): ComputerNotices | null {
  if (!saved) return null
  let value: {
    events?: Record<string, unknown>
    sound?: unknown
    bounceDock?: unknown
    bannerDefaults?: unknown
  } | null
  try {
    value = JSON.parse(saved)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const { events, sound, bounceDock } = value
  const defaults = DEFAULT_COMPUTER_NOTICES
  const chosen = (event: NoticeEvent) =>
    event === 'needs-you'
      ? needsYou(events)
      : ONCE_IN_APP.includes(event) && events?.[event] === 'app' && value.bannerDefaults !== true
        ? undefined
        : howOf(events?.[event])
  return {
    events: Object.fromEntries(
      NOTICE_EVENTS.map((event) => [event, chosen(event) ?? defaults.events[event]]),
    ) as ComputerNotices['events'],
    sound: typeof sound === 'boolean' ? sound : defaults.sound,
    bounceDock: typeof bounceDock === 'boolean' ? bounceDock : defaults.bounceDock,
  }
}

/**
 * The first choices of a computer that followed its host's switches until now: an event turned off stays off, and
 * finished work the person asked to hear about keeps its banner.
 */
export function computerNoticesFromHost(switches: NoticeSwitches): ComputerNotices {
  const { events } = DEFAULT_COMPUTER_NOTICES
  return {
    ...DEFAULT_COMPUTER_NOTICES,
    events: Object.fromEntries(
      NOTICE_EVENTS.map((event) => [
        event,
        !switches[NOTICE_SWITCH[event]] ? 'off' : event === 'finished' ? 'banner' : events[event],
      ]),
    ) as ComputerNotices['events'],
  }
}
