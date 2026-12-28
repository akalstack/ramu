/// <reference lib="dom" />
import type { PointerAim } from './agentPointer'
import type { OutlineNode } from './screenOutline'
import type { BrowserFieldFocus, BrowserPageAction as PageAction, BrowserPageSnapshot } from './browserBridge'
type PageSnapshot = Omit<BrowserPageSnapshot, 'tab' | 'snapshot'>
type ScrollMetrics = NonNullable<BrowserPageSnapshot['scroll']>
type GuestActionResult = {
  ok: boolean
  reason?: string
  points?: { x: number; y: number }[]
  wheel?: { x: number; y: number; deltaX: number; deltaY: number }
  insertText?: string
  scroll?: ScrollMetrics
  /** Where on the page the action is, as fractions of the viewport, for the views that show the agent's pointer. */
  aim?: PointerAim
  /** The size of this page's view, asked for with a frame's place. */
  view?: { width: number; height: number }
  /** Bringing the frame into view moved it. */
  moved?: true
}
export type GuestOperation =
  | 'inspect'
  | 'read'
  | 'outline'
  | 'outline-keep'
  | 'frame'
  | 'pointer'
  | 'act'
  | 'invalidate'
  | 'focus'
  | 'probe'
  | 'remember'
  | 'relocate'
/** Asks where the frame numbered `index` stands, and with a point of that frame's own page, whether it can be reached. */
export type GuestFrameQuery = { kind: 'frame'; index: number; x?: number; y?: number }

/** A point of the page in its own pixels, on the layout with that number. */
export type GuestSpot = { kind: 'spot'; layout: number; x: number; y: number }

