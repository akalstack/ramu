/// <reference lib="dom" />
import type { PointerAim } from './agentPointer'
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
}

/** Runs only in the guest's isolated world. Never interpolates page text or caller-supplied JavaScript. */
function guestOperation(
  operation: 'inspect' | 'read' | 'act' | 'invalidate' | 'focus',
  action?: PageAction,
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
  if (operation === 'focus') {
    // Follow focus into open shadow roots and same-origin frames; report only the kind of field, never its value.
    const element = deepActiveElement()
    if (!element) return { editable: false }
    // Focus left in a frame this page cannot look into (a sign-in or payment widget from another site) is almost
    // always in one of its fields: raise a plain keyboard rather than none.
    if (isTag(element, 'IFRAME') || isTag(element, 'FRAME')) return { editable: true, kind: 'text' }
    const html = element as HTMLElement
    // Keep the focused field in view, as a phone browser does when its keyboard opens.
    html.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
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
  type Record = { element: HTMLElement; signature: string; frames: HTMLIFrameElement[] }
  type State = { records: Record[] }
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
  if (!action) return refuse('No browser action was given.')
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
  operation: 'inspect' | 'read' | 'act' | 'invalidate' | 'focus',
  action?: PageAction,
): string {
  return `(${guestOperation.toString()})(${JSON.stringify(operation)}, ${JSON.stringify(action)})`
}
