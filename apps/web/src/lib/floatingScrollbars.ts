import { dragScroll, thumbGeometry, type ScrollAxis } from './scrollThumb'

type Axis = 'x' | 'y'
const AXES: readonly Axis[] = ['x', 'y']
/** Thickness of the strip a thumb sits in and the gap around it, as OverlayScrollArea draws its own. */
const BAR_PX = { x: 7, y: 9 }
const PAD_PX = 2
/** How long a bar stays after the last scroll or pointer movement over its container. */
export const BAR_IDLE_MS = 1500
/** A scroll counts as the person's own when it follows their input inside the container this closely. */
const INPUT_WINDOW_MS = 1000
/** How often a resting pointer is hit-tested again, since content can change under it. */
const HOVER_RECHECK_MS = 200
/** Monaco and xterm draw their own scrollbars, shown while they carry `BARS`. */
const SELF_DRAWN = '.monaco-editor, .xterm'
/** The attribute on a container that draws its own bar (OverlayScrollArea, Monaco, xterm) while that bar shows. */
const BARS = 'data-bars'
const VIEWPORT = 'scroll-area-viewport'
/** The bars of such containers, which keep themselves shown while the pointer is on them. */
const OWN_BAR =
  "[data-slot='scroll-area-scrollbar'], .monaco-scrollable-element > .scrollbar, .xterm-scrollable-element > .scrollbar"
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'])
const NO_BAR_CLASSES = ['no-scrollbar', 'scrollbar-none', '[scrollbar-width:none]']

interface Slot {
  thumb: HTMLDivElement
  hover: HTMLElement | null
  scrolled: HTMLElement | null
  scrolledUntil: number
  /** The container the thumb is placed on, with the ancestors that clip it. */
  shown: HTMLElement | null
  clippers: HTMLElement[]
  style: string
}

interface Drag {
  axis: Axis
  el: HTMLElement
  pointerId: number
  start: number
  current: number
  scroll: number
}

function optsOut(el: HTMLElement): boolean {
  return el instanceof HTMLInputElement || NO_BAR_CLASSES.some((name) => el.classList.contains(name))
}

function scrollable(el: HTMLElement, axis: Axis): boolean {
  const overflowing = axis === 'y' ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth
  if (!overflowing || optsOut(el)) return false
  const style = getComputedStyle(el)
  const overflow = axis === 'y' ? style.overflowY : style.overflowX
  return overflow === 'auto' || overflow === 'scroll'
}

function findScroller(start: Element, axis: Axis): HTMLElement | null {
  const widget = start.closest(SELF_DRAWN)
  for (let node = widget ? widget.parentElement : start; node && node !== document.body; node = node.parentElement)
    if (node instanceof HTMLElement && scrollable(node, axis)) return node
  return null
}

/** The ancestors whose overflow clips `el`: a positioned element is clipped only from its containing block up. */
function clippersOf(el: HTMLElement): HTMLElement[] {
  const clippers: HTMLElement[] = []
  let position = getComputedStyle(el).position
  for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    if (position === 'fixed') break
    const style = getComputedStyle(node)
    if (position === 'absolute' && style.position === 'static') continue
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') clippers.push(node)
    position = style.position
  }
  return clippers
}

/**
 * Where a vertical track starts and how much of the container's foot it leaves free: it runs between what floats over
 * the two ends. A conversation names both (`--scrollbar-head`, `--scrollbar-foot`: its title or find bar, its message
 * box); any other container starts below what its scroll padding clears and runs to its end.
 */
function trackEnds(el: HTMLElement, axis: Axis): { start: number; end: number } {
  if (axis === 'x') return { start: PAD_PX, end: PAD_PX }
  const style = getComputedStyle(el)
  const length = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
  return {
    start: PAD_PX + (length('--scrollbar-head') || parseFloat(style.scrollPaddingTop) || 0),
    end: PAD_PX + length('--scrollbar-foot'),
  }
}

export function axisOf(el: HTMLElement, axis: Axis): ScrollAxis {
  const clientSize = axis === 'y' ? el.clientHeight : el.clientWidth
  const { start, end } = trackEnds(el, axis)
  return {
    scroll: Math.abs(axis === 'y' ? el.scrollTop : el.scrollLeft),
    scrollSize: axis === 'y' ? el.scrollHeight : el.scrollWidth,
    clientSize,
    trackSize: clientSize - start - end,
  }
}

