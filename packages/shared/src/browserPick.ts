/// <reference lib="dom" />
import type { BrowserScreenshot } from './browserBridge'

/** Longest outerHTML a pick keeps; a large container's markup would crowd out the rest of the agent's context. */
const PICKED_HTML_LIMIT = 4000
const PICKED_TEXT_LIMIT = 300

type Sides = [top: number, right: number, bottom: number, left: number]

/** One element a person (or an agent's request) picked in a browser tab, as the agent reads it. */
export interface PickedElement {
  url: string
  title: string
  tag: string
  /** How a chip names it: `<button.primary>`. */
  label: string
  /** A selector that finds only this element now and is likely to keep finding it after small page changes. */
  selector: string
  html: string
  htmlTruncated?: true
  text: string
  /** Layout, typography, colour and spacing values, without the ones that are at their defaults. */
  styles: Record<string, string>
  /** CSS pixels in the page's viewport. */
  box: { x: number; y: number; width: number; height: number }
  spacing: { margin: Sides; border: Sides; padding: Sides }
  /** The React or Vue component that rendered it, when a development build says so. */
  component?: { name: string; source?: string }
}

export interface BrowserPickResult {
  element: PickedElement
  /** The element cropped from the page, with a little room around it. */
  image?: BrowserScreenshot
}

/** What a pick request ended with, for the agent that asked. */
export type BrowserPickAnswer =
  ({ status: 'picked' } & BrowserPickResult) | { status: 'waiting' } | { status: 'declined' } | { status: 'cancelled' }

/** What the page reports while the person picks. `idle` means no picker runs there (it navigated or never started). */
export type PickPoll =
  | { status: 'idle' | 'picking' | 'cancelled' }
  | { status: 'picked'; element: Omit<PickedElement, 'component'>; marker: string }

/** The few DOM members selector building reads, so it can be checked without a browser. */
export interface SelectorNode {
  tagName: string
  id: string
  getAttribute(name: string): string | null
  parentElement: SelectorNode | null
  children: ArrayLike<SelectorNode>
  classList: ArrayLike<string>
}

/**
 * A selector for `element` that matches it alone (per `isUnique`), preferring what survives page changes: a test id,
 * a hand-written id, a role or accessible name, then the shortest path of tags and hand-written classes from the
 * nearest such anchor. Generated ids and class names (React `:r1:`, CSS-in-JS hashes, long numbers) are never used.
 *
 * Runs inside guest pages through `toString()`, so it must not refer to anything outside itself.
 */
