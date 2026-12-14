import { BROWSER_ZOOM_LEVELS } from '@ramu/shared/browserBridge'
import { browserViewerProblem, type BrowserViewerProblem } from '@ramu/shared/browserViewerProblem'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'

/**
 * What the phone can say about a tab's website identity. Profile names are administered on the owning host, so the phone
 * names the kind, and whether the sign-in is shared with other tabs of the same profile.
 */
export function profileLabel(profileId: string): string {
  if (profileId === 'temporary') return 'Temporary profile · not shared'
  if (profileId === 'default') return 'Default profile · shared with other tabs'
  return 'Named profile · shared with other tabs'
}

export type ControlState =
  'offline' | 'backgrounded' | 'disconnected' | 'agent' | 'elsewhere' | 'viewing' | 'yours' | 'settling'

/** One plain state for the controls, so they never imply control the phone does not hold. */
export function controlState(
  tab: Pick<BrowserTabInfo, 'controller' | 'paused' | 'generation' | 'controlledHere'> & { inputReady?: boolean },
  context: { online: boolean; active: boolean; ownedGeneration: number | null },
): ControlState {
  if (!context.online) return 'offline'
  if (!context.active) return 'backgrounded'
  if (tab.paused) return 'disconnected'
  if (tab.controller === 'agent') return 'agent'
  if (tab.controller !== 'human') return 'viewing'
  // A person's other device took the tab (or this phone never held it): taking it back is one tap.
  if (!(tab.controlledHere ?? tab.generation === context.ownedGeneration)) return 'elsewhere'
  return tab.inputReady ? 'yours' : 'settling'
}

export const CONTROL_TEXT: Record<ControlState, string> = {
  offline: 'Offline · showing the last frame',
  backgrounded: 'Paused while Ramu is in the background',
  disconnected: 'Control disconnected. Use the page to continue.',
  agent: 'The agent is using this page',
  elsewhere: 'Another of your devices has control',
  viewing: 'Free to use',
  yours: 'You are in control',
  settling: 'Waiting for the current browser action to finish',
}

const BLOCKED_TEXT: Partial<Record<ControlState, string>> = {
  agent: 'The agent is using this page. Take over to use it yourself.',
  elsewhere: 'Another of your devices is using this page. Take over to use it here.',
}

/** What a tap on a page the person can't use right now says; other states take the tap or already explain why not. */
export function blockedText(state: ControlState, released?: boolean): string | undefined {
  if (state === 'viewing' && released) return 'You handed this page back. Take over to use it yourself.'
  return BLOCKED_TEXT[state]
}

/** Turns the host's refusal into the next step for the person. */
export function viewerMessage(error: string): string {
  if (/not granted|ask the owning host to grant/i.test(error))
    return 'This phone has not been allowed to view this thread’s browser. Ask the owner of that computer to allow it in Settings → Browser.'
  if (/pair this device/i.test(error)) return 'Pair this phone with the computer again to view its browser.'
  if (/wait before requesting/i.test(error)) return 'Refreshing…'
  if (/too large to stream/i.test(error))
    return 'This page is too large to show on the phone. Make the page smaller on the computer.'
  return error
}

/**
 * The viewer's message for a failure and its one next step: the phone's own wording for refusals it explains itself,
 * else the shared browser wording.
 */
export function viewerProblem(error: string): BrowserViewerProblem {
  const phone = viewerMessage(error)
  return phone !== error ? { text: phone, next: null } : browserViewerProblem(error)
}

/** Where a touch on the shown frame lands in the page, as fractions of the captured viewport. */
export function framePoint(x: number, y: number, width: number, aspect: number): { x: number; y: number } {
  const height = width / (aspect > 0 ? aspect : 4 / 3)
  const clamp = (value: number) => Math.max(0, Math.min(1, value))
  return { x: clamp(x / Math.max(1, width)), y: clamp(y / Math.max(1, height)) }
}

export type FrameGesture =
  | { kind: 'click'; x: number; y: number; button: 'left' | 'right'; clickCount: 1 | 2 }
  | { kind: 'scroll'; x: number; y: number; at?: { x: number; y: number } }

/**
 * One finger on the frame: a short touch clicks (twice in a row double-clicks), a held touch right-clicks, and a drag
 * scrolls the page the way the finger moves. `pageWidth` is the captured viewport width, so a drag scrolls by what it
 * covers on screen.
 */
export function frameGesture(
  touch: { x: number; y: number; dx: number; dy: number; ms: number; afterTapMs: number | null },
  frame: { width: number; aspect: number; pageWidth: number },
): FrameGesture {
  if (Math.hypot(touch.dx, touch.dy) > 8) {
    return frameScroll(touch.dx, touch.dy, frame, { x: touch.x, y: touch.y })
  }
  const point = framePoint(touch.x, touch.y, frame.width, frame.aspect)
  if (touch.ms >= 500) return { kind: 'click', ...point, button: 'right', clickCount: 1 }
  return {
    kind: 'click',
    ...point,
    button: 'left',
    clickCount: touch.afterTapMs !== null && touch.afterTapMs < 350 ? 2 : 1,
  }
}