/** Runs only in the guest's isolated world. Never interpolates page text or caller-supplied JavaScript. */
function guestOperation(
  operation: GuestOperation,
  action?: PageAction | GuestSpot,
): PageSnapshot | BrowserFieldFocus | GuestActionResult {
  const viewOf = (node: Node) => (node.ownerDocument?.defaultView as typeof globalThis | null) ?? globalThis
  const isTag = (element: Element, tag: string) => element.tagName.toUpperCase() === tag
  const isHtmlElement = (node: Node): node is HTMLElement => {
    if (node.nodeType !== 1) return false
    const ctor = viewOf(node).HTMLElement ?? HTMLElement
    return node instanceof ctor
  }
  const deepActiveElement = (): Element | null => {
    let element: Element | null = document.activeElement
    for (let depth = 0; element && depth < 20; depth++) {
      let inner: Element | null | undefined = element.shadowRoot?.activeElement
      if (!inner && (isTag(element, 'IFRAME') || isTag(element, 'FRAME'))) {
        try {
          inner = (element as HTMLIFrameElement).contentDocument?.activeElement
        } catch {
          inner = null
        }
      }
      if (!inner || inner === element) break
      element = inner
    }
    return element
  }
  const fieldOf = (element: Element | null): BrowserFieldFocus => {
    if (!element) return { editable: false }
    const html = element as HTMLElement
    const mode = (html.getAttribute('inputmode') ?? '').toLowerCase()
    const byMode: { [key: string]: BrowserFieldFocus['kind'] } = {
      email: 'email',
      numeric: 'number',
      decimal: 'number',
      tel: 'tel',
      url: 'url',
      search: 'search',
    }
    if (isTag(element, 'TEXTAREA')) {
      const area = element as HTMLTextAreaElement
      return { editable: !area.readOnly && !area.disabled, kind: byMode[mode] ?? 'multiline' }
    }
    if (isTag(element, 'INPUT')) {
      const input = element as HTMLInputElement
      const types: { [key: string]: BrowserFieldFocus['kind'] } = {
        text: 'text',
        password: 'password',
        email: 'email',
        number: 'number',
        tel: 'tel',
        url: 'url',
        search: 'search',
      }
      const kind = types[input.type]
      if (!kind || input.readOnly || input.disabled) return { editable: false }
      return { editable: true, kind: kind === 'text' ? (byMode[mode] ?? 'text') : kind }
    }
    if (html.isContentEditable) return { editable: true, kind: byMode[mode] ?? 'multiline' }
    return { editable: false }
  }
  const documentOf = (frame: HTMLIFrameElement): Document | null => {
    try {
      return frame.contentDocument
    } catch {
      return null
    }
  }
  /** The element at a point of the page, looked for inside open shadow roots and frames of the same site. */
  const deepElementAt = (x: number, y: number): Element | null => {
    let root: Document | ShadowRoot = document
    let element: Element | null = null
    for (let depth = 0; depth < 20; depth++) {
      const next: Element | null = root.elementFromPoint(x, y)
      if (!next || next === element) break
      element = next
      if (next.shadowRoot) {
        root = next.shadowRoot
        continue
      }
      if (!isTag(next, 'IFRAME')) break
      const inside = documentOf(next as HTMLIFrameElement)
      if (!inside) break
      const box = next.getBoundingClientRect()
      x -= box.left + next.clientLeft
      y -= box.top + next.clientTop
      root = inside
    }
    return element
  }
  if (operation === 'focus') {
    // Follow focus into open shadow roots and same-origin frames; report only the kind of field, never its value.
    const element = deepActiveElement()
    if (!element) return { editable: false }
    const foreign = isTag(element, 'IFRAME') || isTag(element, 'FRAME')
    // Focus left in a frame this page cannot look into (a sign-in or payment widget from another site) is almost
    // always in one of its fields: raise a plain keyboard rather than none.
    const field: BrowserFieldFocus = foreign ? { editable: true, kind: 'text' } : fieldOf(element)
    if (field.editable && !foreign)
      // Keep the focused field in view, as a phone browser does when its keyboard opens, in one step.
      (element as HTMLElement).scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    if (!field.editable || foreign) return field
    const rect = element.getBoundingClientRect()
    let [x, y] = [rect.left, rect.top]
    for (let view = element.ownerDocument.defaultView; view && view !== window; view = view.parent as typeof view) {
      const frame = view.frameElement
      if (!frame) break
      const outer = frame.getBoundingClientRect()
      x += outer.left + frame.clientLeft
      y += outer.top + frame.clientTop
    }
    const share = (value: number, size: number) => Math.max(0, Math.min(1, value / Math.max(1, size)))
    const [left, top] = [share(x, innerWidth), share(y, innerHeight)]
    return {
      ...field,
      box: {
        x: left,
        y: top,
        width: share(x + rect.width, innerWidth) - left,
        height: share(y + rect.height, innerHeight) - top,
      },
    }
  }
  type Spot = { element: WeakRef<Element>; left: number; top: number; width: number; height: number }
  const layouts = globalThis as typeof globalThis & { __ramuBrowserLayouts?: { layout: number; spots: Spot[] }[] }
  if (operation === 'probe' && action?.kind === 'spot') {
    const element = deepElementAt(action.x, action.y)
    const label = element?.closest('label')
    return fieldOf(label?.control ?? element?.closest('[contenteditable]') ?? element)
  }
  if (operation === 'remember' && action?.kind === 'spot') {
    // What can be pressed and where it is now, so a tap on this picture finds it once the page is laid out again.
    const spots: Spot[] = []
    const pressable =
      'a,button,input,select,textarea,label,summary,option,iframe,video,[role],[onclick],[tabindex],[contenteditable]'
    for (const element of Array.from(document.querySelectorAll(pressable)).slice(0, 5000)) {
      const { left, top, width, height } = element.getBoundingClientRect()
      if (!width || !height || left + width <= 0 || top + height <= 0 || left >= innerWidth || top >= innerHeight)
        continue
      spots.push({ element: new WeakRef(element), left, top, width, height })
      if (spots.length >= 600) break
    }
    layouts.__ramuBrowserLayouts = [...(layouts.__ramuBrowserLayouts ?? []).slice(-3), { layout: action.layout, spots }]
    return { ok: true }
  }
  if (operation === 'relocate' && action?.kind === 'spot') {
    const { x, y } = action
    const moved: GuestActionResult = { ok: false, reason: 'moved' }
    const spot = layouts.__ramuBrowserLayouts
      ?.find((entry) => entry.layout === action.layout)
      ?.spots.filter(
        (entry) => x >= entry.left && y >= entry.top && x < entry.left + entry.width && y < entry.top + entry.height,
      )
      // The smallest one there is the one on top; the later of two as large is the inner one.
      .reduce<Spot | null>(
        (best, entry) => (best && best.width * best.height < entry.width * entry.height ? best : entry),
        null,
      )
    const element = spot?.element.deref()
    // Inside a frame everything moved in its own way, so a place there says nothing.
    if (!spot || !element?.isConnected || isTag(element, 'IFRAME')) return moved
    const now = element.getBoundingClientRect()
    const at = {
      x: now.left + ((x - spot.left) / spot.width) * now.width,
      y: now.top + ((y - spot.top) / spot.height) * now.height,
    }
    if (at.x < 0 || at.y < 0 || at.x >= innerWidth || at.y >= innerHeight) return moved
    // Covered now, by a bar or another control: pressing there would press that.
    const hit = document.elementFromPoint(at.x, at.y)
    if (!hit || !element.contains(hit)) return moved
    return { ok: true, points: [at] }
  }
  type Record = { element: HTMLElement; signature: string; frames: HTMLIFrameElement[] }
  type State = {
    records: Record[]
    /** The ref each element keeps while the page lives, when it was read as an outline. */
    refs?: WeakMap<Element, number>
    /** Frames of other sites, which this page cannot look into. */
    foreign?: { element: HTMLIFrameElement; frames: HTMLIFrameElement[] }[]
    pointer?: { reached: boolean }
  }
  const world = globalThis as typeof globalThis & { __ramuBrowserObservation?: State }
  const old = world.__ramuBrowserObservation
  const refuse = (reason: string): GuestActionResult => ({ ok: false, reason })
  const clean = (text: string | null | undefined, limit = 240) =>
    (text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
  const visibleElement = (element: Element): boolean => {
    if (!element.isConnected) return false
    let cursor: Node | null = element
    while (cursor) {
      if (cursor.nodeType === 1) {
        const current = cursor as Element
        if (
          current.hasAttribute('hidden') ||
          current.hasAttribute('inert') ||
          current.getAttribute('aria-hidden') === 'true'
        )
          return false
        cursor = current.parentElement ?? current.parentNode
      } else if (cursor.nodeType === 11 && 'host' in cursor) {
        cursor = (cursor as ShadowRoot).host
      } else {
        break
      }
    }
    const style = viewOf(element).getComputedStyle(element)
    return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0
  }
  const visible = (element: HTMLElement, frames: HTMLIFrameElement[] = []) =>
    visibleElement(element) && frames.every((frame) => visibleElement(frame))
  const name = (element: HTMLElement) => {
    const root = element.getRootNode?.() as Document | ShadowRoot | undefined
    const ownerDoc = element.ownerDocument ?? document
    const byId = (id: string) =>
      (root && 'getElementById' in root && typeof root.getElementById === 'function'
        ? root.getElementById(id)
        : null) ?? ownerDoc.getElementById(id)
    const labelled = clean(element.getAttribute('aria-labelledby'))
      .split(' ')
      .filter(Boolean)
      .slice(0, 10)
      .map((id) => byId(id)?.textContent ?? '')
      .join(' ')
    const rawLabels =
      'labels' in element && (element as HTMLInputElement).labels ? (element as HTMLInputElement).labels : null
    const labels = rawLabels
      ? Array.from(rawLabels)
          .slice(0, 10)
          .map((label) => label.textContent ?? '')
          .join(' ')
      : ''
    const textFallback = element.innerText || (typeof element.innerText === 'undefined' ? element.textContent : '')
    return clean(
      element.getAttribute('aria-label') ||
        labelled ||
        labels ||
        element.getAttribute('alt') ||
        element.getAttribute('placeholder') ||
        textFallback ||
        element.getAttribute('title'),
    )
  }
  const signature = (element: HTMLElement) =>
    JSON.stringify([
      element.tagName,
      element.getAttribute('role'),
      element.getAttribute('type'),
      element.getAttribute('name'),
      element.getAttribute('href'),
      name(element),
    ])
  const scrollMetrics = (target: Element | null | undefined): ScrollMetrics | undefined => {
    if (!target) return undefined
    return {
      x: Math.round(target.scrollLeft),
      y: Math.round(target.scrollTop),
      maxX: Math.max(0, Math.round(target.scrollWidth - target.clientWidth)),
      maxY: Math.max(0, Math.round(target.scrollHeight - target.clientHeight)),
    }
  }
  const canScrollAxis = (target: Element, dx: number, dy: number) => {
    const style = viewOf(target).getComputedStyle(target)
    const verticalOk =
      dy !== 0 &&
      target.scrollHeight > target.clientHeight + 1 &&
      ['auto', 'scroll', 'overlay'].includes(style.overflowY)
    const horizontalOk =
      dx !== 0 && target.scrollWidth > target.clientWidth + 1 && ['auto', 'scroll', 'overlay'].includes(style.overflowX)
    return verticalOk || horizontalOk
  }
  const hasRoomToScroll = (target: Element, dx: number, dy: number) => {
    if (dy > 0 && target.scrollTop < target.scrollHeight - target.clientHeight - 1) return true
    if (dy < 0 && target.scrollTop > 1) return true
    if (dx > 0 && target.scrollLeft < target.scrollWidth - target.clientWidth - 1) return true
    if (dx < 0 && target.scrollLeft > 1) return true
    return false
  }
  const findScrollableContainers = (dx: number, dy: number): Element[] => {
    const matches: { el: Element; area: number }[] = []
    const root = document.body ?? document.documentElement
    if (!root) return []
    const stack: Node[] = [root]
    let visited = 0
    while (stack.length && visited < 4000) {
      const current = stack.pop()!
      if (current.nodeType === 1) {
        visited++
        const el = current as Element
        if (canScrollAxis(el, dx, dy) && visibleElement(el)) {
          matches.push({ el, area: el.clientWidth * el.clientHeight })
        }
        if (el.shadowRoot) stack.push(el.shadowRoot)
      }
      if ('children' in current) {
        const children = (current as ParentNode).children
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!)
      }
    }
    matches.sort((a, b) => b.area - a.area)
    return matches.map((entry) => entry.el)
  }
  const primaryScrollContainer = (): Element | null => {
    const root = document.scrollingElement ?? document.documentElement ?? document.body
    if (root && (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1)) return root
    const containers = findScrollableContainers(1, 1)
    return containers[0] ?? root ?? null
  }
  const frameOffset = (frames: HTMLIFrameElement[]) => {
    let x = 0
    let y = 0
    for (const frame of frames) {
      const box = frame.getBoundingClientRect()
      const style = viewOf(frame).getComputedStyle(frame)
      const left = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0)
      const top = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0)
      x += box.left + left
      y += box.top + top
    }
    return { x, y }
  }
  const deepElementFromPoint = (doc: Document, x: number, y: number): Element | null => {
    let hit = doc.elementFromPoint(x, y)
    for (let depth = 0; hit?.shadowRoot && depth < 10; depth++) {
      const inner = hit.shadowRoot.elementFromPoint(x, y)
      if (!inner || inner === hit) break
      hit = inner
    }
    return hit
  }
  const hitTestMatches = (element: HTMLElement, hit: Element | null) => {
    if (!hit) return false
    if (hit === element || element.contains(hit)) return true
    if (isTag(hit, 'LABEL') && (hit as HTMLLabelElement).control === element) return true
    return false
  }
  if (operation === 'invalidate') {
    delete world.__ramuBrowserObservation
    return { ok: true }
  }
  if (operation === 'inspect' || operation === 'read') {
    const recordState = operation === 'inspect'
    const state: State = { records: [] }
    const elements: PageSnapshot['elements'] = []
    const text: string[] = []
    let textSize = 0,
      visited = 0,
      truncated = false
    const seenRoots = new Set<Node>()
    const INTERACTIVE =
      'a[href],button,summary,input:not([type="hidden"]),textarea,select,[contenteditable="true"],[contenteditable=""],[role="button"],[role="link"],[role="textbox"],[role="searchbox"],[role="combobox"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],[role="option"],[role="slider"],[role="spinbutton"],[role="treeitem"],[tabindex]:not([tabindex="-1"])'
    const pushText = (line: string) => {
      if (!line) return
      if (textSize < 32000) {
        const part = line.slice(0, 32000 - textSize)
        text.push(part)
        textSize += part.length + 1
        if (part.length < line.length) truncated = true
      } else {
        truncated = true
      }
    }
    // Bound traversal as well as the returned payload. No form values, cookies, storage or hidden DOM are read.
    const walkRoot = (rootNode: Node, frames: HTMLIFrameElement[], depth: number) => {
      if (visited > 10000 || seenRoots.has(rootNode)) return
      seenRoots.add(rootNode)
      const ownerDoc = rootNode.nodeType === 9 ? (rootNode as Document) : (rootNode.ownerDocument ?? document)
      const walker = ownerDoc.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (++visited > 10000) {
          truncated = true
          break
        }
        if (node.nodeType === Node.TEXT_NODE) {
          const parent = node.parentElement
          if (!parent || parent.closest('script,style,noscript,textarea,select,option') || !visibleElement(parent))
            continue
          pushText(clean(node.textContent, 2000))
          continue
        }
        if (node.nodeType !== 1) continue
        const el = node as Element
        if (depth < 10 && el.shadowRoot && visibleElement(el)) {
          walkRoot(el.shadowRoot, frames, depth + 1)
          if (visited > 10000) break
        }
        if (depth < 10 && (isTag(el, 'IFRAME') || isTag(el, 'FRAME')) && visibleElement(el)) {
          let childDoc: Document | null = null
          try {
            childDoc = (el as HTMLIFrameElement).contentDocument
          } catch {
            // Cross-origin frame: fall back to reporting origin below.
          }
          if (childDoc && (childDoc.body || childDoc.documentElement)) {
            walkRoot(childDoc.body ?? childDoc.documentElement, [...frames, el as HTMLIFrameElement], depth + 1)
            if (visited > 10000) break
          } else {
            const rawSrc = el.getAttribute('src')
            if (rawSrc) {
              try {
                const parsed = new URL(rawSrc, location.href)
                if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                  pushText(`[cross-origin iframe: ${parsed.origin}]`)
                }
              } catch {
                // Ignore invalid or non-http iframe src values.
              }
            }
          }
          continue
        }
        if (!isHtmlElement(el) || !visible(el, frames) || !el.matches(INTERACTIVE)) continue
        if (elements.length >= 200) {
          truncated = true
          continue
        }
        const ref = elements.length + 1
        const elementName = name(el)
        if (recordState) state.records.push({ element: el, signature: signature(el), frames })
        const disabled = el.matches(':disabled, [aria-disabled="true"]')
        const ariaChecked = el.getAttribute('aria-checked')
        const checked =
          isTag(el, 'INPUT') &&
          ((el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio')
            ? (el as HTMLInputElement).checked
            : ariaChecked === 'true'
              ? true
              : ariaChecked === 'false'
                ? false
                : undefined
        const selected = el.getAttribute('aria-selected') === 'true' ? true : undefined
        const ariaExpanded = el.getAttribute('aria-expanded')
        const expanded =
          ariaExpanded === 'true'
            ? true
            : ariaExpanded === 'false'
              ? false
              : isTag(el, 'DETAILS')
                ? el.hasAttribute('open')
                : isTag(el, 'SUMMARY') && el.parentElement && isTag(el.parentElement, 'DETAILS')
                  ? el.parentElement.hasAttribute('open')
                  : undefined
        const ariaPressed = el.getAttribute('aria-pressed')
        const pressed = ariaPressed === 'true' ? true : ariaPressed === 'false' ? false : undefined
        const rawPlaceholder =
          isTag(el, 'INPUT') || isTag(el, 'TEXTAREA') ? clean((el as HTMLInputElement).placeholder) : ''
        const placeholder = rawPlaceholder && rawPlaceholder !== elementName ? rawPlaceholder : undefined
        elements.push({
          ref,
          tag: el.tagName.toLowerCase(),
          role: clean(el.getAttribute('role')),
          name: elementName,
          ...(isTag(el, 'INPUT') ? { type: (el as HTMLInputElement).type } : {}),
          ...(isTag(el, 'A') ? { href: (el as HTMLAnchorElement).href.slice(0, 4000) } : {}),
          ...(disabled ? { disabled: true as const } : {}),
          ...(checked !== undefined ? { checked } : {}),
          ...(selected ? { selected } : {}),
          ...(expanded !== undefined ? { expanded } : {}),
          ...(pressed !== undefined ? { pressed } : {}),
          ...(placeholder ? { placeholder } : {}),
          ...(isTag(el, 'SELECT')
            ? {
                options: Array.from((el as HTMLSelectElement).options)
                  .slice(0, 40)
                  .map((option) => ({
                    label: clean(option.label),
                    disabled: option.disabled || !!option.closest('optgroup:disabled'),
                  })),
              }
            : {}),
        })
      }
    }
    const startRoot = document.body ?? document.documentElement
    if (startRoot) walkRoot(startRoot, [], 0)
    if (recordState) world.__ramuBrowserObservation = state
    const scroll = scrollMetrics(primaryScrollContainer())
    return {
      url: location.href.slice(0, 4000),
      title: document.title.slice(0, 500),
      text: text.join('\n').slice(0, 32000),
      elements,
      ...(scroll ? { scroll } : {}),
      truncated,
    }
  }
  type ReadState = State & Required<Pick<State, 'refs' | 'foreign'>>
  if (operation === 'outline' || operation === 'outline-keep') {
    const kept = operation === 'outline-keep' && old?.refs ? (old as ReadState) : undefined
    const state: ReadState = kept ?? { records: [], refs: new WeakMap(), foreign: [] }
    const nodes: OutlineNode[] = []
    const seenRoots = new Set<Node>()
    let visited = 0
    let letters = 0
    let truncated = false
    const CONTROLS =
      'a[href],button,summary,input:not([type="hidden"]),textarea,select,[contenteditable="true"],[contenteditable=""],[role="button"],[role="link"],[role="textbox"],[role="searchbox"],[role="combobox"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="option"],[role="slider"],[role="spinbutton"],[role="treeitem"]'
    const SKIPPED = 'script,style,noscript,template,head,svg,canvas,audio,video,object,embed,datalist'
    const INPUT_ROLES: { [type: string]: string } = {
      checkbox: 'checkbox',
      radio: 'radio',
      button: 'button',
      submit: 'button',
      reset: 'button',
      image: 'button',
      range: 'slider',
      number: 'spinbutton',
      search: 'searchbox',
      password: 'password field',
      file: 'file field',
    }
    const PARTS: { [tag: string]: string } = {
      MAIN: 'main',
      NAV: 'navigation',
      ASIDE: 'complementary',
      ARTICLE: 'article',
      DIALOG: 'dialog',
      UL: 'list',
      OL: 'list',
      MENU: 'list',
      DL: 'list',
      TABLE: 'table',
      FIELDSET: 'group',
    }
    const PART_ROLES = new Set([
      ...'main navigation complementary banner contentinfo region search form article dialog alertdialog alert status list'.split(
        ' ',
      ),
      ...'table grid treegrid tree listbox menu menubar tablist radiogroup toolbar tabpanel group feed'.split(' '),
    ])
    const own = (element: Element) =>
      clean(element.getAttribute('aria-label')) ||
      clean(
        clean(element.getAttribute('aria-labelledby'))
          .split(' ')
          .filter(Boolean)
          .slice(0, 10)
          .map((id) => (element.ownerDocument ?? document).getElementById(id)?.textContent ?? '')
          .join(' '),
      )
    /** The words in an element, without its controls, which stand on lines of their own. */
    const words = (element: Element, limit: number): string => {
      const found: string[] = []
      const collect = (node: Node) => {
        if (node.nodeType === 3) found.push(node.textContent ?? '')
        else if (node.nodeType === 1) {
          const child = node as Element
          if (child.matches(SKIPPED) || child.matches(CONTROLS) || isTag(child, 'IFRAME')) return
          const style = viewOf(child).getComputedStyle(child)
          if (style.display === 'none' || style.visibility === 'hidden' || child.getAttribute('aria-hidden') === 'true')
            return
          if (style.display !== 'inline') found.push(' ')
          child.childNodes.forEach(collect)
          if (style.display !== 'inline') found.push(' ')
        }
      }
      element.childNodes.forEach(collect)
      return clean(found.join(''), limit)
    }
    const refOf = (element: HTMLElement, frames: HTMLIFrameElement[]): number => {
      const record = { element, signature: signature(element), frames }
      const known = state.refs.get(element)
      if (known) state.records[known - 1] = record
      else state.refs.set(element, state.records.push(record))
      return state.refs.get(element)!
    }
    const push = (node: OutlineNode) => {
      const more = (node.name?.length ?? 0) + (node.url?.length ?? 0) + 24
      if (nodes.length >= 6000 || letters + more > 400_000) {
        truncated = true
        return
      }
      letters += more
      nodes.push(node)
    }
    // Words of one paragraph arrive as many text nodes; they become one line.
    let pending = ''
    let pendingDepth = 0
    const flush = () => {
      const text = clean(pending, 2000)
      pending = ''
      // A lone separator between two links says nothing.
      if (/[\p{L}\p{N}]/u.test(text)) push({ depth: pendingDepth, role: 'text', name: text })
    }
    const statesOf = (el: HTMLElement): string[] => {
      const says = (name: string) => el.getAttribute(name)
      const states: string[] = []
      const input = el as HTMLInputElement
      const box = isTag(el, 'INPUT') && (input.type === 'checkbox' || input.type === 'radio')
      const checked = box ? (input.indeterminate ? 'mixed' : String(input.checked)) : says('aria-checked')
      if (checked === 'true') states.push('checked')
      else if (checked === 'mixed') states.push('partly checked')
      else if (checked === 'false') states.push('not checked')
      if (says('aria-pressed') === 'true') states.push('pressed')
      else if (says('aria-pressed') === 'false') states.push('not pressed')
      if (says('aria-selected') === 'true') states.push('selected')
      if (says('aria-current') && says('aria-current') !== 'false') states.push('current')
      const details = isTag(el, 'SUMMARY') && el.parentElement && isTag(el.parentElement, 'DETAILS')
      const expanded = details ? String(el.parentElement!.hasAttribute('open')) : says('aria-expanded')
      if (expanded === 'true') states.push('expanded')
      else if (expanded === 'false') states.push('collapsed')
      if (el.matches(':disabled, [aria-disabled="true"]')) states.push('disabled')
      if ((says('aria-invalid') ?? 'false') !== 'false') states.push('invalid')
      if (el.matches(':required, [aria-required="true"]')) states.push('required')
      if (
        el.matches(
          'input:read-only:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=range]), textarea:read-only',
        ) &&
        !el.matches(':disabled')
      )
        states.push('read-only')
      return states
    }
    const addressOf = (el: HTMLElement): string | undefined => {
      if (!isTag(el, 'A') || !el.hasAttribute('href')) return undefined
      try {
        const url = new URL((el as HTMLAnchorElement).href)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
        const page = el.ownerDocument?.location ?? location
        const address = url.origin === page.origin ? url.pathname + url.search + url.hash : url.href
        return address.length > 120 ? `${address.slice(0, 120)}…` : address
      } catch {
        return undefined
      }
    }
    const control = (el: HTMLElement, depth: number, frames: HTMLIFrameElement[]) => {
      flush()
      const isInput = isTag(el, 'INPUT')
      // A one-time code is the person's to give: neither the field nor a way to reach it is named.
      if (isInput && (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes('one-time-code')) {
        push({ depth, role: 'text', name: 'A one-time code goes here, which only the person gives.' })
        return
      }
      const editable = el.isContentEditable
      const role =
        clean(el.getAttribute('role'), 40).split(' ')[0] ||
        (isTag(el, 'A')
          ? 'link'
          : isTag(el, 'SELECT')
            ? 'select'
            : isInput
              ? (INPUT_ROLES[(el as HTMLInputElement).type] ?? 'textbox')
              : isTag(el, 'TEXTAREA') || editable
                ? 'textbox'
                : 'button')
      // A rich text box names itself, not by what is written in it: that follows as its contents.
      const label = editable ? own(el) : name(el)
      const url = addressOf(el)
      const states = statesOf(el)
      const select = isTag(el, 'SELECT') ? (el as HTMLSelectElement) : null
      push({
        depth,
        role,
        ...(label ? { name: label } : {}),
        ref: refOf(el, frames),
        ...(states.length ? { states } : {}),
        ...(url ? { url } : {}),
        ...(select
          ? {
              options: Array.from(select.options)
                .slice(0, 40)
                .map((option) => clean(option.label, 80) + (option.disabled ? ' (disabled)' : '')),
            }
          : {}),
      })
      // A card that is one large link or button holds more than its name can.
      if (editable || (!isInput && !select && !isTag(el, 'TEXTAREA') && (el.textContent ?? '').length > 480))
        el.childNodes.forEach((child) => walk(child, depth + 1, frames, 0, false))
    }
    const partOf = (el: HTMLElement): string | undefined => {
      const role = clean(el.getAttribute('role'), 40).split(' ')[0]!
      if (role === 'presentation' || role === 'none') return undefined
      if (role) return PART_ROLES.has(role) ? role : undefined
      const tag = el.tagName.toUpperCase()
      if (PARTS[tag]) return PARTS[tag]
      if (tag === 'FORM' || tag === 'SECTION') return own(el) ? (tag === 'FORM' ? 'form' : 'region') : undefined
      if ((tag === 'HEADER' || tag === 'FOOTER') && !el.parentElement?.closest('article,section,main,aside,nav'))
        return tag === 'HEADER' ? 'banner' : 'contentinfo'
      return undefined
    }
    /** `controlsOnly`: the words are already on a line above, as a table row's are. */
    const walk = (node: Node, depth: number, frames: HTMLIFrameElement[], nesting: number, controlsOnly: boolean) => {
      if (truncated) return
      if (++visited > 40_000 || nesting > 200) {
        truncated = true
        return
      }
      if (node.nodeType === 3) {
        if (controlsOnly || !node.textContent) return
        if (!pending.trim()) pendingDepth = depth
        pending += node.textContent
        return
      }
      if (node.nodeType === 11) {
        node.childNodes.forEach((child) => walk(child, depth, frames, nesting + 1, controlsOnly))
        return
      }
      if (node.nodeType !== 1) return
      const el = node as HTMLElement
      if (el.matches(SKIPPED)) {
        const label = el.matches('svg,canvas,video') ? own(el) : ''
        if (label && !controlsOnly && visibleElement(el)) {
          flush()
          push({ depth, role: 'image', name: label })
        }
        return
      }
      if (el.hasAttribute('hidden') || el.hasAttribute('inert') || el.getAttribute('aria-hidden') === 'true') return
      const style = viewOf(el).getComputedStyle(el)
      if (style.display === 'none') return
      const inline = style.display.startsWith('inline') || style.display === 'contents'
      const into = (at: number, only = controlsOnly) => {
        if (el.shadowRoot && !seenRoots.has(el.shadowRoot)) {
          seenRoots.add(el.shadowRoot)
          walk(el.shadowRoot, at, frames, nesting + 1, only)
        }
        // What a component shows of its children stands where its slot is.
        const children = isTag(el, 'SLOT') ? (el as HTMLSlotElement).assignedNodes() : []
        if (children.length) children.forEach((child) => walk(child, at, frames, nesting + 1, only))
        else if (!el.shadowRoot) el.childNodes.forEach((child) => walk(child, at, frames, nesting + 1, only))
      }
      if (style.visibility === 'hidden' || (style.display !== 'contents' && !el.getClientRects().length)) {
        // Its children may show themselves again.
        el.childNodes.forEach((child) => child.nodeType === 1 && walk(child, depth, frames, nesting + 1, controlsOnly))
        return
      }
      if (isTag(el, 'BR')) {
        pending += ' '
        return
      }
      if (isTag(el, 'IFRAME') || isTag(el, 'FRAME')) {
        const frame = el as HTMLIFrameElement
        let inner: Document | null = null
        try {
          inner = frame.contentDocument
        } catch {
          // Another site's: read in its own page.
        }
        const box = el.getBoundingClientRect()
        const label = clean(el.getAttribute('title')) || own(el)
        flush()
        if (inner?.body) {
          const at = nodes.length
          push({ depth, role: 'frame', ...(label ? { name: label } : {}) })
          inner.body.childNodes.forEach((child) => walk(child, depth + 1, [...frames, frame], nesting + 1, false))
          flush()
          if (nodes.length === at + 1) nodes.pop()
        } else if (box.width >= 24 && box.height >= 16) {
          let index = state.foreign.findIndex((entry) => entry.element === frame)
          if (index < 0) index = state.foreign.push({ element: frame, frames }) - 1
          let site = ''
          try {
            const address = new URL(frame.getAttribute('src') ?? '', location.href)
            if (address.protocol === 'https:' || address.protocol === 'http:') site = address.origin
          } catch {
            // No address of its own.
          }
          push({
            depth,
            role: 'frame',
            ...(label ? { name: label } : {}),
            ref: refOf(el, frames),
            states: ['another site'],
            ...(site ? { url: site } : {}),
            frame: index,
          } as OutlineNode)
        }
        return
      }
      if (el.matches(CONTROLS)) {
        control(el, depth, frames)
        return
      }
      // The name of the table or group it is in.
      if (isTag(el, 'CAPTION') || isTag(el, 'LEGEND')) return
      // A label's words are the name of its control.
      if (isTag(el, 'LABEL') && (el as HTMLLabelElement).control) {
        flush()
        into(depth, true)
        return
      }
      if (isTag(el, 'IMG')) {
        const alt = clean(el.getAttribute('alt'))
        if (alt && !controlsOnly) {
          flush()
          push({ depth, role: 'image', name: alt })
        }
        return
      }
      const heading = /^H([1-6])$/.exec(el.tagName.toUpperCase())?.[1]
      if (heading || el.getAttribute('role') === 'heading') {
        flush()
        const text = clean(el.innerText ?? el.textContent)
        if (text)
          push({
            depth,
            role: `heading ${heading ?? (Number(el.getAttribute('aria-level')) || 2)}`,
            name: text,
            ref: refOf(el, frames),
          })
        into(depth + 1, true)
        flush()
        return
      }
      if (isTag(el, 'TR') || el.getAttribute('role') === 'row') {
        flush()
        const cells = Array.from(
          el.querySelectorAll('th,td,[role="cell"],[role="gridcell"],[role="columnheader"],[role="rowheader"]'),
        )
          .filter((cell) => cell.closest('tr,[role="row"]') === el)
          .slice(0, 40)
          .map((cell) => words(cell, 200))
        const at = nodes.length
        const text = cells.join(' | ').replace(/^[|\s]+|[|\s]+$/g, '')
        push({
          depth,
          role: el.querySelector('th,[role="columnheader"]') && !el.querySelector('td') ? 'header row' : 'row',
          ...(text ? { name: text } : {}),
        })
        into(depth + 1, true)
        flush()
        if (nodes.length === at + 1 && !nodes[at]!.name) nodes.pop()
        return
      }
      const part = partOf(el)
      const entry = isTag(el, 'LI') || el.getAttribute('role') === 'listitem'
      if (part || entry) {
        flush()
        const at = nodes.length
        const dialog = part === 'dialog' || part === 'alertdialog'
        const states = part ? statesOf(el) : []
        if (dialog && (el.getAttribute('aria-modal') === 'true' || el.matches(':modal'))) states.push('modal')
        const caption =
          part === 'table' ? el.querySelector('caption') : part === 'group' ? el.querySelector('legend') : null
        const label = own(el) || clean(caption?.textContent)
        const ref = part ? refOf(el, frames) : undefined
        push({
          depth,
          role: part ?? 'item',
          ...(label ? { name: label } : {}),
          ...(ref ? { ref } : {}),
          ...(states.length ? { states } : {}),
        })
        const pushed = nodes.length > at
        into(depth + 1)
        flush()
        const inside = nodes.length - at - 1
        // Nothing in it, or an item that is one line: the part itself says nothing.
        if (pushed && (!inside || (entry && inside === 1) || (part === 'group' && !label))) {
          if (inside || !label) nodes.splice(at, 1)
          for (let index = at; index < nodes.length && inside; index++) nodes[index]!.depth--
        }
        return
      }
      // A click handler on a plain element shows only as a place the keyboard can reach.
      const reachable = el.matches('[tabindex]:not([tabindex="-1"])') && isHtmlElement(el)
      if (reachable && !canScrollAxis(el, 1, 1)) {
        flush()
        push({ depth, role: 'clickable', ...(own(el) ? { name: own(el) } : {}), ref: refOf(el, frames) })
        into(depth + 1, false)
        flush()
        return
      }
      if (!inline) flush()
      into(depth)
      if (!inline) flush()
    }
    const startRoot = document.body ?? document.documentElement
    if (startRoot) walk(startRoot, 0, [], 0, false)
    flush()
    world.__ramuBrowserObservation = state
    const scroll = scrollMetrics(primaryScrollContainer())
    return {
      url: location.href.slice(0, 4000),
      title: document.title.slice(0, 500),
      text: '',
      elements: [],
      nodes,
      ...(kept ? { kept: true as const } : {}),
      ...(scroll ? { scroll } : {}),
      truncated,
    }
  }
  if (operation === 'pointer') {
    // Whether the pointer has reached this frame since it was last asked. Only that it moved is kept.
    const reached = !!old?.pointer?.reached
    const pointer = { reached: false }
    if (old) old.pointer = pointer
    addEventListener('mousemove', () => (pointer.reached = true), { capture: true, once: true, passive: true })
    return { ok: reached }
  }
  if (operation === 'frame') {
    // Where a frame of another site stands in this page, so what its own page measured can be placed here.
    const at = action as unknown as { index: number; x?: number; y?: number }
    const entry = old?.foreign?.[at.index]
    if (!entry || !visible(entry.element, entry.frames))
      return refuse('That frame is no longer visible. Read the page again.')
    const chain = [...entry.frames, entry.element]
    const before = frameOffset(chain)
    for (const frame of chain) frame.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    let offset = frameOffset(chain)
    if (at.x !== undefined && at.y !== undefined) {
      // A frame taller than the window: bring the point itself into view.
      const outside = (value: number, limit: number) => (value < 0 || value >= limit ? value - limit / 2 : 0)
      const dx = outside(offset.x + at.x, innerWidth)
      const dy = outside(offset.y + at.y, innerHeight)
      if (dx || dy) {
        window.scrollBy({ left: dx, top: dy, behavior: 'instant' })
        offset = frameOffset(chain)
      }
      const outer = frameOffset(entry.frames)
      const hit = deepElementFromPoint(
        entry.element.ownerDocument ?? document,
        offset.x + at.x - outer.x,
        offset.y + at.y - outer.y,
      )
      if (hit !== entry.element) return refuse('Another element covers this target. Read the page again.')
    }
    return {
      ok: true,
      points: [offset],
      view: { width: innerWidth, height: innerHeight },
      ...(before.x !== offset.x || before.y !== offset.y ? { moved: true as const } : {}),
    }
  }
  if (!action || action.kind === 'spot') return refuse('No browser action was given.')
  if (action.kind === 'scroll' && action.ref === undefined) {
    const dx = Math.max(-2000, Math.min(2000, Number(action.x) || 0))
    const dy = Math.max(-2000, Math.min(2000, Number(action.y) || 0))
    const root = document.scrollingElement ?? document.documentElement ?? document.body
    const beforeX = root?.scrollLeft ?? window.scrollX
    const beforeY = root?.scrollTop ?? window.scrollY
    window.scrollBy({ left: dx, top: dy, behavior: 'instant' })
    const afterX = root?.scrollLeft ?? window.scrollX
    const afterY = root?.scrollTop ?? window.scrollY
    if (afterX !== beforeX || afterY !== beforeY || (dx === 0 && dy === 0)) {
      const scroll = scrollMetrics(root)
      return { ok: true, ...(scroll ? { scroll } : {}) }
    }
    const containers = findScrollableContainers(dx, dy)
    const target = containers.find((el) => hasRoomToScroll(el, dx, dy)) ?? containers[0]
    if (target) {
      const prevLeft = target.scrollLeft
      const prevTop = target.scrollTop
      target.scrollBy({ left: dx, top: dy, behavior: 'instant' })
      if (target.scrollLeft !== prevLeft || target.scrollTop !== prevTop) {
        const scroll = scrollMetrics(target)
        return { ok: true, ...(scroll ? { scroll } : {}) }
      }
    }
    const scroll = scrollMetrics(target ?? root)
    return {
      ok: true,
      wheel: {
        x: Math.max(1, Math.round((window.innerWidth || 1024) / 2)),
        y: Math.max(1, Math.round((window.innerHeight || 768) / 2)),
        deltaX: dx,
        deltaY: dy,
      },
      ...(scroll ? { scroll } : {}),
    }
  }
  if (action.kind === 'press' && action.ref === undefined) {
    const active = deepActiveElement()
    if (active && isTag(active, 'INPUT')) {
      const input = active as HTMLInputElement
      if (input.type === 'password' || input.type === 'file')
        return refuse('Use human control for password or file fields.')
    }
    return { ok: true }
  }
  // A point from a screenshot, already a fraction of the viewport: the runtime checked the screenshot is current.
  if (action.kind === 'click' && action.ref === undefined)
    return {
      ok: true,
      points: [{ x: action.x * innerWidth, y: action.y * innerHeight }],
      aim: { x: action.x, y: action.y, press: true },
    }
  if (!old) return refuse('The page changed. Take a new snapshot first.')
  if (action.ref === undefined) return refuse('An element reference is required for this action.')
  const record = old.records[action.ref - 1]
  if (!record || !visible(record.element, record.frames) || signature(record.element) !== record.signature)
    return refuse('That element changed or is no longer visible. Take a new snapshot first.')
  const element = record.element
  if (element.matches(':disabled, [aria-disabled="true"]')) return refuse('That element is disabled.')
  for (const frame of record.frames) frame.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  element.scrollIntoView({
    block: action.kind === 'scroll' ? 'nearest' : 'center',
    inline: 'nearest',
    behavior: 'instant',
  })
  const rect = element.getBoundingClientRect()
  const offset = frameOffset(record.frames)
  const hit = deepElementFromPoint(element.ownerDocument ?? document, rect.x + rect.width / 2, rect.y + rect.height / 2)
  if (!hitTestMatches(element, hit)) return refuse('Another element covers this target. Take a new snapshot first.')
  if (signature(element) !== record.signature)
    return refuse('The page changed while locating the target. Take a new snapshot first.')
  const center = (box: DOMRect, off: { x: number; y: number }) => ({
    x: off.x + box.x + box.width / 2,
    y: off.y + box.y + box.height / 2,
  })
  const share = (point: { x: number; y: number }) => ({ x: point.x / innerWidth, y: point.y / innerHeight })
  const aim = share(center(rect, offset))
  if (action.kind === 'upload') {
    if (
      !isTag(element, 'INPUT') ||
      (element as HTMLInputElement).type !== 'file' ||
      (element as HTMLInputElement).webkitdirectory
    )
      return refuse('Choose a normal file upload input from a fresh snapshot.')
    if (action.data.length > 11184812 || !action.name || action.name.length > 255)
      return refuse('That upload is too large or has an invalid name.')
    const binary = atob(action.data)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const input = element as HTMLInputElement
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], action.name))
    input.files = transfer.files
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return { ok: true }
  }
  if (isTag(element, 'INPUT') && (element as HTMLInputElement).type === 'file')
    return refuse('File selection requires an explicit upload handle or human control.')
  if (action.kind === 'scroll') {
    const dx = Math.max(-2000, Math.min(2000, Number(action.x) || 0))
    const dy = Math.max(-2000, Math.min(2000, Number(action.y) || 0))
    let target: Element = element
    if (!canScrollAxis(element, dx, dy)) {
      let parent = element.parentElement
      while (parent) {
        if (canScrollAxis(parent, dx, dy) && visibleElement(parent)) {
          target = parent
          break
        }
        parent = parent.parentElement
      }
    }
    const prevLeft = target.scrollLeft
    const prevTop = target.scrollTop
    target.scrollBy({ left: dx, top: dy, behavior: 'instant' })
    const scroll = scrollMetrics(target)
    if (target.scrollLeft !== prevLeft || target.scrollTop !== prevTop || (dx === 0 && dy === 0))
      return { ok: true, aim, ...(scroll ? { scroll } : {}) }
    return {
      ok: true,
      aim,
      wheel: {
        x: Math.round(offset.x + rect.x + rect.width / 2),
        y: Math.round(offset.y + rect.y + rect.height / 2),
        deltaX: dx,
        deltaY: dy,
      },
      ...(scroll ? { scroll } : {}),
    }
  }
  if (action.kind === 'select') {
    if (!isTag(element, 'SELECT'))
      return refuse('This target is not a native select control. Use its visible buttons or human control.')
    const select = element as HTMLSelectElement
    if (action.labels.length > 20 || (!select.multiple && action.labels.length !== 1))
      return refuse('Choose one option for a single-select control.')
    const choices: HTMLOptionElement[] = []
    for (const label of action.labels) {
      const matches = Array.from(select.options).filter((option) => clean(option.label) === label)
      if (matches.length !== 1 || matches[0]!.disabled || matches[0]!.closest('optgroup:disabled'))
        return refuse('An option is missing, ambiguous or disabled. Take a new snapshot first.')
      choices.push(matches[0]!)
    }
    for (const option of Array.from(select.options)) option.selected = choices.includes(option)
    select.dispatchEvent(new Event('input', { bubbles: true }))
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return { ok: true, aim }
  }
  if (action.kind === 'press') {
    if (isTag(element, 'INPUT') && (element as HTMLInputElement).type === 'password')
      return refuse('Use human control for password fields.')
    element.focus()
    if (!element.isConnected || !visible(element, record.frames) || signature(element) !== record.signature)
      return refuse('The target changed while focusing. Take a new snapshot first.')
    // Main dispatches the fixed named key through Chromium after this snapshot-bound focus check.
    return { ok: true, aim }
  }
  if (action.kind === 'click' || action.kind === 'hover' || action.kind === 'drag') {
    // Pointer input is real Chromium input sent by main at these viewport points, after the checks above.
    if (action.kind !== 'drag')
      return {
        ok: true,
        points: [center(rect, offset)],
        aim: action.kind === 'click' ? { ...aim, press: true } : aim,
      }
    const destination = old.records[action.toRef - 1]
    if (
      !destination ||
      !visible(destination.element, destination.frames) ||
      signature(destination.element) !== destination.signature
    )
      return refuse('The drop target changed or is no longer visible. Take a new snapshot first.')
    for (const frame of destination.frames)
      frame.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    destination.element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const from = element.getBoundingClientRect()
    const to = destination.element.getBoundingClientRect()
    const toOffset = frameOffset(destination.frames)
    const inside = (box: DOMRect, off: { x: number; y: number }) =>
      off.y + box.bottom > 0 && off.x + box.right > 0 && off.y + box.top < innerHeight && off.x + box.left < innerWidth
    if (!inside(from, offset) || !inside(to, toOffset))
      return refuse('The two elements are too far apart to drag in one view.')
    const points = [center(from, offset), center(to, toOffset)] as const
    return { ok: true, points: [...points], aim: { ...share(points[1]), from: share(points[0]), press: true } }
  }
  if (action.text.length > 20000) return refuse('Text is too long.')
  const isInput = isTag(element, 'INPUT')
  const isTextarea = isTag(element, 'TEXTAREA')
  const isEditable = element.isContentEditable === true
  if (isInput && (element as HTMLInputElement).type === 'password')
    return refuse('Use human control for password fields.')
  if (!(isInput || isTextarea || isEditable))
    return refuse('Typing is supported in input, textarea and rich-text fields. Use human control for this editor.')
  if (
    (isInput || isTextarea) &&
    ((element as HTMLInputElement).readOnly ||
      (isInput &&
        !['text', 'search', 'email', 'url', 'tel', 'number', 'date', 'time'].includes(
          (element as HTMLInputElement).type,
        )))
  )
    return refuse('This field cannot accept plain text through the browser tool. Use human control.')
  element.focus()
  if (
    signature(element) !== record.signature ||
    !element.isConnected ||
    !visible(element, record.frames) ||
    ((isInput || isTextarea) && ((element as HTMLInputElement).readOnly || (element as HTMLInputElement).disabled))
  )
    return refuse('The field changed while receiving focus. Take a new snapshot first.')
  if (isEditable) {
    if (action.clear !== false) {
      const ownerDoc = element.ownerDocument ?? document
      const selection = ownerDoc.getSelection()
      if (selection) {
        const range = ownerDoc.createRange()
        range.selectNodeContents(element)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }
    return { ok: true, insertText: action.text, aim }
  }
  const inputEl = element as HTMLInputElement | HTMLTextAreaElement
  const nextValue = action.clear === false ? `${inputEl.value}${action.text}` : action.text
  const win = viewOf(element)
  const prototype = isTextarea
    ? (win.HTMLTextAreaElement?.prototype ?? HTMLTextAreaElement.prototype)
    : (win.HTMLInputElement?.prototype ?? HTMLInputElement.prototype)
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(inputEl, nextValue)
  const InputEv = win.InputEvent ?? InputEvent
  try {
    inputEl.dispatchEvent(new InputEv('input', { bubbles: true, inputType: 'insertText', data: action.text }))
  } catch {
    inputEl.dispatchEvent(new Event('input', { bubbles: true }))
  }
  inputEl.dispatchEvent(new Event('change', { bubbles: true }))
  if (action.submit && element.isConnected) {
    if (!inputEl.form)
      return refuse('Text was inserted, but this field has no form to submit. Inspect the result before continuing.')
    inputEl.form.requestSubmit()
  }
  return { ok: true, aim }
}

/** Isolated-world code is fixed application code plus JSON data; no general-purpose evaluate endpoint exists. */
export function browserGuestScript(
  operation: GuestOperation,
  action?: PageAction | GuestFrameQuery | GuestSpot,
): string {
  return `(${guestOperation.toString()})(${JSON.stringify(operation)}, ${JSON.stringify(action)})`
}