export function stableSelector(element: SelectorNode, isUnique: (selector: string) => boolean): string {
  const quote = (value: string) => `"${value.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`
  const generated = (value: string) =>
    !value ||
    value.length > 48 ||
    /[:[\]{}()]/.test(value) ||
    /\d{3,}/.test(value) ||
    /^(?:css|sc|jsx|emotion|svelte|astro|ember)-(?=[a-z]*\d)[a-z0-9]+$/i.test(value) ||
    // CSS modules and similar: `Button_primary__3xYz1`, `_card_1x2yz`.
    /[_-](?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{5,}$/i.test(value)
  const plainIdent = (value: string) => /^[A-Za-z_][\w-]*$/.test(value)
  const tag = (node: SelectorNode) => node.tagName.toLowerCase()
  const TEST_IDS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa']
  /** Selectors naming the node by itself, best first. */
  const own = (node: SelectorNode): string[] => {
    const found: string[] = []
    for (const name of TEST_IDS) {
      const value = node.getAttribute(name)
      if (value) found.push(`[${name}=${quote(value)}]`, `${tag(node)}[${name}=${quote(value)}]`)
    }
    if (node.id && !generated(node.id)) found.push(plainIdent(node.id) ? `#${node.id}` : `[id=${quote(node.id)}]`)
    const role = node.getAttribute('role')
    const label = node.getAttribute('aria-label')
    if (label && label.length <= 80) {
      if (role) found.push(`[role=${quote(role)}][aria-label=${quote(label)}]`)
      found.push(`${tag(node)}[aria-label=${quote(label)}]`)
    }
    const name = node.getAttribute('name')
    if (name && name.length <= 80 && ['input', 'select', 'textarea', 'button', 'form'].includes(tag(node)))
      found.push(`${tag(node)}[name=${quote(name)}]`)
    if (role && !['presentation', 'none', 'generic'].includes(role)) found.push(`${tag(node)}[role=${quote(role)}]`)
    return found
  }
  const classes = (node: SelectorNode) =>
    Array.from(node.classList)
      .filter((name) => plainIdent(name) && !generated(name))
      .slice(0, 2)
  const step = (node: SelectorNode, ordinal: boolean) => {
    let part =
      tag(node) +
      classes(node)
        .map((name) => `.${name}`)
        .join('')
    const parent = node.parentElement
    if (ordinal && parent) {
      const same = Array.from(parent.children).filter((child) => child.tagName === node.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
    }
    return part
  }
  for (const candidate of own(element)) if (isUnique(candidate)) return candidate
  // A path upwards, ending at the nearest ancestor that can name itself.
  for (const ordinal of [false, true]) {
    const parts: string[] = []
    for (let node: SelectorNode | null = element, depth = 0; node && depth < 6; node = node.parentElement, depth++) {
      if (tag(node) === 'html') break
      if (node !== element) {
        const anchor = own(node).find(isUnique)
        if (anchor) {
          const selector = [anchor, ...parts].join(' > ')
          if (isUnique(selector)) return selector
          const loose = [anchor, parts.join(' > ')].join(' ')
          if (isUnique(loose)) return loose
        }
      }
      parts.unshift(step(node, ordinal))
      const selector = parts.join(' > ')
      if (isUnique(selector)) return selector
    }
  }
  // Every step numbered from the document's root always matches one element.
  const full: string[] = []
  for (let node: SelectorNode | null = element; node && tag(node) !== 'html'; node = node.parentElement)
    full.unshift(step(node, true).replace(/\.[^.:]+/g, ''))
  return full.join(' > ')
}

/** How a chip names an element: its tag with its id or first hand-written class. */
export function elementLabel(node: Pick<SelectorNode, 'tagName' | 'id' | 'classList'>): string {
  const tag = node.tagName.toLowerCase()
  const name = /^[A-Za-z_][\w-]*$/
  if (node.id && name.test(node.id) && node.id.length <= 32 && !/\d{3,}|:/.test(node.id)) return `<${tag}#${node.id}>`
  const kept = Array.from(node.classList).find(
    (entry) => name.test(entry) && entry.length <= 32 && !/\d{3,}/.test(entry),
  )
  return kept ? `<${tag}.${kept}>` : `<${tag}>`
}

/**
 * The picker inside the page. `start` draws a box-model highlight under the pointer and takes the next click as the
 * pick (Escape cancels); `poll` reports progress; `stop` removes it. Runs in the guest's isolated world, where its
 * state lives between calls; the picked element is marked with a one-time attribute so the page's own world can name
 * its component.
 */
function pickOperation(
  operation: 'start' | 'poll' | 'stop',
  limits: { html: number; text: number },
  selectorOf: typeof stableSelector,
  labelOf: typeof elementLabel,
): PickPoll {
  type State = {
    status: 'picking' | 'cancelled' | 'picked'
    result?: Extract<PickPoll, { status: 'picked' }>
    stop(): void
  }
  const holder = globalThis as unknown as { __ramuPick?: State }
  if (operation === 'stop') {
    holder.__ramuPick?.stop()
    holder.__ramuPick = undefined
    return { status: 'idle' }
  }
  if (operation === 'poll') {
    const state = holder.__ramuPick
    if (!state) return { status: 'idle' }
    if (state.status === 'picked') return state.result ?? { status: 'idle' }
    return { status: state.status }
  }
  holder.__ramuPick?.stop()
  const host = document.createElement('ramu-pick')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;'
  const root = host.attachShadow({ mode: 'closed' })
  const layer = (color: string) => {
    const div = document.createElement('div')
    div.style.cssText = `position:fixed;box-sizing:border-box;pointer-events:none;border-style:solid;border-color:${color};background:transparent;display:none;`
    root.appendChild(div)
    return div
  }
  // Margin, border, padding and content, in the colours browser inspectors use.
  const margin = layer('rgba(246,178,107,0.55)')
  const border = layer('rgba(255,229,153,0.7)')
  const padding = layer('rgba(147,196,125,0.55)')
  const content = layer('rgba(111,168,220,0.55)')
  content.style.background = 'rgba(111,168,220,0.55)'
  const tip = document.createElement('div')
  tip.style.cssText =
    'position:fixed;display:none;padding:3px 6px;border-radius:4px;background:#1f2328;color:#fff;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;pointer-events:none;max-width:60vw;overflow:hidden;text-overflow:ellipsis;'
  root.appendChild(tip)
  document.documentElement.appendChild(host)
  const px = (value: string) => parseFloat(value) || 0
  const sides = (style: CSSStyleDeclaration, prefix: string, suffix = '') =>
    (['top', 'right', 'bottom', 'left'] as const).map((side) =>
      Math.round(px(style.getPropertyValue(`${prefix}-${side}${suffix}`))),
    ) as [number, number, number, number]
  const place = (div: HTMLDivElement, x: number, y: number, w: number, h: number, widths: number[]) => {
    div.style.display = 'block'
    div.style.left = `${x}px`
    div.style.top = `${y}px`
    div.style.width = `${Math.max(0, w)}px`
    div.style.height = `${Math.max(0, h)}px`
    div.style.borderWidth = widths.map((width) => `${Math.max(0, width)}px`).join(' ')
  }
  const deepTarget = (event: Event): Element | null => {
    const path = event.composedPath()
    for (const entry of path) if (entry instanceof Element && entry !== host) return entry
    return null
  }
  let current: Element | null = null
  const highlight = (element: Element | null) => {
    current = element
    if (!element) {
      for (const div of [margin, border, padding, content, tip]) div.style.display = 'none'
      return
    }
    const r = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const [mt, mr, mb, ml] = sides(style, 'margin')
    const [bt, br, bb, bl] = sides(style, 'border', '-width')
    const [pt, pr, pb, pl] = sides(style, 'padding')
    place(margin, r.left - ml, r.top - mt, r.width + ml + mr, r.height + mt + mb, [mt, mr, mb, ml])
    place(border, r.left, r.top, r.width, r.height, [bt, br, bb, bl])
    place(padding, r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb, [pt, pr, pb, pl])
    place(
      content,
      r.left + bl + pl,
      r.top + bt + pt,
      r.width - bl - br - pl - pr,
      r.height - bt - bb - pt - pb,
      [0, 0, 0, 0],
    )
    tip.textContent = `${labelOf(element).slice(1, -1)}  ${Math.round(r.width)}×${Math.round(r.height)}`
    tip.style.display = 'block'
    const below = r.bottom + 6 + 24 < innerHeight
    tip.style.left = `${Math.max(4, Math.min(r.left, innerWidth - 240))}px`
    tip.style.top = `${below ? r.bottom + 6 : Math.max(4, r.top - 30)}px`
  }
  const STYLE_KEYS = [
    'display',
    'position',
    'box-sizing',
    'width',
    'height',
    'flex-direction',
    'flex-wrap',
    'justify-content',
    'align-items',
    'gap',
    'grid-template-columns',
    'grid-template-rows',
    'margin',
    'padding',
    'border',
    'border-radius',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'letter-spacing',
    'text-align',
    'text-transform',
    'color',
    'background-color',
    'background-image',
    'opacity',
    'box-shadow',
    'overflow',
    'z-index',
  ]
  const DEFAULTS = new Set(['', 'none', 'normal', 'auto', '0px', 'static', 'visible', 'rgba(0, 0, 0, 0)', 'start'])
  const KEY_DEFAULTS: Record<string, string> = {
    opacity: '1',
    'box-sizing': 'content-box',
    'flex-direction': 'row',
    'flex-wrap': 'nowrap',
    'font-weight': '400',
  }
  const capture = (element: Element): Extract<PickPoll, { status: 'picked' }> => {
    const style = getComputedStyle(element)
    const styles: Record<string, string> = {}
    for (const key of STYLE_KEYS) {
      const value = style.getPropertyValue(key).trim()
      if (key === 'display' || (!DEFAULTS.has(value) && KEY_DEFAULTS[key] !== value)) styles[key] = value.slice(0, 200)
    }
    const clone = element.cloneNode(true) as Element
    // A password's starting value is never sent along with the page's markup.
    for (const field of [clone, ...Array.from(clone.querySelectorAll('input'))])
      if (field.tagName === 'INPUT' && (field as HTMLInputElement).type === 'password') field.removeAttribute('value')
    const html = clone.outerHTML
    const r = element.getBoundingClientRect()
    const marker = Math.random().toString(36).slice(2, 12)
    element.setAttribute('data-ramu-picked', marker)
    const isUnique = (selector: string) => {
      try {
        return document.querySelectorAll(selector).length === 1
      } catch {
        return false
      }
    }
    // The marker attribute must not end up in the selector or the markup.
    const selector = selectorOf(element as unknown as SelectorNode, isUnique)
    return {
      status: 'picked',
      marker,
      element: {
        url: location.href,
        title: document.title.slice(0, 200),
        tag: element.tagName.toLowerCase(),
        label: labelOf(element),
        selector,
        html: html.length > limits.html ? html.slice(0, limits.html) : html,
        ...(html.length > limits.html ? { htmlTruncated: true as const } : {}),
        text: ((element as HTMLElement).innerText ?? element.textContent ?? '').trim().slice(0, limits.text),
        styles,
        box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
        spacing: {
          margin: sides(style, 'margin'),
          border: sides(style, 'border', '-width'),
          padding: sides(style, 'padding'),
        },
      },
    }
  }
  const state: State = {
    status: 'picking',
    stop: () => {
      for (const [type, listener] of listeners) removeEventListener(type, listener, true)
      host.remove()
    },
  }
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const listeners: [string, (event: Event) => void][] = [
    ['pointermove', (event) => highlight(deepTarget(event))],
    ['scroll', () => highlight(current)],
    ['pointerdown', swallow],
    ['mousedown', swallow],
    ['pointerup', swallow],
    ['mouseup', swallow],
    ['dblclick', swallow],
    ['auxclick', swallow],
    ['contextmenu', swallow],
    [
      'click',
      (event) => {
        swallow(event)
        const target = deepTarget(event)
        if (!target || state.status !== 'picking') return
        state.result = capture(target)
        state.status = 'picked'
        state.stop()
      },
    ],
    [
      'keydown',
      (event) => {
        if ((event as KeyboardEvent).key !== 'Escape') return
        swallow(event)
        state.status = 'cancelled'
        state.stop()
      },
    ],
  ]
  for (const [type, listener] of listeners) addEventListener(type, listener, true)
  holder.__ramuPick = state
  return { status: 'picking' }
}

/** Fixed application code plus JSON data for the guest's isolated world; nothing from the page or a caller is run. */
export function browserPickScript(operation: 'start' | 'poll' | 'stop'): string {
  return `(${pickOperation.toString()})(${JSON.stringify(operation)}, ${JSON.stringify({
    html: PICKED_HTML_LIMIT,
    text: PICKED_TEXT_LIMIT,
  })}, ${stableSelector.toString()}, ${elementLabel.toString()})`
}

/**
 * Names the component that rendered the marked element, in the page's own world where React and Vue keep it, and
 * removes the mark. React development builds give the file through `_debugSource` (before 19) or the owner stack.
 */
function componentOperation(marker: string): { name: string; source?: string } | null {
  const element = document.querySelector(`[data-ramu-picked="${marker.replace(/[^a-z0-9]/g, '')}"]`)
  if (!element) return null
  element.removeAttribute('data-ramu-picked')
  const clean = (value: unknown, max: number) =>
    typeof value === 'string' && value ? value.slice(0, max).replace(/\p{Cc}/gu, '') : undefined
  const fromStack = (stack: unknown) => {
    if (typeof stack !== 'string') return undefined
    for (const line of stack.split('\n').slice(1)) {
      const found = /\(?((?:https?|file|webpack[^:]*):\/\/[^\s)]+?|\/[^\s)]+?):(\d+):\d+\)?\s*$/.exec(line)
      if (!found || /node_modules|react-dom|react\.development|jsx-dev-runtime|\/deps\//.test(found[1]!)) continue
      const path = found[1]!.replace(/^[a-z-]+:\/\/[^/]*/, '').replace(/\?.*$/, '')
      return `${path}:${found[2]}`
    }
    return undefined
  }
  type Fiber = {
    type?: unknown
    return?: Fiber | null
    _debugSource?: { fileName?: string; lineNumber?: number }
    _debugStack?: { stack?: string }
  }
  const nameOf = (type: unknown): string | undefined => {
    if (typeof type === 'function') {
      const fn = type as { displayName?: string; name?: string }
      return fn.displayName || fn.name || undefined
    }
    if (type && typeof type === 'object') {
      const wrapped = type as { displayName?: string; render?: unknown; type?: unknown }
      return wrapped.displayName || nameOf(wrapped.render) || nameOf(wrapped.type)
    }
    return undefined
  }
  const sourceOf = (fiber: Fiber) => {
    const debug = fiber._debugSource
    return debug?.fileName
      ? `${debug.fileName}${debug.lineNumber ? `:${debug.lineNumber}` : ''}`
      : fromStack(fiber._debugStack?.stack)
  }
  const key = Object.keys(element).find((entry) => entry.startsWith('__reactFiber$'))
  if (key) {
    const own = (element as unknown as Record<string, Fiber>)[key]
    // Where the element's own markup was written, which is the file to change; its component's is the fallback.
    const written = own ? sourceOf(own) : undefined
    for (let fiber = own, depth = 0; fiber && depth < 60; depth++) {
      const name = nameOf(fiber.type)
      if (name && typeof fiber.type !== 'string') {
        const kept = clean(written ?? sourceOf(fiber), 300)
        return { name: clean(name, 120)!, ...(kept ? { source: kept } : {}) }
      }
      fiber = fiber.return as Fiber
    }
  }
  for (let node: Element | null = element; node; node = node.parentElement) {
    const vue = (
      node as unknown as { __vueParentComponent?: { type?: { name?: string; __name?: string; __file?: string } } }
    ).__vueParentComponent?.type
    if (vue) {
      const file = clean(vue.__file, 300)
      const name = clean(
        vue.name ||
          vue.__name ||
          file
            ?.split('/')
            .pop()
            ?.replace(/\.vue$/, ''),
        120,
      )
      if (name) return { name, ...(file ? { source: file } : {}) }
    }
  }
  return null
}

/** Run in the page's main world after a pick. It only reads the marked element and removes the mark. */
export function browserPickComponentScript(marker: string): string {
  return `(${componentOperation.toString()})(${JSON.stringify(marker)})`
}

/** Bounds a component answer from the page's own world, which the page could have changed. */
export function pickedComponent(value: unknown): PickedElement['component'] | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { name, source } = value as { name?: unknown; source?: unknown }
  if (typeof name !== 'string' || !name.trim()) return undefined
  return {
    name: name.trim().slice(0, 120),
    ...(typeof source === 'string' && source.trim() ? { source: source.trim().slice(0, 300) } : {}),
  }
}
