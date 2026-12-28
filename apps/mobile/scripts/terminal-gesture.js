// Runs inside the bundled terminal surface; no host credentials or network calls.
// A hold draws nothing by itself: dragging from it moves the cursor, and lifting without a drag asks for the menu of what
// is under the finger (`holdAt`). In a terminal that takes no input a hold still gets the menu, but no cursor.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- injected into the terminal bundle as source text by gen-terminal.mjs
function installTerminalGesture(term, post, TerminalGesture, arrowSequence, pinchFontSize, refit, holdAt) {
  const gesture = new TerminalGesture()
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
    steered = false,
    lastUi = 0,
    suppressClickUntil = 0,
    byMouse = false
  const previousSelection = document.body.style.userSelect
  function cancel() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    if (held) {
      if (steered && enabled) post({ kind: 'gesture', active: false })
      suppressClickUntil = performance.now() + 200
    }
    held = false
    steered = false
    pointer = null
    gesture.cancel()
    document.body.style.userSelect = previousSelection
  }
  function tick(now) {
    if (!pointer) return
    const state = gesture.tick(now)
    if (state.active) {
      if (!held) {
        held = true
        post({ kind: 'hold' })
        document.body.style.userSelect = 'none'
        term.clearSelection()
        try {
          pointer.target.setPointerCapture(pointer.id)
        } catch {}
      }
      const began = !steered && !!state.direction
      if (began) steered = true
      if (enabled && steered && (began || now - lastUi >= 32 || state.steps)) {
        post({ kind: 'gesture', ...state })
        lastUi = now
      }
      if (enabled && state.steps && state.direction)
        post({ kind: 'input', data: arrowSequence(state.direction, term.modes.applicationCursorKeysMode) })
    }
    frame = requestAnimationFrame(tick)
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
      pointer = { id: event.pointerId, target: event.target }
      gesture.begin(event.clientX, event.clientY, performance.now())
      frame = requestAnimationFrame(tick)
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
      gesture.move(event.clientX, event.clientY, performance.now())
      if (held) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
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
      const lifted = held && !steered && event.type === 'pointerup'
      if (held) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      cancel()
      byMouse = event.pointerType === 'mouse'
      if (lifted) holdAt(event.clientX, event.clientY)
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
