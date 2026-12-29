// Runs inside the bundled terminal surface; no host credentials or network calls.
// A finger held still selects what is under it at once, as in any text, and dragging on from there stretches the
// selection until the finger lifts (terminal-select.js). Dragging from an empty place, the prompt or the cursor steers the
// cursor instead, in a terminal that takes input. A swipe scrolls and two fingers change the text size.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- injected into the terminal bundle as source text by gen-terminal.mjs
function installTerminalGesture(term, post, holdMs, pinchFontSize, refit, selecting, steering, press) {
  /** How far a finger may drift before it is a swipe rather than a hold. */
  const DRIFT = 8
  /** How often the pad is redrawn, besides at each arrow sent. */
  const PAD_MS = 32
  const pointers = new Set()
  // Two fingers pinch the text size; the phone stores the size it ends at.
  const positions = new Map()
  let pinch = null
  const spread = () => {
    const [a, b] = [...positions.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  let enabled = true,
    pointer = null,
    frame = 0,
    held = false,
    steers = false,
    steered = false,
    shownAt = 0,
    suppressClickUntil = 0,
    byMouse = false
  const previousSelection = document.body.style.userSelect
  function cancel() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    if (held) {
      selecting.drop()
      suppressClickUntil = performance.now() + 200
    }
    if (steered) post({ kind: 'gesture', active: false })
    steering.cancel()
    held = steers = steered = false
    pointer = null
    document.body.style.userSelect = previousSelection
  }
  function wait(now) {
    frame = 0
    if (!pointer) return
    if (now - pointer.since < holdMs) {
      frame = requestAnimationFrame(wait)
      return
    }
    held = true
    post({ kind: 'hold' })
    document.body.style.userSelect = 'none'
    try {
      pointer.target.setPointerCapture(pointer.id)
    } catch {}
    term.clearSelection()
    const { x, y } = positions.get(pointer.id) || pointer
    // A program that reads the touch itself moves its own cursor.
    const taken = !!term.modes && term.modes.mouseTrackingMode !== 'none'
    steers = selecting.holdAt(pointer.x, pointer.y) && enabled && !taken
    if (steers) steering.begin(x, y, now)
  }
  /** Sends arrows and tells the phone what its pad shows, until the finger lifts. */
  function steer(now) {
    const state = steering.tick(now)
    if (state.steps && state.direction) press(state.direction)
    if (state.steps || now - shownAt >= PAD_MS) {
      shownAt = now
      post({ kind: 'gesture', active: true, direction: state.direction, speed: state.speed })
    }
    frame = requestAnimationFrame(steer)
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      pointers.add(event.pointerId)
      positions.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pointers.size === 2) pinch = { distance: spread(), size: term.options.fontSize }
      if (pointers.size !== 1) {
        cancel()
        return
      }
      pointer = {
        id: event.pointerId,
        target: event.target,
        x: event.clientX,
        y: event.clientY,
        since: performance.now(),
      }
      frame = requestAnimationFrame(wait)
    },
    true,
  )
  document.addEventListener(
    'pointermove',
    (event) => {
      if (positions.has(event.pointerId)) positions.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pinch && pointers.size === 2) {
        const size = pinchFontSize(pinch.size, pinch.distance, spread())
        if (size !== term.options.fontSize) {
          term.options.fontSize = size
          refit()
        }
        event.preventDefault()
        return
      }
      if (!pointer || pointer.id !== event.pointerId) return
      if (!held) {
        if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > DRIFT) cancel()
        return
      }
      if (steers) {
        steering.move(event.clientX, event.clientY, performance.now())
        if (!steered && steering.steering) {
          steered = true
          // The menu or the word the hold brought up gives way to the pad.
          selecting.clear()
          frame = requestAnimationFrame(steer)
        }
      } else selecting.dragTo(event.clientX, event.clientY)
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    { capture: true, passive: false },
  )
  // WKWebView needs a non-passive touch listener to keep a held vertical drag
  // from becoming scroll/pointercancel; ordinary swipes remain untouched.
  document.addEventListener(
    'touchmove',
    (event) => {
      if (held || pinch) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    },
    { capture: true, passive: false },
  )
  function end(event) {
    pointers.delete(event.pointerId)
    positions.delete(event.pointerId)
    if (pinch && pointers.size < 2) {
      if (term.options.fontSize !== pinch.size) post({ kind: 'font', size: term.options.fontSize })
      pinch = null
    }
    if (pointer && pointer.id === event.pointerId) {
      if (held) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      cancel()
      byMouse = event.pointerType === 'mouse'
    }
  }
  document.addEventListener('pointerup', end, { capture: true, passive: false })
  document.addEventListener('pointercancel', end, true)
  document.addEventListener('lostpointercapture', end, true)
  document.addEventListener(
    'contextmenu',
    (event) => {
      if (pointer || held) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    },
    true,
  )
  // What a web view makes of the lifted finger afterwards: a program that uses the mouse must not read it as a click, and
  // the terminal must not drop the selection the hold just made. A real mouse button's own release still goes through.
  for (const type of ['touchend', 'mousedown', 'mouseup', 'click'])
    document.addEventListener(
      type,
      (event) => {
        if (performance.now() < suppressClickUntil && (type === 'click' || !byMouse)) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      },
      { capture: true, passive: false },
    )
  function control(event) {
    try {
      const value = JSON.parse(event.data)
      if (value.kind === 'gesture-control') {
        const next = value.enabled === true
        if (next !== enabled) {
          pointers.clear()
          positions.clear()
          pinch = null
          cancel()
        }
        enabled = next
        if (term.options) term.options.disableStdin = !enabled
        if (!enabled) term.blur?.()
      }
    } catch {}
  }
  window.addEventListener('message', control)
  document.addEventListener('message', control)
  window.addEventListener('blur', () => {
    pointers.clear()
    cancel()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pointers.clear()
      cancel()
    }
  })
}
