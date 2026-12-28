import type { OutlineNode } from '@ramu/shared/screenOutline'

/** An app window as Open Computer Use describes it: one line per element, numbered in reading order. */
export interface AppTree {
  nodes: OutlineNode[]
  /** Words selected in the app, when none of its fields is a password. */
  selected?: string
  /** The app has more elements than one read returns. */
  truncated?: true
}

const LINE = /^(\t*)(\d{1,6})(?: (.*))?$/
const TAIL = /^(?:Selected text: \[|The focused UI element is (\d+)\b)/
const LABELS = ['Description', 'Help', 'URL', 'ID', 'Value', 'Placeholder', 'Frame', 'Secondary Actions'] as const
type Label = (typeof LABELS)[number]

/**
 * What English macOS calls its elements, always in small letters, longest first, so a name can be told from what comes before it. In another
 * language the words stay together, which reads as well and only looks different.
 */
const ROLES = [
  'standard window',
  'system dialog',
  'floating window',
  'secure text field',
  'search text field',
  'text entry area',
  'text field',
  'full screen button',
  'minimize button',
  'close button',
  'zoom button',
  'pop up button',
  'pop-up button',
  'menu button',
  'radio button',
  'toggle button',
  'disclosure triangle',
  'check box',
  'checkbox',
  'combo box',
  'color well',
  'date picker',
  'progress indicator',
  'level indicator',
  'value indicator',
  'busy indicator',
  'scroll area',
  'scroll bar',
  'split group',
  'radio group',
  'tab group',
  'menu bar item',
  'menu bar',
  'menu item',
  'HTML content',
  'container',
  'collection',
  'incrementor',
  'splitter',
  'toolbar',
  'browser',
  'heading',
  'outline',
  'popover',
  'dialog',
  'button',
  'column',
  'slider',
  'stepper',
  'switch',
  'window',
  'drawer',
  'image',
  'group',
  'sheet',
  'table',
  'cell',
  'grid',
  'link',
  'list',
  'menu',
  'row',
  'tab',
  'text',
].sort((a, b) => b.length - a.length)

/** Boxes that only hold others: without a name they say nothing. */
const BOXES = new Set(['container', 'group', 'split group', 'splitter'])
const ON_OFF = new Set(['check box', 'checkbox', 'radio button', 'switch', 'toggle button'])
/** Pressing one of these is what the words inside it are for. */
export const PRESSED = new Set(['button', 'link', 'row', 'cell', 'menu item', 'tab', 'heading', ...ON_OFF])
export const SECRET = /secure|password/i
/** Words this short may be all there is to press, in an app that says little about its controls. */
export const SHORT_WORDS = 80
/** What is typed there follows its name with nothing between them, so neither tells it apart from another. */
const TEXT_AREA = 'text entry area'
/** So many alike in one place are a list, whatever the app calls it. */
const MANY = 12
const MAX_SELECTED = 500
/** Scrolling and choosing a window have tools of their own, and nearly every element would list them. */
const OWN_TOOL = /^(?:raise|scroll )/i
const MAX_ACTIONS = 8

/** What else an element can do, as Open Computer Use names it. */
export const otherActions = (names: string[]): string[] =>
  names
    .map((name) => name.trim())
    .filter((name) => name && !OWN_TOOL.test(name))
    .slice(0, MAX_ACTIONS)

/** Splits `scroll area Files, ID: x, Value: y` into the words before the first label and each label's value. */
function partsOf(body: string): { head: string } & Partial<Record<Label, string>> {
  const found: { label: Label; at: number; from: number }[] = []
  let from = 0
  for (const label of LABELS) {
    const mark = ` ${label}: `
    const at = ` ${body}`.indexOf(mark, from)
    if (at < 0) continue
    found.push({ label, at, from: at + mark.length })
    from = at + mark.length - 1
  }
  const padded = ` ${body}`
  const piece = (start: number, end: number) => padded.slice(start, end).replace(/,$/, '').trim()
  const parts: { head: string } & Partial<Record<Label, string>> = { head: piece(0, found[0]?.at ?? padded.length) }
  found.forEach((part, index) => {
    parts[part.label] = piece(part.from, found[index + 1]?.at ?? padded.length)
  })
  return parts
}

function roleAndName(head: string): { role: string; states: string[]; name: string } {
  const role = ROLES.find((entry) => head === entry || head.startsWith(`${entry} `))
  const rest = role ? head.slice(role.length).trim() : head
  // The traits stand between the two; without a known role they are what tells them apart.
  const traits = (
    role ? /^\(([^()]*)\)\s*/ : /\s*\(([^()]*(?:selected|expanded|collapsed|disabled|settable)[^()]*)\)\s*/
  ).exec(rest)
  const states = (traits?.[1] ?? '')
    .split(', ')
    .filter((trait) => /^(selected|expanded|collapsed|disabled)$/.test(trait))
  if (role) return { role, states, name: traits ? rest.slice(traits[0].length) : rest }
  if (!traits) return { role: rest || 'group', states, name: '' }
  return { role: rest.slice(0, traits.index) || 'group', states, name: rest.slice(traits.index + traits[0].length) }
}

/** The app window as an outline whose refs are Open Computer Use's own element numbers. */
export function parseAppTree(text: string): AppTree {
  const nodes: OutlineNode[] = []
  // The elements around the current one: how deep the app has them, and how deep they stand here without empty boxes.
  const around: { deep: number; node?: OutlineNode }[] = []
  let focused: number | undefined
  let selected: string | undefined
  let secret = false
  let last = -1
  // The parts of a scroll bar only scroll, which has a tool of its own.
  let inBar: number | null = null
  for (const line of text.split(/\r?\n/)) {
    const tail = nodes.length ? TAIL.exec(line) : null
    if (tail) {
      if (tail[1]) focused = Number(tail[1])
      // What is selected can run over several lines and hold anything, so nothing after it is read as an element.
      else selected = text.slice(text.lastIndexOf('\nSelected text: [') + 17).replace(/\]\s*$/, '')
      break
    }
    const match = LINE.exec(line)
    // Numbers only go up: a line that breaks that is a piece of some element's own words.
    if (!match || Number(match[2]) <= last) continue
    const deep = match[1]!.length
    const ref = (last = Number(match[2]))
    if (inBar !== null && deep > inBar) continue
    const parts = partsOf(match[3] ?? '')
    const { role, states, name: title } = roleAndName(parts.head)
    while (around.length && around.at(-1)!.deep >= deep) around.pop()
    inBar = role === 'scroll bar' ? deep : null
    if (inBar !== null) {
      // How far it is scrolled; a disabled one has nowhere to go.
      const at = Number.parseFloat(parts.Value ?? title)
      if (!states.includes('disabled') && Number.isFinite(at))
        nodes.push({ depth: around.filter((entry) => entry.node).length, role, value: at.toFixed(2), key: role })
      continue
    }
    const parent = around.findLast((entry) => entry.node)?.node
    const hidden = SECRET.test(role)
    secret ||= hidden
    let name = title
    let value = hidden ? undefined : parts.Value
    if (role === TEXT_AREA) {
      value ??= name || (parts.Description ? undefined : parts.ID)
      name = ''
    }
    if (role === 'text' && !name && value) {
      name = value
      value = undefined
    }
    if (parts.Description && parts.Description !== name)
      name = name ? `${name} — ${parts.Description}` : parts.Description
    const actions = !!parts['Secondary Actions'] || !!parts.Frame
    const others = otherActions(parts['Secondary Actions']?.split(', ') ?? [])
    const box = BOXES.has(role)
    if (box && !name && !value && !actions && !parts.Help) {
      around.push({ deep })
      continue
    }
    // An icon often has only its help, or the name its maker gave it.
    if (!name && role !== 'text') name = parts.Help || parts.Placeholder || (box || value ? '' : (parts.ID ?? ''))
    if (role === 'text' && (!name || name === parent?.name)) continue
    if (ON_OFF.has(role) && value && /^(0|1|on|off)$/i.test(value)) {
      states.push(/^(1|on)$/i.test(value) ? 'on' : 'off')
      value = undefined
    }
    const node: OutlineNode & { ref: number } = {
      depth: around.filter((entry) => entry.node).length,
      role,
      ref,
      key: role === TEXT_AREA ? role : [role, name, parts.ID ?? '', parts.URL ?? ''].join('\u0000'),
      ...(name ? { name } : {}),
      ...(states.length ? { states } : {}),
      ...(value ? { value } : {}),
      ...(others.length ? { actions: others } : {}),
      ...(parts.URL ? { url: parts.URL } : {}),
    }
    if (role === 'text' && !actions && (name.length > SHORT_WORDS || (parent && PRESSED.has(parent.role)))) {
      const words: OutlineNode = node
      delete words.ref
    }
    nodes.push(node)
    around.push({ deep, node })
  }
  markLong(nodes)
  const focus = focused === undefined ? undefined : nodes.find((node) => node.ref === focused)
  if (focus) focus.states = [...(focus.states ?? []), 'focused']
  return {
    nodes,
    ...(selected && !secret ? { selected: selected.slice(0, MAX_SELECTED) } : {}),
    ...(/^\s*\[Accessibility tree truncated:/m.test(text) ? { truncated: true as const } : {}),
  }
}

export function markLong(nodes: OutlineNode[]) {
  const open: { node: OutlineNode; kinds: Map<string, number> }[] = []
  for (const node of nodes) {
    while (open.length && open.at(-1)!.node.depth >= node.depth) open.pop()
    const around = open.at(-1)
    if (around) {
      const count = (around.kinds.get(node.role) ?? 0) + 1
      around.kinds.set(node.role, count)
      if (count >= MANY) around.node.long = true
    }
    open.push({ node, kinds: new Map() })
  }
}

/** Whether the outline says enough to work from. The menu bar is there for every app, so it does not count. */
export function tellsEnough(nodes: OutlineNode[]): boolean {
  let known = 0
  let menuBar: number | null = null
  for (const node of nodes) {
    if (menuBar !== null && node.depth > menuBar) continue
    menuBar = node.role === 'menu bar' ? node.depth : null
    if (menuBar === null && node.ref !== undefined && (node.name || node.value)) known++
  }
  return known >= 10
}

/** An element with where it stands: what it is in, and the first things in it, which is all that tells nameless rows apart. */
function places(nodes: OutlineNode[]): string[] {
  const parents: OutlineNode[] = []
  return nodes.map((node, index) => {
    while (parents.length && parents.at(-1)!.depth >= node.depth) parents.pop()
    const words = ({ role, key = '', value = '' }: OutlineNode) =>
      role === TEXT_AREA || role === 'scroll bar' ? key : `${key}\u0000${value}`
    const place = [parents.at(-1)?.key ?? '', node.name ? (node.key ?? '') : words(node)]
    for (let at = index + 1; at <= index + 3 && (nodes[at]?.depth ?? -1) > node.depth; at++)
      place.push(words(nodes[at]!))
    parents.push(node)
    return place.join('\u0001')
  })
}

/**
 * The number an element has now. Every read numbers the app anew, also one made for a person watching, so a ref from
 * the agent's observation is looked up by what it named. Null when it is gone or cannot be told from another.
 */
export function relocate(seen: OutlineNode[], ref: number, now: OutlineNode[]): number | null {
  if (seen === now) return ref
  const from = seen.findIndex((node) => node.ref === ref)
  if (from < 0) return null
  const before = places(seen)
  const after = places(now)
  const place = before[from]!
  const were = before.flatMap((entry, index) => (entry === place ? [index] : []))
  const are = after.flatMap((entry, index) => (entry === place ? [index] : []))
  if (are.length === were.length) return now[are[were.indexOf(from)]!]?.ref ?? null
  if (are.length) return null
  // What is in it changed; a name only it has still tells it.
  const { key, name } = seen[from]!
  const alike = now.filter((node) => node.key === key)
  return name && alike.length === 1 && seen.filter((node) => node.key === key).length === 1
    ? (alike[0]!.ref ?? null)
    : null
}

/** Whether the focus is on an element, in it, or on what it is in. */
export function holdsFocus(nodes: OutlineNode[], ref: number): boolean {
  const at = nodes.findIndex((node) => node.ref === ref)
  const focus = nodes.findIndex((node) => node.states?.includes('focused'))
  // An app that does not say where the focus is gives nothing to go by; typing itself refuses without a text field.
  if (focus < 0 || at === focus) return true
  const [outer, inner] = at < focus ? [at, focus] : [focus, at]
  if (outer < 0) return false
  return nodes.slice(outer + 1, inner + 1).every((node) => node.depth > nodes[outer]!.depth)
}
