import type { ViewDescriptor } from '@ramu/shared/types'
import { deviceStorage } from '../deviceStorage'
import { PANEL_LAYOUT_PREFIX, readSize } from './panelLayout'

/**
 * How the chat and the workspace panel share the work area, which is what the sidebar leaves of the window. Every
 * number is in CSS pixels, so a small window on a large screen, interface zoom and full screen all follow one rule.
 */

/** The narrowest the chat gets beside a panel. */
export const CHAT_MIN = 420
/** What the chat has use for: its reading column (`--chat-column-width`) and the padding around it. */
const CHAT_MAX = 752
/** The narrowest the panel can be dragged. */
export const PANEL_MIN = 380
/** The narrowest a panel with files or changes stands beside the chat. */
const WIDE_PANEL_MIN = 560
/** What a file or diff keeps beside the file column. */
const DIFF_MIN = 600
/** What the Files tab keeps beside it while no file is open, for the line that says so. */
const NO_FILE_MIN = 340
export const FILE_COLUMN = { min: 220, max: 480, fallback: 280 }
/** What the tab beside the file column keeps. With no room for both, the column opens over the tab. */
export const besideColumn = (view: Pick<ViewDescriptor, 'kind'> | null) =>
  view?.kind === 'explorer' ? NO_FILE_MIN : DIFF_MIN
/** Two readable columns of a diff. */
export const SIDE_BY_SIDE_ROOM = 880
/** The divider between the chat and the panel. */
export const DIVIDER = 1
/** How far past a limit a width must grow before the layout switches back, so resizing around it never flickers. */
const SLACK = 24

/** Files, changes and pull requests are read wide; a terminal, a page or a short list starts narrower. */
export type PanelContent = 'wide' | 'compact'

const WIDE_VIEWS: ReadonlySet<ViewDescriptor['kind']> = new Set<ViewDescriptor['kind']>([
  'explorer',
  'scm',
  'file',
  'diff',
  'review',
  'checkout',
  'git',
  'conflict',
  'pull-request',
])

/** Judged from every open tab, not the one shown, so moving between tabs never moves the divider. */
export const panelContent = (views: readonly Pick<ViewDescriptor, 'kind'>[]): PanelContent =>
  views.some((view) => WIDE_VIEWS.has(view.kind)) ? 'wide' : 'compact'

/** Whether `width` has the room, given whether it `had` it before. The limit itself is never undercut. */
export const hasRoom = (had: boolean | undefined, width: number, limit: number) =>
  width >= (had === false ? limit + SLACK : limit)

/** The work area in which the chat and a panel stand side by side; with less the panel takes all of it. */
export const besideRoom = (content: PanelContent) =>
  CHAT_MIN + DIVIDER + (content === 'wide' ? WIDE_PANEL_MIN : PANEL_MIN)

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The least and most the panel can be when it shares `room` (the work area without the divider) with the chat. */
export function panelLimits(room: number): { min: number; max: number } {
  return { min: PANEL_MIN, max: Math.max(PANEL_MIN, room - CHAT_MIN) }
}

/**
 * The panel's width until the person drags the divider. The chat grows slowly with the room, up to what its reading
 * column has use for, and the panel has the rest.
 */
export function automaticPanelWidth(room: number, content: PanelContent): number {
  const chat = clamp(content === 'wide' ? 240 + room / 6 : room / 2, CHAT_MIN, CHAT_MAX)
  const { min, max } = panelLimits(room)
  return clamp(room - chat, min, max)
}

/** The panel's width in `room`: the share the person dragged it to, else the automatic width. */
export function panelWidth(room: number, content: PanelContent, share: number | null): number {
  if (share === null) return automaticPanelWidth(room, content)
  const { min, max } = panelLimits(room)
  return clamp((share / 100) * room, min, max)
}

export type SizeClass = 'small' | 'medium' | 'large'
const MEDIUM_ROOM = 1000
const LARGE_ROOM = 1900

/** The size a dragged width is kept for, so one set on a large screen leaves the laptop's alone. */
export function sizeClass(room: number, was?: SizeClass): SizeClass {
  if (hasRoom(was && was === 'large', room, LARGE_ROOM)) return 'large'
  return hasRoom(was && was !== 'small', room, MEDIUM_ROOM) ? 'medium' : 'small'
}

const AUTOMATIC = 'auto'
/** What a double-click on the divider saved before the width was automatic. */
const FORMER_DEFAULT = 55
const shareKey = (id: string, size: SizeClass) => `${PANEL_LAYOUT_PREFIX}workspace-v2.${id}.${size}`

/**
 * The share the person dragged the panel to in windows of this size, or null for the automatic width. A share saved
 * before sizes were told apart applies to each size until the person changes it there.
 */
export function readPanelShare(id: string, size: SizeClass, host: string): number | null {
  const saved = deviceStorage.getItem(shareKey(id, size))
  if (saved === AUTOMATIC) return null
  const valid = (share: number) => (share > 0 && share < 100 ? share : null)
  const own = saved === null ? null : valid(Number(saved))
  if (own !== null) return own
  const former = readSize(`workspace-v2.${id}`, FORMER_DEFAULT, host)
  return former === FORMER_DEFAULT ? null : valid(former)
}

/** Keeps a dragged share for windows of this size; null goes back to the automatic width. */
export function writePanelShare(id: string, size: SizeClass, share: number | null) {
  deviceStorage.setItem(shareKey(id, size), share === null ? AUTOMATIC : String(share))
}
