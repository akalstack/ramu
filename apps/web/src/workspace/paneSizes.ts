import { SIDEBAR_WIDTH_RANGE, type ViewDescriptor } from '@ramu/shared/types'

/**
 * How wide every pane is until the person drags it, and how the panes share a window that is too small for all of
 * them. The order they give way in: the file column takes the tab's place, the sidebar narrows, the sidebar folds, and
 * the panel takes the work area. Every number is in CSS pixels, so a small window on a large screen, interface zoom
 * and full screen all follow one rule.
 */

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * A pane that lists things: a share of the space it stands in, no narrower than its rows read and no wider than they
 * have use for. `widest` is how far the person can drag it.
 */
const LISTS = {
  /** Of the window. */
  sidebar: { min: SIDEBAR_WIDTH_RANGE[0], share: 17, max: 340, widest: SIDEBAR_WIDTH_RANGE[1] },
  /** The files beside a file or diff, of the panel or the pull request. */
  files: { min: 220, share: 24, max: 320, widest: 480 },
  /** The thread summary, of the chat, with the gap that lines it up with the title bar's last button. */
  summary: { min: 290, share: 24, max: 350, widest: 350 },
  /** The sections of Customize, of the page. */
  sections: { min: 200, share: 20, max: 260, widest: 360 },
  /** The sections of Settings, of its window; their names are longer. */
  settings: { min: 240, share: 20, max: 260, widest: 260 },
  /** The list beside an open pull request, issue or routine, of the page. */
  items: { min: 320, share: 40, max: 520, widest: 520 },
  /** The threads or routines of a conversation beside the open one, of its panel. */
  beside: { min: 260, share: 34, max: 360, widest: 360 },
} as const
export type ListPane = keyof typeof LISTS

/** The least and most the person can drag a list to. */
export const listRange = (pane: ListPane) => ({ min: LISTS[pane].min, max: LISTS[pane].widest })

/**
 * The least a conversation beside its project has for the summary's card, which then leaves at least half of it in
 * view. In a narrower one the summary is a popover, so that it does not stay over the messages of every thread opened.
 */
export const SUMMARY_CARD_ROOM = LISTS.summary.min * 2

/** A list's automatic width in `room`. */
export const listWidth = (pane: ListPane, room: number) =>
  Math.round(clamp((room * LISTS[pane].share) / 100, LISTS[pane].min, LISTS[pane].max))

/** The same as a CSS length, for a pane that nothing else has to be worked out from: `%` or `cqw` of its container. */
export const listCss = (pane: ListPane, unit: '%' | 'cqw' = '%') =>
  `clamp(${LISTS[pane].min}px, ${LISTS[pane].share}${unit}, ${LISTS[pane].max}px)`

/** What the reading column keeps clear of the summary's card, and of the pane's near edge (its usual padding). */
const SUMMARY_GAP = 24
const COLUMN_EDGE = 36
/** The reading column's full width (`--chat-column-width`), and the least it narrows to for the summary's card. */
const COLUMN_MAX = 800
const COLUMN_MIN = 560
/** The least a conversation is wide for it to make room for the summary; in a narrower one the card lies over it. */
export const SUMMARY_ROOM = COLUMN_EDGE + COLUMN_MIN + SUMMARY_GAP + LISTS.summary.min

/**
 * What a conversation leaves free at its right for the summary's card (`--chat-room`), its reading column centred in the
 * rest. In a wide one that is just enough to take the column `SUMMARY_GAP` clear of the card, or nothing where it
 * already is; in a narrower one the column starts at the near edge and has what the card leaves. It is CSS, so a pane
 * that changes width lays its messages out once, in their right place. `%` is of the pane.
 */
export const SUMMARY_ROOM_CSS = `max(0px, min(${listCss('summary')} - ${COLUMN_EDGE - SUMMARY_GAP}px, 2 * ${listCss('summary')} + ${COLUMN_MAX + 2 * SUMMARY_GAP}px - 100%))`

