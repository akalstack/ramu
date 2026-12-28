/** One line of what is on a screen: a website, an app window or a test device, in reading order. */
export interface OutlineNode {
  /** How deep it stands: its parent is the nearest line above with a smaller depth. */
  depth: number
  /** What it is, such as `button` or `table`; `text` is plain words. */
  role: string
  name?: string
  /** What an action takes to reach it. Absent for plain words. */
  ref?: number
  /** Such as `checked`, `disabled` or `expanded`. */
  states?: string[]
  /** What a field or a slider holds. Websites leave it out: it is what a person filled in. */
  value?: string
  /** A link's address, or the site a frame shows. */
  url?: string
  /** What else it can do besides being pressed, in the app's own words, such as `Expand`. */
  actions?: string[]
  /** What a select offers. Which one is chosen is a form value, so it is not here. */
  options?: string[]
  /** It holds many alike, so only the first are shown until it is read by itself. */
  long?: true
  /** The middle of it in the picture's pixels, where known. Never shown. */
  at?: { x: number; y: number }
  /** What it is apart from its state, to find it again in a later read. Never shown. */
  key?: string
}

/** The number a ref stands for, also in a test device's own way to write it, such as `@e12`. */
export const refNumber = (ref: string): number => Number(/^@?e?(\d+)/.exec(ref)?.[1] ?? Number.NaN)

export interface OutlineView {
  outline: string
  /** What is not shown, each with how to read it. */
  omitted?: string[]
}

export interface OutlineRequest {
  /** Only this part: the ref of a landmark, heading, dialog, list, table or frame. */
  section?: number
  /** Continue at this line, as `omitted` said. */
  from?: number
  /** Only lines with these words, each under the parts it stands in. */
  find?: string
  budget?: number
  /** Shorten nothing that fits: in an app the newest entry is often the last. */
  whole?: boolean
}

/** About 4,000 tokens: enough for most pages in one read. */
export const OUTLINE_BUDGET = 16_000
const FIND_LIMIT = 40
/** Entries shown of a long list or table, tightened until the outline fits. */
const ENTRIES = [40, 15, 6]
const LONG = new Set(['list', 'table', 'grid', 'tree', 'listbox', 'menu', 'feed', 'collection'])
const HEADING = /^heading (\d)$/

export function outlineLine(node: OutlineNode, addresses = true): string {
  const indent = '  '.repeat(node.depth)
  if (node.role === 'text' && node.ref === undefined) return `${indent}- ${node.name ?? ''}`
  const parts = [node.ref === undefined ? node.role : `[${node.ref}] ${node.role}`]
  if (node.name) parts.push(JSON.stringify(node.name))
  if (node.value) parts.push(`= ${JSON.stringify(node.value)}`)
  if (node.states?.length) parts.push(`(${node.states.join(', ')})`)
  if (node.options?.length) parts.push(`{${node.options.join(' | ')}}`)
  if (node.actions?.length) parts.push(`can: ${node.actions.join(', ')}`)
  if (node.url && (addresses || node.role === 'frame')) parts.push(`→ ${node.url}`)
  return indent + parts.join(' ')
}

/** Where a part ends: before the next line as shallow as its own or, for a heading, the next heading of its level. */
function sectionEnd(nodes: OutlineNode[], start: number): number {
  const { depth, role } = nodes[start]!
  const level = Number(HEADING.exec(role)?.[1] ?? 0)
  let end = start + 1
  for (; end < nodes.length; end++) {
    const node = nodes[end]!
    if (node.depth < depth || (!level && node.depth === depth)) break
    const other = Number(HEADING.exec(node.role)?.[1] ?? 0)
    if (level && node.depth === depth && other && other <= level) break
  }
  return end
}

type Line = { index: number; text: string }

function linesOf(nodes: OutlineNode[], start: number, end: number, entries: number, addresses: boolean): Line[] {
  const lines: Line[] = []
  // The long parts around the current line, and how many of their entries have been shown.
  const open: { node: OutlineNode; shown: number }[] = []
  for (let index = start; index < end; index++) {
    const node = nodes[index]!
    while (open.length && open.at(-1)!.node.depth >= node.depth) open.pop()
    const around = open.at(-1)
    if (around && node.depth === around.node.depth + 1 && ++around.shown > entries) {
      let more = 0
      let next = index
      for (; next < end && nodes[next]!.depth > around.node.depth; next++) if (nodes[next]!.depth === node.depth) more++
      lines.push({
        index,
        text: `${'  '.repeat(node.depth)}… ${more} more: read with section=${around.node.ref}`,
      })
      index = next - 1
      continue
    }
    lines.push({ index, text: outlineLine(node, addresses) })
    if (index > start && (node.long || LONG.has(node.role)) && node.ref !== undefined) open.push({ node, shown: 0 })
  }
  return lines
}