/** A drag sends each new displacement while the finger moves, rather than waiting for release. */
export function frameScroll(
  dx: number,
  dy: number,
  frame: { width: number; pageWidth: number; aspect?: number },
  at?: { x: number; y: number },
): Extract<FrameGesture, { kind: 'scroll' }> {
  const scale = frame.pageWidth > 0 ? frame.pageWidth / Math.max(1, frame.width) : 1
  const limit = (value: number) => Math.max(-2000, Math.min(2000, Math.round(value)))
  return {
    kind: 'scroll',
    x: limit(-dx * scale),
    y: limit(-dy * scale),
    ...(at ? { at: framePoint(at.x, at.y, frame.width, frame.aspect ?? 0) } : {}),
  }
}

/**
 * What the header shows for a tab: its title, else its host, else the plain address. Only the fixed fallbacks pass
 * through `translate`; a website's own title is never treated as app copy.
 */
export function tabTitle(
  tab: Pick<BrowserTabInfo, 'title' | 'url'> | undefined,
  translate: (text: string) => string = (text) => text,
): string {
  if (!tab) return translate('Browser')
  if (tab.title?.trim()) return tab.title.trim()
  try {
    return new URL(tab.url).host || tab.url || translate('New tab')
  } catch {
    return tab.url || translate('New tab')
  }
}

/** The strip's single action for each control state, so the person always sees the next step. */
export function controlAction(state: ControlState): 'take' | 'release' | null {
  if (state === 'yours' || state === 'settling') return 'release'
  if (state === 'offline' || state === 'backgrounded') return null
  return 'take'
}

export type BrowserMenuKey =
  | 'forward'
  | 'keys'
  | 'paste'
  | 'hardReload'
  | 'display'
  | 'newTab'
  | 'searchEngine'
  | 'openOnPhone'
  | 'upload'
  | 'downloads'
  | 'closeTab'

/**
 * Overflow actions offered for the current tab. Only working actions appear: file transfers need the host-managed
 * browser, keys, pasting, reloading, display changes or uploading need the phone to hold control, and opening on the phone
 * needs a web page the phone can address.
 */
export function browserMenu(context: {
  hasTab: boolean
  own: boolean
  hostManaged: boolean
  phonePage: boolean
}): BrowserMenuKey[] {
  const keys: BrowserMenuKey[] = []
  // Forward is rarely needed on a phone, so it waits here while Back stays in the toolbar. Keys and Paste sit in the
  // typing dock under a page the phone controls, and in this menu only when there is no page to dock under.
  if (context.own)
    keys.push(...(context.hasTab ? (['forward'] as const) : (['paste'] as const)), 'hardReload', 'display')
  keys.push('newTab', 'searchEngine')
  if (!context.hasTab) return keys
  if (context.phonePage) keys.push('openOnPhone')
  if (context.hostManaged && context.own) keys.push('upload')
  if (context.hostManaged) keys.push('downloads')
  keys.push('closeTab')
  return keys
}

/**
 * The layout size to ask the host for: the visible page area in points. Small height jitter never refits; the phone
 * keyboard opening or closing does, so the page shrinks above the keyboard as a phone browser's does.
 */
export function fitSize(
  area: { width: number; height: number },
  previous: { width: number; height: number } | null,
): { width: number; height: number } | null {
  const width = Math.round(Math.min(1920, area.width))
  const height = Math.round(Math.min(1920, area.height))
  // A small phone with its keyboard up leaves about 200 points of page; still refit for it.
  if (width < 240 || height < 160) return null
  if (previous && Math.abs(previous.width - width) < 8 && Math.abs(previous.height - height) < 40) return null
  return { width, height }
}

/** The next page zoom step up or down, as a desktop browser's zoom buttons move; an odd value snaps onto the ladder. */
export function zoomStep(current: number, direction: 1 | -1): number {
  const levels: readonly number[] = BROWSER_ZOOM_LEVELS
  if (direction > 0) return levels.find((level) => level > current + 0.001) ?? levels.at(-1)!
  return [...levels].reverse().find((level) => level < current - 0.001) ?? levels[0]!
}

/**
 * States the toolbar's control toggle says enough about. The others get a short line under the toolbar, since they
 * explain why the page does not take taps.
 */
export const quietControlState = (state: ControlState) => state === 'yours' || state === 'viewing'

/** What the address field shows while not being edited: the site's domain, as a phone browser shows it. */
export function addressLabel(url: string | undefined): string {
  if (!url || url === 'about:blank') return ''
  try {
    const address = new URL(url)
    if (address.protocol !== 'http:' && address.protocol !== 'https:') return url
    return address.hostname.replace(/^www\./, '') + (address.port ? `:${address.port}` : '')
  } catch {
    return url
  }
}

