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
  /**
   * Saved with every choice made since routines show a banner by default. A value without it is from before, when every
   * computer saved the old default, so its `app` for routines reads as the new one; `app` picked since then stays.
   */
  routinesBanner: true
}

export const DEFAULT_COMPUTER_NOTICES: ComputerNotices = {
  events: {
    approvals: 'banner',
    questions: 'banner',
    finished: 'off',
    failures: 'banner',
    routines: 'banner',
    reviews: 'app',
    artifacts: 'app',
  },
  sound: true,
  bounceDock: false,
  routinesBanner: true,
}

/** The saved choices, each at its default when missing or not understood; null before anything was saved. */
export function computerNoticesFrom(saved: string | null | undefined): ComputerNotices | null {
  if (!saved) return null
  let value: {
    events?: Record<string, unknown>
    sound?: unknown
    bounceDock?: unknown
    routinesBanner?: unknown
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
    event === 'routines' && events?.routines === 'app' && value.routinesBanner !== true ? undefined : events?.[event]
  return {
    events: Object.fromEntries(
      NOTICE_EVENTS.map((event) => [
        event,
        COMPUTER_NOTICE_OPTIONS.find((option) => option.value === chosen(event))?.value ?? defaults.events[event],
      ]),
    ) as ComputerNotices['events'],
    sound: typeof sound === 'boolean' ? sound : defaults.sound,
    bounceDock: typeof bounceDock === 'boolean' ? bounceDock : defaults.bounceDock,
    routinesBanner: true,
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