/**
 * What is seen at a point, topmost first. The divider between two panes is a line: the wider strip around it that takes
 * a press shows nothing, and it lies over the scrollbar of the pane beside it.
 */
export const elementsShownAt = (x: number, y: number) =>
  document.elementsFromPoint(x, y).filter((hit) => {
    if (hit.getAttribute('role') !== 'separator') return true
    const { left, right, top, bottom } = hit.getBoundingClientRect()
    return x >= left && x <= right && y >= top && y <= bottom
  })

/**
 * Tells a container that a thumb, which sits outside it, is about to scroll it, as the wheel that would do the same: the
 * transcript follows its end until the reader's hand says otherwise, not wherever the scroll happens to land.
 */
const tellTurned = (el: HTMLElement | null, wheel: WheelEventInit) =>
  el?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: wheel.deltaX, deltaY: wheel.deltaY }))

/**
 * Whether a container is covered where its thumb would show: the topmost of `hits` (what is at that point, topmost
 * first), leaving out the thumbs' own layer, belongs to something other than the container.
 */
/** How often a thumb shown for a resting pointer checks that its container has not moved or resized. */
const HOVER_REFRESH_MS = 250

export function coveredBy(
  el: Pick<Node, 'contains'>,
  hits: readonly Element[],
  layer: Pick<Node, 'contains'>,
): boolean {
  const top = hits.find((hit) => !layer.contains(hit))
  return !!top && !el.contains(top)
}

/** A container that draws its own bar: the element that carries `BARS`, or null when the floating thumb is its bar. */
const ownBarOf = (el: HTMLElement) => (el.dataset.slot === VIEWPORT ? el.parentElement : null)

/** Whether a key press asks to scroll what has the focus; a key that types or moves a caret does not. */
function scrollsBy({ key, target }: KeyboardEvent): boolean {
  const writing =
    target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, [role="textbox"]'))
  if (writing) return key === 'PageUp' || key === 'PageDown'
  return key === ' ' || SCROLL_KEYS.has(key)
}

/** The app keeps its bars on where the system says to always show them (the desktop app reads that and says so here). */
const barsAlwaysOn = () => document.documentElement.dataset.scrollbars === 'always'

let refresh = () => {}
/** Places the bars again after what floats over a container changed size, in the next frame. */
export const refreshScrollbars = () => refresh()

/**
 * Shows and hides every scrollbar in the window, and draws the one of each natively scrolling element: a thin thumb per
 * axis that floats over the container, taking no layout width (native bars are hidden in styles.css). A bar shows while
 * the person scrolls or moves the pointer over its container and goes `BAR_IDLE_MS` later, unless the pointer is on the
 * bar. Containers that draw their own bar are told with an attribute, never through React.
 */