const size = (lines: Line[]) => lines.reduce((sum, line) => sum + line.text.length + 1, 0)

function found(nodes: OutlineNode[], words: string, budget: number): OutlineView {
  const wanted = words.trim().toLowerCase()
  const lines: string[] = []
  const around: number[] = []
  const shown = new Set<number>()
  let matches = 0
  let kept = 0
  let length = 0
  nodes.forEach((node, index) => {
    while (around.length && nodes[around.at(-1)!]!.depth >= node.depth) {
      // A heading stands beside what it heads, so it goes only for the next one.
      const last = nodes[around.at(-1)!]!
      if (last.depth === node.depth && HEADING.test(last.role) && !HEADING.test(node.role)) break
      around.pop()
    }
    if (outlineLine(node).toLowerCase().includes(wanted)) {
      matches++
      const add = [...around, index].filter((at) => !shown.has(at)).map((at) => ({ at, text: outlineLine(nodes[at]!) }))
      const extra = add.reduce((sum, line) => sum + line.text.length + 1, 0)
      if (kept < FIND_LIMIT && length + extra <= budget) {
        kept++
        length += extra
        for (const line of add) {
          shown.add(line.at)
          lines.push(line.text)
        }
      }
    }
    if (node.role !== 'text') around.push(index)
  })
  if (!matches) return { outline: `No line has “${words.trim()}”.` }
  return {
    outline: lines.join('\n'),
    ...(kept < matches ? { omitted: [`${matches - kept} more matches: find longer words, or read one section`] } : {}),
  }
}

/**
 * The outline as an agent reads it, kept to a size it can afford: long lists and tables show their first entries,
 * then link addresses go, then the end is cut. Everything left out names the read that shows it.
 */
export function renderOutline(nodes: OutlineNode[], request: OutlineRequest = {}): OutlineView {
  const budget = request.budget ?? OUTLINE_BUDGET
  let start = 0
  let end = nodes.length
  if (request.section !== undefined) {
    start = nodes.findIndex((node) => node.ref === request.section)
    if (start < 0) throw new Error(`Nothing in the last read has ref ${request.section}. Read the screen again.`)
    end = sectionEnd(nodes, start)
  }
  if (request.find?.trim()) return found(nodes.slice(start, end), request.find, budget)
  const first = Math.max(start, request.from ?? 0)
  if (first > start && first >= end) return { outline: '', omitted: ['nothing: this is past the end'] }
  let lines: Line[] = []
  for (const [entries, addresses] of [
    ...(request.whole ? [[Infinity, true] as const] : []),
    [ENTRIES[0]!, true],
    [ENTRIES[1]!, true],
    [ENTRIES[1]!, false],
    [ENTRIES[2]!, false],
  ] as const) {
    lines = linesOf(nodes, first, end, entries, addresses)
    if (size(lines) <= budget) return { outline: lines.map((line) => line.text).join('\n') }
  }
  let length = 0
  let kept = 0
  while (kept < lines.length && length + lines[kept]!.text.length < budget) length += lines[kept++]!.text.length + 1
  kept = Math.max(1, kept)
  const next = lines[kept]
  return {
    outline: lines
      .slice(0, kept)
      .map((line) => line.text)
      .join('\n'),
    ...(next
      ? {
          omitted: [
            `lines ${next.index} to ${end - 1}: continue with from=${next.index}${
              request.section === undefined
                ? ', or read one part with section, or find words'
                : ` and section=${request.section}`
            }`,
          ],
        }
      : {}),
  }
}

/** Larger than this and reading the screen again says it better than a list of differences. */
const CHANGES_BUDGET = 2_000

/** What an action changed: lines that came (`+`) and went (`-`). Null when it is too much to list. */
export function outlineChanges(before: OutlineNode[], after: OutlineNode[], budget = CHANGES_BUDGET): string[] | null {
  const key = (node: OutlineNode) => outlineLine({ ...node, depth: 0 }, false)
  const count = (nodes: OutlineNode[]) => {
    const counts = new Map<string, number>()
    for (const node of nodes) counts.set(key(node), (counts.get(key(node)) ?? 0) + 1)
    return counts
  }
  const missing = (nodes: OutlineNode[], other: Map<string, number>, mark: string) => {
    const left = new Map(other)
    const lines: string[] = []
    for (const node of nodes) {
      const line = key(node)
      const have = left.get(line) ?? 0
      if (have) left.set(line, have - 1)
      else lines.push(`${mark} ${line}`)
    }
    return lines
  }
  const lines = [...missing(before, count(after), '-'), ...missing(after, count(before), '+')]
  return lines.reduce((sum, line) => sum + line.length + 1, 0) > budget ? null : lines
}
