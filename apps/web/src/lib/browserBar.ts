import type { BrowserDownloadInfo } from '@ramu/shared/browserBridge'

/** A button of a browser's toolbar that has a place in its ⋯ menu when the bar is too narrow for all of them. */
export type BarTool = 'keys' | 'upload' | 'external' | 'pick' | 'downloads' | 'newTab' | 'close' | 'forward' | 'reload'

/** In the order they leave the bar. The last three go only to keep the address readable, never to make it wider. */
const LEAVING: readonly BarTool[] = [
  'keys',
  'upload',
  'external',
  'pick',
  'downloads',
  'newTab',
  'close',
  'forward',
  'reload',
]
const LAST: ReadonlySet<BarTool> = new Set(['close', 'forward', 'reload'])
/** The tools that stand before the address, after Back. */
export const NAVIGATES: ReadonlySet<BarTool> = new Set(['forward', 'reload'])

/** What the parts of the bar take, in CSS pixels: a button with its gap, and the bar's own padding. */
const BUTTON = 32
const PADDING = 16
/** Inside the field: the host's mark, and its name beside it. */
const HOST_MARK = 26
const HOST_NAME = 150
/** Inside the field: the dot and the button, whose longest words are the Indonesian ones. */
const CONTROL = { status: 416, short: 292, dot: 196, brief: 100 } as const
/** What the address itself keeps, beside the host's mark and who has the page. */
export const ADDRESS_MIN = 200

export type ControlWords = keyof typeof CONTROL
export interface Bar {
  tools: readonly BarTool[]
  /** A page of another host, whose mark is in the field. */
  host: boolean
  /** A tool that stays out of the menu for now, such as the downloads while one runs. */
  kept?: BarTool
}
export interface BarLayout {
  /** The host's name beside its mark. */
  hostName: boolean
  /** How much of who has the page is said: all of it, one word, the dot alone, or the dot with a shorter button. */
  control: ControlWords
  /** The tools in the ⋯ menu. */
  menu: ReadonlySet<BarTool>
}

/** From roomiest to tightest, for the tools this bar has. */
function layouts({ tools, host, kept }: Bar): BarLayout[] {
  const leaving = LEAVING.filter((tool) => tools.includes(tool) && tool !== kept)
  const words = (['status', 'short', 'dot', 'brief'] as const).map((control) => ({
    hostName: host && control === 'status',
    control,
    menu: new Set<BarTool>(),
  }))
  return [
    ...words.slice(0, 1),
    // The name gives way before anything that says who has the page.
    ...(host ? [{ ...words[0]!, hostName: false }] : []),
    ...words.slice(1),
    ...leaving.map((_, at) => ({ ...words[3]!, menu: new Set(leaving.slice(0, at + 1)) })),
  ]
}

/** How wide the address field is in a layout, and what is left in it for the address itself while someone has the page. */
export function addressRoom(width: number, { tools, host }: Bar, layout: BarLayout) {
  // Back always stays, and the menu's own button takes a place once something is in it.
  const buttons = 1 + tools.length - layout.menu.size + (layout.menu.size ? 1 : 0)
  const field = width - PADDING - buttons * BUTTON
  const mark = host ? HOST_MARK + (layout.hostName ? HOST_NAME : 0) : 0
  return { field, address: field - mark - CONTROL[layout.control] }
}

/**
 * The roomiest layout that leaves the address half of the bar and `ADDRESS_MIN` to read it in. It goes by the bar's
 * width and the tools it has, never by who has the page, so nothing moves when that changes.
 */
export function barLayout(width: number, bar: Bar): BarLayout {
  const all = layouts(bar)
  // Not measured yet, or hidden.
  if (!width) return all[0]!
  const fits = (layout: BarLayout) => {
    const { field, address } = addressRoom(width, bar, layout)
    const last = [...layout.menu].at(-1)
    return address >= ADDRESS_MIN && (field >= width / 2 || (!!last && LAST.has(last)))
  }
  return all.find(fits) ?? all.at(-1)!
}

/** An address at rest: the site's name first, since a narrow field would show little more than `https://`. */
export function restingAddress(address: string): string {
  if (!/^https?:\/\/[^/]/i.test(address)) return address
  const bare = address.replace(/^https?:\/\/(www\.)?/i, '')
  return bare.replace(/^([^/?#]+)\/$/, '$1')
}

/** Whether a download is worth its button in a narrow bar: it runs, or waits to be saved. */
export const downloadWaits = (entries: readonly BrowserDownloadInfo[]) =>
  entries.some(({ state }) => state === 'progressing' || state === 'completed')
