import { threadStanding } from './chat/threadStatus'

// A live view watches one thread's Browser, Computer or test device from wherever the person puts it. It adds no authority.

export type LiveSurface = { kind: 'computer' } | { kind: 'device' } | { kind: 'browser'; tabId: string; host: boolean }
export type LiveSurfaceKind = LiveSurface['kind']
/** Where the view sits: its share of the free space across and down, 0 to 1, so it keeps its place as the window resizes. */
export type LivePosition = { x: number; y: number }

export interface LiveViewPin {
  hostId: string
  taskId: string
  /** A surface the person chose; absent means follow what the agent used last. */
  pinned?: LiveSurface
  /** What the agent used last while the view was open, as far as this device saw. */
  used?: LiveSurfaceKind
  /** Absent until the person moves it: the bottom-right corner. */
  position?: LivePosition
  /** Shown in its own window above other apps instead of inside Ramu's window. */
  window?: boolean
  /** Hidden from screen sharing where the system supports it. */
  hideFromSharing?: boolean
}

/** The space the view may sit in: the window less a margin, and the title bar at the top. */
export type LiveBounds = { width: number; height: number; margin: number; top: number }
type Size = { width: number; height: number }

const span = (bounds: LiveBounds, size: Size) => ({
  x: Math.max(0, bounds.width - size.width - bounds.margin * 2),
  y: Math.max(0, bounds.height - size.height - bounds.top - bounds.margin),
})
const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** A saved position that still reads as one: two shares of the free space, each from 0 to 1. */
export function validPosition(value: unknown): value is LivePosition {
  if (!value || typeof value !== 'object') return false
  const { x, y } = value as Record<string, unknown>
  return [x, y].every((share) => typeof share === 'number' && Number.isFinite(share) && share >= 0 && share <= 1)
}

/** Where the view is drawn, in pixels from the window's top-left, for a saved position (absent: bottom right). */
export function livePlacement(position: LivePosition | undefined, bounds: LiveBounds, size: Size) {
  const free = span(bounds, size)
  const { x, y } = position ?? { x: 1, y: 1 }
  return { left: bounds.margin + clamp(x) * free.x, top: bounds.top + clamp(y) * free.y }
}

/** The position to save for a view dropped at `left`/`top`, kept inside the window. */
export function livePosition(left: number, top: number, bounds: LiveBounds, size: Size): LivePosition {
  const free = span(bounds, size)
  return {
    x: free.x ? clamp((left - bounds.margin) / free.x) : 1,
    y: free.y ? clamp((top - bounds.top) / free.y) : 1,
  }
}

/** Calls that only read state, ask, or end a surface, so the agent is not using it. */
const PASSIVE =
  /^(?:status|list|profiles|request_access|downloads|prepare_download|cancel_download|save_download|diagnostics|dialog_status|close|present|stop|logs)$/

/** The surface a tool call uses, however its provider prefixes the name; null when it uses none. */
export function surfaceOfTool(name: string): LiveSurfaceKind | null {
  const call = /(?:^|__)(browser|computer|test_device)_([a-z_]+)$/.exec(name)
  if (!call || PASSIVE.test(call[2]!)) return null
  return call[1] === 'test_device' ? 'device' : (call[1] as 'browser' | 'computer')
}

/**
 * What the view shows: the pinned surface while it exists, else what the agent used last, else computer use while
 * active, else the test device, else the first tab. A browser shows the tab the agent controls before the others.
 */
export function liveSurface(
  pin: Pick<LiveViewPin, 'pinned' | 'used'>,
  available: {
    computer: boolean
    device?: boolean
    tabs: { id: string; host: boolean; controller?: 'human' | 'agent' | 'none'; agentTab?: true }[]
  },
): LiveSurface | null {
  const pinned = pin.pinned
  if (pinned?.kind === 'computer' && available.computer) return pinned
  if (pinned?.kind === 'device' && available.device) return pinned
  if (pinned?.kind === 'browser' && available.tabs.some((tab) => tab.id === pinned.tabId)) return pinned
  const tab = available.tabs.find((entry) => entry.controller === 'agent' || entry.agentTab) ?? available.tabs[0]
  const browser: LiveSurface | null = tab ? { kind: 'browser', tabId: tab.id, host: tab.host } : null
  if (pin.used === 'browser' && browser) return browser
  if (pin.used === 'device' && available.device) return { kind: 'device' }
  if (available.computer) return { kind: 'computer' }
  if (available.device) return { kind: 'device' }
  return browser
}

/** The view's state line, in words, so a glance says whether the agent needs the person. */
export function liveState(
  task: Parameters<typeof threadStanding>[0] | undefined,
  goal?: Parameters<typeof threadStanding>[1],
): 'needs-you' | 'working' | 'waiting' | 'finished' | 'failed' | 'idle' {
  if (!task) return 'idle'
  if (task.status === 'failed') return 'failed'
  const standing = threadStanding(task, goal)
  if (standing === 'needs-you' || standing === 'working' || standing === 'waiting') return standing
  return task.status === 'ready-for-review' ? 'finished' : 'idle'
}

/**
 * What the live view window may call. It only watches and stops: thread and host state, its screens and
 * tabs, frames, and Stop. Anything else, including control, settings and files, stays with the main window.
 */
const LIVE_METHODS = new Set([
  'computers.list',
  'computers.overview',
  'background.status',
  'agent.list',
  'agent.stop',
  'computer.session',
  'computer.frame',
  'computer.revoke',
  'hostBrowser.status',
  'hostBrowser.list',
  'hostBrowser.frame',
  'browser.activity',
  'browser.list',
  'browser.preview',
  'live.open',
  'live.close',
])

export const liveMethodAllowed = (method: string) => LIVE_METHODS.has(method)