export function installFloatingScrollbars(): void {
  // Outside <body>, so a modal dialog that marks the rest of the body inert leaves the thumbs usable.
  const layer = document.createElement('div')
  layer.className = 'floating-scrollbars'
  layer.setAttribute('aria-hidden', 'true')
  const slot = (axis: Axis): Slot => {
    const thumb = document.createElement('div')
    thumb.className = 'floating-scrollbar'
    thumb.dataset.axis = axis
    layer.append(thumb)
    return { thumb, hover: null, scrolled: null, scrolledUntil: 0, shown: null, clippers: [], style: '' }
  }
  const slots: Record<Axis, Slot> = { x: slot('x'), y: slot('y') }
  document.documentElement.append(layer)

  let frame = 0
  let settle: ReturnType<typeof setTimeout> | undefined
  let drag: Drag | null = null
  let pointer: { x: number; y: number; target: EventTarget | null; moved: boolean } | null = null
  let movedAt = -Infinity
  let hoverHit: Element | null = null
  /** The bar under the pointer: a floating thumb's axis, or the bar a container draws itself. */
  let onBar: Axis | Element | null = null
  /** The container whose own bar is pressed. */
  let held: Element | null = null
  /** The editor or terminal under the pointer, and the one last scrolled: neither scrolls as an element. */
  let hoverWidget: Element | null = null
  let turnedWidget: { el: Element; until: number } | null = null
  let marked = new Set<Element>()
  let hoverCheckedAt = 0
  let lastInput: { at: number; target: EventTarget | null; key: boolean } | null = null
  let visible = false
  const scrolledElements = new Set<HTMLElement>()

  const schedule = () => {
    frame ||= requestAnimationFrame(update)
  }

  refresh = () => {
    if (visible) schedule()
  }

  /** The app scrolling on its own (a transcript following new output) must not flash a thumb. */
  const scrolledByPerson = (el: HTMLElement, now: number) => {
    if (drag?.el === el) return true
    if (!lastInput || now - lastInput.at >= INPUT_WINDOW_MS || !(lastInput.target instanceof Node)) return false
    // A key pressed with the focus on nothing in particular scrolls a container inside what has it.
    return (ownBarOf(el) ?? el).contains(lastInput.target) || (lastInput.key && lastInput.target.contains(el))
  }

  const forgetHover = () => {
    hoverHit = null
    hoverWidget = null
    onBar = null
    for (const axis of AXES) slots[axis].hover = null
  }

  const resolveHover = (now: number) => {
    if (!pointer) return forgetHover()
    const recheck = now - hoverCheckedAt >= HOVER_RECHECK_MS
    if (!pointer.moved && !recheck) return
    const hit = pointer.moved && !recheck ? pointer.target : document.elementFromPoint(pointer.x, pointer.y)
    pointer.moved = false
    if (recheck) hoverCheckedAt = now
    // Over a thumb the pointer still belongs to the container that thumb scrolls.
    if (hit instanceof Node && layer.contains(hit)) {
      onBar = thumbAxis(hit)
      return
    }
    const element = hit instanceof Element ? hit : null
    if (element !== hoverHit || recheck) {
      hoverHit = element
      hoverWidget = element?.closest(SELF_DRAWN) ?? null
      onBar = element?.closest(OWN_BAR) ?? null
      // A scroll area's bar stands beside what it scrolls, not inside it.
      const viewport =
        onBar && !hoverWidget ? onBar.parentElement?.querySelector(`:scope > [data-slot='${VIEWPORT}']`) : null
      const from = viewport ?? element
      for (const axis of AXES) slots[axis].hover = from ? findScroller(from, axis) : null
    }
    if (now - movedAt >= BAR_IDLE_MS && !onBar && !barsAlwaysOn()) forgetHover()
  }

  const coveredAt = (el: HTMLElement, x: number, y: number) => coveredBy(el, elementsShownAt(x, y), layer)

  const place = (axis: Axis, el: HTMLElement): boolean => {
    const state = slots[axis]
    const vertical = axis === 'y'
    const thumb = el.isConnected ? thumbGeometry(axisOf(el, axis)) : null
    if (!thumb) return false
    if (state.shown !== el) {
      state.shown = el
      state.clippers = clippersOf(el)
    }
    const rect = el.getBoundingClientRect()
    const left = rect.left + el.clientLeft
    const top = rect.top + el.clientTop
    const box = vertical
      ? {
          left: left + el.clientWidth - BAR_PX.y,
          top: top + trackEnds(el, axis).start + thumb.offset,
          width: BAR_PX.y,
          height: thumb.size,
        }
      : {
          left: left + PAD_PX + thumb.offset,
          top: top + el.clientHeight - BAR_PX.x,
          width: thumb.size,
          height: BAR_PX.x,
        }
    const clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    for (const clipper of state.clippers) {
      const outer = clipper.getBoundingClientRect()
      clip.left = Math.max(clip.left, outer.left + clipper.clientLeft)
      clip.top = Math.max(clip.top, outer.top + clipper.clientTop)
      clip.right = Math.min(clip.right, outer.left + clipper.clientLeft + clipper.clientWidth)
      clip.bottom = Math.min(clip.bottom, outer.top + clipper.clientTop + clipper.clientHeight)
    }
    const inset = [
      Math.max(0, clip.top - box.top),
      Math.max(0, box.left + box.width - clip.right),
      Math.max(0, box.top + box.height - clip.bottom),
      Math.max(0, clip.left - box.left),
    ].map(Math.ceil) as [number, number, number, number]
    if (inset[0] + inset[2] >= box.height || inset[1] + inset[3] >= box.width) return false
    // The thumbs float above every layer so a scrolling menu or dialog shows its own; a container something else
    // covers (a menu or dialog open over the sidebar) does not draw its thumb on top of that.
    // Its ends and middle, so a thumb a menu only partly covers is hidden too, not drawn over the menu's edge.
    const x = box.left + box.width / 2,
      y = box.top + box.height / 2
    const ends = vertical
      ? [
          [x, box.top + 2],
          [x, y],
          [x, box.top + box.height - 2],
        ]
      : [
          [box.left + 2, y],
          [x, y],
          [box.left + box.width - 2, y],
        ]
    if (ends.some(([px, py]) => coveredAt(el, px!, py!))) return false
    const style =
      `transform:translate(${Math.round(box.left)}px,${Math.round(box.top)}px);` +
      `width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;` +
      (inset.some(Boolean) ? `clip-path:inset(${inset.map((px) => `${px}px`).join(' ')})` : '')
    if (style !== state.style) {
      state.style = style
      state.thumb.style.cssText = style
    }
    return true
  }

  function update() {
    frame = 0
    const now = performance.now()
    if (drag) {
      const to = dragScroll({ ...axisOf(drag.el, drag.axis), scroll: drag.scroll }, drag.current - drag.start)
      drag.el.scrollTo({ [drag.axis === 'y' ? 'top' : 'left']: to, behavior: 'instant' })
    }
    for (const el of scrolledElements) {
      if (!scrolledByPerson(el, now)) continue
      for (const axis of AXES) {
        if (!scrollable(el, axis)) continue
        slots[axis].scrolled = el
        slots[axis].scrolledUntil = now + BAR_IDLE_MS
      }
    }
    scrolledElements.clear()
    resolveHover(now)
    if (turnedWidget && now >= turnedWidget.until) turnedWidget = null
    const own = new Set<Element>([held, hoverWidget, turnedWidget?.el].filter((el) => !!el) as Element[])
    visible = own.size > 0
    for (const axis of AXES) {
      const state = slots[axis]
      if (state.scrolled && now >= state.scrolledUntil) state.scrolled = null
      const candidates = [
        drag?.axis === axis ? drag.el : null,
        onBar === axis ? state.shown : null,
        state.scrolled,
        state.hover,
      ]
      const el = candidates.find((el) => el !== null && (ownBarOf(el) ? el.isConnected : place(axis, el)))
      const area = el ? ownBarOf(el) : null
      if (area) own.add(area)
      // A hidden thumb keeps its place while it fades.
      state.thumb.toggleAttribute('data-visible', !!el && !area)
      if (!el || area) state.shown = null
      visible ||= !!el
    }
    for (const el of marked) if (!own.has(el)) el.removeAttribute(BARS)
    for (const el of own) if (!marked.has(el)) el.setAttribute(BARS, '')
    marked = own
    // Every frame only while a thumb is dragged. One that rests follows pointer moves and scrolls, and a slow check
    // catches a container that resized or moved without one and ends what is over: a frame loop there would keep the
    // window busy for as long as the pointer sat over a bar.
    clearTimeout(settle)
    if (drag) schedule()
    else if (visible) {
      const ends = [movedAt + BAR_IDLE_MS, slots.x.scrolledUntil, slots.y.scrolledUntil, turnedWidget?.until ?? 0]
      settle = setTimeout(schedule, Math.min(HOVER_REFRESH_MS, ...ends.filter((at) => at > now).map((at) => at - now)))
    }
  }

  const thumbAxis = (target: EventTarget | null): Axis | null =>
    target === slots.x.thumb ? 'x' : target === slots.y.thumb ? 'y' : null

  // Dialogs and menus close on a press outside them, heard on the document; a press on a thumb stops at the window.
  const onThumbPress = (event: MouseEvent) => {
    const axis = thumbAxis(event.target)
    if (!axis) return
    event.stopPropagation()
    event.preventDefault()
    const el = slots[axis].shown
    if (!(event instanceof PointerEvent) || event.type !== 'pointerdown' || event.button !== 0 || !el) return
    const at = axis === 'y' ? event.clientY : event.clientX
    drag = { axis, el, pointerId: event.pointerId, start: at, current: at, scroll: axisOf(el, axis).scroll }
    slots[axis].thumb.setPointerCapture(event.pointerId)
    slots[axis].thumb.toggleAttribute('data-dragging', true)
    schedule()
  }
  for (const type of ['pointerdown', 'mousedown', 'click'] as const)
    window.addEventListener(type, onThumbPress, { capture: true })

  for (const axis of AXES) {
    const { thumb } = slots[axis]
    thumb.addEventListener('pointermove', (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return
      const at = axis === 'y' ? event.clientY : event.clientX
      if (axis === 'y' && at !== drag.current) tellTurned(drag.el, { deltaY: at - drag.current })
      drag.current = at
      schedule()
    })
    const release = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return
      slots[axis].scrolled = drag.el
      slots[axis].scrolledUntil = performance.now() + BAR_IDLE_MS
      drag = null
      thumb.removeAttribute('data-dragging')
      schedule()
    }
    thumb.addEventListener('pointerup', release)
    thumb.addEventListener('pointercancel', release)
    thumb.addEventListener('lostpointercapture', release)
    // The thumb is not inside its container, so a wheel turned over it would otherwise scroll nothing.
    thumb.addEventListener(
      'wheel',
      (event) => {
        const el = slots[axis].shown
        if (axis === 'y') tellTurned(el, event)
        lastInput = { at: performance.now(), target: el, key: false }
        el?.scrollBy({ left: event.deltaX, top: event.deltaY, behavior: 'instant' })
      },
      { passive: true },
    )
  }

  const listen = { capture: true, passive: true }
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof HTMLElement) scrolledElements.add(event.target)
      schedule()
    },
    listen,
  )
  document.addEventListener(
    'pointermove',
    (event) => {
      // Content that scrolls under a resting pointer can report a move that is none.
      if (pointer && pointer.x === event.clientX && pointer.y === event.clientY) return
      pointer = { x: event.clientX, y: event.clientY, target: event.target, moved: true }
      movedAt = performance.now()
      schedule()
    },
    listen,
  )
  document.documentElement.addEventListener('pointerleave', () => {
    pointer = null
    schedule()
  })
  // A window in the background has no pointer over it, so a thumb shown for one fades and stops being checked.
  window.addEventListener('blur', () => {
    pointer = null
    held = null
    schedule()
  })
  const onInput = (event: Event) => {
    const key = event instanceof KeyboardEvent
    if (key && !scrollsBy(event)) return
    const now = performance.now()
    lastInput = { at: now, target: event.target, key }
    const target = event.target instanceof Element ? event.target : null
    const widget = target?.closest(SELF_DRAWN)
    if (event.type === 'pointerdown') {
      const bar = target?.closest(OWN_BAR)
      held = bar ? (widget ?? bar.parentElement) : null
      if (held) schedule()
    } else if (widget && (key || event.type === 'wheel')) {
      turnedWidget = { el: widget, until: now + BAR_IDLE_MS }
      schedule()
    }
  }
  for (const type of ['wheel', 'keydown', 'pointerdown', 'touchstart', 'touchmove'] as const)
    document.addEventListener(type, onInput, listen)
  const letGo = () => {
    if (!held) return
    held = null
    movedAt = performance.now()
    schedule()
  }
  for (const type of ['pointerup', 'pointercancel'] as const) document.addEventListener(type, letGo, listen)
}