/**
 * Where the page picture sits in the area under the toolbar. A page the host lays out for this phone (`fill`) keeps the
 * full width and starts at the top: when the keyboard rises, its bottom waits under the keyboard until the host lays it
 * out again for the smaller area. A page at a fixed size (the desktop's own browser, Desktop layout) is scaled whole into
 * the area and centred, so no strip of page sits above an empty screen.
 */
export function frameLayout(
  area: { width: number; height: number },
  frame: { width: number; height: number },
  fill: boolean,
): { width: number; height: number; top: number } | null {
  if (area.width <= 0 || area.height <= 0 || frame.width <= 0 || frame.height <= 0) return null
  const aspect = frame.width / frame.height
  if (fill) return { width: area.width, height: area.width / aspect, top: 0 }
  const width = Math.min(area.width, area.height * aspect)
  const height = width / aspect
  return { width, height, top: Math.max(0, Math.round((area.height - height) / 2)) }
}

type Point = { x: number; y: number }
type Size = { width: number; height: number }
type PageBox = Size & { top: number }
export type PageRect = Size & { left: number; top: number }
/** The page as the person zoomed or moved it on this phone; null shows it where the viewer puts it. */
export type PageView = { zoom: number; left: number; top: number }

/** A desktop-width page needs about this much before its buttons are a finger wide. */
const MAX_PAGE_ZOOM = 5
/** Below this a field is already readable where it is, so typing into it does not zoom. */
const READABLE_ZOOM = 1.5
/** How far inside the viewer a field being typed into is kept. */
const REVEAL_MARGIN = 48

/**
 * Where the page picture is drawn. `base` is its unzoomed place; a view zooms from there and may move it only while it
 * covers the viewer, or within the viewer while it is smaller than that.
 */
export function pageRect(area: Size, base: PageBox, view: PageView | null): PageRect {
  if (!view) return { left: (area.width - base.width) / 2, top: base.top, width: base.width, height: base.height }
  const width = base.width * view.zoom
  const height = base.height * view.zoom
  const within = (value: number, room: number) => Math.max(Math.min(0, room), Math.min(Math.max(0, room), value))
  return { left: within(view.left, area.width - width), top: within(view.top, area.height - height), width, height }
}

/** Where a touch in the viewer lands on the page, as fractions of it, or null for one on the bars around it. */
export function pagePoint(touch: Point, rect: PageRect): Point | null {
  if (!(rect.width > 0 && rect.height > 0)) return null
  const x = (touch.x - rect.left) / rect.width
  const y = (touch.y - rect.top) / rect.height
  return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x, y }
}

/**
 * Two fingers: the page point that was between them stays between them, at a size that follows how far apart they are.
 * Back at actual size the view is given up.
 */
export function pinchView(base: PageBox, start: PageRect, from: Point, to: Point, spread: number): PageView | null {
  const zoom = Math.min(MAX_PAGE_ZOOM, (start.width * spread) / base.width)
  if (!(zoom > 1.01)) return null
  const scale = (base.width * zoom) / start.width
  return { zoom, left: to.x - (from.x - start.left) * scale, top: to.y - (from.y - start.top) * scale }
}

/** One finger on a zoomed page moves it; what it cannot move is left over to scroll the website. */
export function panView(area: Size, base: PageBox, rect: PageRect, dx: number, dy: number) {
  const zoom = rect.width / base.width
  const next = pageRect(area, base, { zoom, left: rect.left + dx, top: rect.top + dy })
  return {
    view: { zoom, left: next.left, top: next.top },
    rest: { x: dx - (next.left - rect.left), y: dy - (next.top - rect.top) },
  }
}

/** Keeps a page point, such as the field being typed into, in sight after the keyboard takes part of the viewer. */
export function revealView(area: Size, base: PageBox, view: PageView | null, point: Point): PageView | null {
  const rect = pageRect(area, base, view)
  const shift = (at: number, size: number) => {
    const margin = Math.min(REVEAL_MARGIN, size / 2)
    return at < margin ? margin - at : at > size - margin ? size - margin - at : 0
  }
  const dx = shift(rect.left + point.x * rect.width, area.width)
  const dy = shift(rect.top + point.y * rect.height, area.height)
  const zoom = view?.zoom ?? 1
  const next = pageRect(area, base, { zoom, left: rect.left + dx, top: rect.top + dy })
  if (next.left === rect.left && next.top === rect.top) return view
  return { zoom, left: next.left, top: next.top }
}

/**
 * The zoom that makes a field tapped on a page shown much smaller than it is readable to type into, centred on it; null
 * leaves the page as it is.
 */
export function readableView(area: Size, base: PageBox, pageWidth: number, point: Point): PageView | null {
  const zoom = Math.min(MAX_PAGE_ZOOM, pageWidth / base.width)
  if (!(zoom >= READABLE_ZOOM)) return null
  const next = pageRect(area, base, {
    zoom,
    left: area.width / 2 - point.x * base.width * zoom,
    top: area.height / 2 - point.y * base.height * zoom,
  })
  return { zoom, left: next.left, top: next.top }
}