/** The narrowest the chat gets beside a panel. */
export const CHAT_MIN = 420
/** What the chat has use for: its reading column (`--chat-column-width`) and the padding around it. */
const CHAT_MAX = 832
/** The narrowest the panel can be dragged. */
export const PANEL_MIN = 380
/** The narrowest a panel with files or changes stands beside the chat. */
const WIDE_PANEL_MIN = 560
/** What a file or diff keeps beside the file column. */
const DIFF_MIN = 600
/** What an open file keeps: its text wraps, so it reads in less than a diff. */
const FILE_MIN = 420
/** What the Files tab keeps beside it while no file is open, for the line that says so. */
const NO_FILE_MIN = 340
/** What an open issue, routine, artifact or question keeps beside its list: its facts and a line of text to read. */
export const BESIDE_ITEMS = 440
/** What an open pull request keeps: its header, checks and diffs are read as wide as a panel of its own. */
export const BESIDE_PULL_REQUEST = WIDE_PANEL_MIN
/** What a section of Customize keeps beside the column of sections. */
export const BESIDE_SECTIONS = 440
/**
 * What a thread keeps beside the list it was opened from: its conversation, and its own panel while that is open, so the
 * list gives way before either does.
 */
export const besideThreadList = (panel: PanelContent | null) => (panel ? besideRoom(panel) : CHAT_MIN)
/** What a page or a chat with no panel keeps beside the sidebar. */
const PAGE_MIN = 560
/** What the tab beside the file column keeps. With no room for both, one of the two takes the panel (`useListPlace`). */
export const besideColumn = (view: Pick<ViewDescriptor, 'kind'> | null) =>
  view?.kind === 'explorer' ? NO_FILE_MIN : view?.kind === 'file' ? FILE_MIN : DIFF_MIN
/** Two readable columns of a diff. */
export const SIDE_BY_SIDE_ROOM = 880
/** The divider between the chat and the panel. */
export const DIVIDER = 1
/** The least a list's search has for its words, and the gap between two of the toolbar's controls. */
const SEARCH_ROOM = 160
const TOOL_GAP = 6
/** The row in which a search and controls that take `controls` stand whole; with less the filters share one button. */
export const toolsRoom = (controls: number) => (controls ? SEARCH_ROOM + 2 * TOOL_GAP + controls : 0)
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

/** The sidebar follows the window in steps this wide, so resizing the window lays the whole app out only now and then. */
const SIDEBAR_STEP = 8

/**
 * The sidebar in a window this wide, with `content` in a panel beside the chat (null while none is there). It narrows
 * until the page, or the chat and the panel, fit beside it; when even its least width leaves them too little it does not fit,
 * and folds. `had` is whether it fitted before.
 */
export function sidebarWidth(
  window: number,
  content: PanelContent | null,
  chosen: number | null,
  had?: boolean,
): { width: number; max: number; fits: boolean } {
  const { min, max: widest } = listRange('sidebar')
  const wanted =
    chosen ?? clamp(Math.round(listWidth('sidebar', window) / SIDEBAR_STEP) * SIDEBAR_STEP, min, LISTS.sidebar.max)
  const left = window - DIVIDER - (content === null ? PAGE_MIN : besideRoom(content))
  // On its own it only narrows: a small window folds it by its own rule.
  if (content !== null && !hasRoom(had, left, min)) return { width: wanted, max: widest, fits: false }
  const max = clamp(Math.floor(left / SIDEBAR_STEP) * SIDEBAR_STEP, min, widest)
  return { width: Math.min(wanted, max), max, fits: true }
}

export type SizeClass = 'small' | 'medium' | 'large'
const MEDIUM_WINDOW = 1200
const LARGE_WINDOW = 2200

/** The window size a dragged pane is kept for, so one set on a large screen leaves the laptop's alone. */
export function sizeClass(window: number, was?: SizeClass): SizeClass {
  if (hasRoom(was && was === 'large', window, LARGE_WINDOW)) return 'large'
  return hasRoom(was && was !== 'small', window, MEDIUM_WINDOW) ? 'medium' : 'small'
}