/**
 * The same rule for the native bar of a page Ramu draws in a frame, whose events the window never hears: its root
 * carries `BARS` while the bar shows. Returns what stops it.
 */
export function showFrameScrollbar(page: Document): () => void {
  const root = page.documentElement
  if (barsAlwaysOn()) {
    root.setAttribute(BARS, '')
    return () => root.removeAttribute(BARS)
  }
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let until = 0
  let at = ''
  const idle = () => {
    const left = until - performance.now()
    timer = left > 0 ? setTimeout(idle, left) : undefined
    if (!timer) root.removeAttribute(BARS)
  }
  const show = (event: Event) => {
    if (event.type === 'keydown' && !scrollsBy(event as KeyboardEvent)) return
    let onBar = false
    if (event.type === 'pointermove') {
      const { clientX, clientY } = event as PointerEvent
      if (at === (at = `${clientX},${clientY}`)) return
      onBar = clientX >= root.clientWidth || clientY >= root.clientHeight
    }
    until = onBar ? Infinity : performance.now() + BAR_IDLE_MS
    root.setAttribute(BARS, '')
    if (onBar) {
      clearTimeout(timer)
      timer = undefined
    } else timer ??= setTimeout(idle, BAR_IDLE_MS)
  }
  for (const type of ['pointermove', 'wheel', 'keydown'] as const)
    page.addEventListener(type, show, { capture: true, passive: true, signal: stop.signal })
  root.addEventListener(
    'pointerleave',
    () => {
      until = 0
      clearTimeout(timer)
      idle()
    },
    { signal: stop.signal },
  )
  return () => {
    stop.abort()
    clearTimeout(timer)
  }
}
