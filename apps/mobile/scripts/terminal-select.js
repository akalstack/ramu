// Runs inside the bundled terminal surface; no host credentials or network calls.
// Selecting text the way chat does: a hold picks the word or link under the finger, dragging on stretches it from there,
// the phone draws handles at both ends to change it later, and a tap anywhere else lets it go. On an empty place or the
// prompt a hold asks for a menu there. xterm draws the text itself, so the system's own selection cannot reach it; this
// keeps the selection in xterm and tells the phone where its ends are on screen.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- injected into the terminal bundle as source text by gen-terminal.mjs
function installTerminalSelect(term, post, blocks, terminalBlockAt, terminalLinkAt, terminalRowsText) {
  const LIMIT = 200000
  /** How far a finger that selected a word may drift before it stretches the selection. */
  const DRIFT = 8
  /** At the top or bottom the terminal scrolls a row this often while the finger stays there. */
  const SCROLL_MS = 60
  // Ends are buffer cells, inclusive; `start` always comes first.
  let selection = null
  /** The link the hold picked, while it is exactly what is selected. */
  let link = null
  /** The text and rows the selection stands on, to tell when output has replaced or pushed it out. */
  let pinned = null
  let menuOpen = false
  let applying = false
  let frame = 0
  /**
   * What the finger stretches: `origin` always stays selected and the rest runs from it to the finger. It is the word a
   * hold picked, or the other end while a handle is dragged; fixed when the drag begins, so past it the two swap.
   */
  let drag = null
  let scrolling = 0
  let scrolledAt = 0
  const buffer = () => term.buffer.active
  function grid() {
    const screen = term.element && term.element.querySelector('.xterm-screen')
    if (!screen) return null
    const rect = screen.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    return { left: rect.left, top: rect.top, width: rect.width / term.cols, height: rect.height / term.rows }
  }
  /** The buffer cell under a point, clamped to the rows on screen; `shift` moves it by part of a cell. */
  function cellAt(x, y, shift = 0) {
    const size = grid()
    if (!size) return null
    const col = Math.max(0, Math.min(term.cols - 1, Math.floor((x - size.left) / size.width + shift)))
    const row = Math.max(0, Math.min(term.rows - 1, Math.floor((y - size.top) / size.height)))
    return { col, row: buffer().viewportY + row }
  }
  const before = (a, b) => a.row < b.row || (a.row === b.row && a.col <= b.col)
  function closeMenu() {
    if (!menuOpen) return
    menuOpen = false
    post({ kind: 'hold-menu', active: false })
  }
  /** The first words selected, without the room around them. */
  function lead() {
    const { start, end } = selection
    for (let row = start.row; row <= end.row; row++) {
      const words = textOf({ start: row === start.row ? start : { col: 0, row }, end: row === end.row ? end : { row } })
      if (words.trim()) return words.trim()
    }
    return ''
  }
  const textOf = ({ start, end }) =>
    terminalRowsText(
      buffer(),
      { start: start.row, end: end.row },
      start.col,
      end.col === undefined ? undefined : end.col + 1,
    )
  function unpin() {
    if (pinned) for (const mark of [pinned.start, pinned.end]) if (mark) mark.dispose()
    pinned = null
  }
  function pin() {
    unpin()
    const { baseY = 0, cursorY = 0 } = buffer()
    const mark = (row) => (term.registerMarker ? term.registerMarker(row - baseY - cursorY) : undefined)
    pinned = { start: mark(selection.start.row), end: mark(selection.end.row), lead: lead() }
  }
  const raise = (cell, up) => (cell.row < up ? { col: 0, row: 0 } : { ...cell, row: cell.row - up })
  /** Follows the selected text as old rows leave the buffer; false once that text is gone. */
  function follows() {
    if (!pinned) return true
    const { start, end } = pinned
    if (end && end.isDisposed) return false
    const up = end ? selection.end.row - end.line : 0
    if (up && drag) drag.origin = { start: raise(drag.origin.start, up), end: raise(drag.origin.end, up) }
    if (end) selection = { ...selection, end: { ...selection.end, row: end.line } }
    if (start && start.isDisposed) {
      // Its first rows are gone; what is left of it stays selected.
      if (selection.start.row || selection.start.col) selection = { ...selection, start: { col: 0, row: 0 } }
      pinned.lead = lead()
      return !!pinned.lead
    }
    if (start) selection = { ...selection, start: { ...selection.start, row: start.line } }
    return lead() === pinned.lead
  }
  function apply(held = null) {
    if (!selection) return
    closeMenu()
    link = held
    const { start, end } = selection
    applying = true
    term.select(start.col, start.row, (end.row - start.row) * term.cols + end.col - start.col + 1)
    applying = false
    pin()
    report()
  }
  /** Where the ends sit on screen, for the phone's handles and menu; an end scrolled out of view has no point. */
  function report() {
    if (!selection) return post({ kind: 'selection', active: false })
    const size = grid()
    if (!size) return
    const top = buffer().viewportY
    const point = (cell, after) => {
      const row = cell.row - top
      if (row < 0 || row >= term.rows) return null
      return {
        x: size.left + (cell.col + (after ? 1 : 0)) * size.width,
        y: size.top + row * size.height,
      }
    }
    const ranges = blocks.blocks()
    const block = ranges.length ? terminalBlockAt(ranges, selection.start.row) : null
    const dragging = !!drag && drag.moving
    // While the ends move the phone only needs to know that there is text.
    const text = dragging ? lead() : textOf(selection)
    post({
      kind: 'selection',
      active: true,
      text: text.length > LIMIT ? text.slice(0, LIMIT) : text,
      start: point(selection.start, false),
      end: point(selection.end, true),
      lineHeight: size.height,
      dragging,
      visible: selection.end.row >= top && selection.start.row < top + term.rows,
      link: link ? { kind: link.kind, text: link.text } : null,
      // Offered only when picking the command would select more than what is already selected.
      block:
        !!block && (block.start !== selection.start.row || block.end !== selection.end.row || selection.start.col > 0),
    })
  }
  function clear() {
    closeMenu()
    drag = null
    if (!selection) return
    selection = null
    unpin()
    term.clearSelection()
    report()
  }
  /**
   * Whether a cell is on the prompt the shell waits at: the cursor's line up to its prompt sign. What is typed after it
   * is a word like any other.
   */
  function onPrompt(cell) {
    const { type, baseY = 0, cursorY = 0 } = buffer()
    if (type === 'alternate' || cell.row !== baseY + cursorY) return false
    const line = buffer().getLine(cell.row)
    const sign = line && /^.*?[$%#>❯➜λ»](?=\s|$)/u.exec(line.translateToString(true))
    return !!sign && cell.col < sign[0].length
  }
  /** Whether a cell holds the cursor or is right beside it, where people reach to move it. */
  function byCursor(cell) {
    const { baseY = 0, cursorX = -2, cursorY = -1 } = buffer()
    return cell.row === baseY + cursorY && Math.abs(cell.col - cursorX) <= 1
  }
  /**
   * A finger held still: the link or word there is selected, and anywhere else the phone shows its menu. Says whether a
   * drag from there steers the cursor rather than selecting more.
   */
  function holdAt(x, y) {
    const cell = cellAt(x, y)
    if (!cell) return false
    const found = terminalLinkAt({ row: cell.row, column: cell.col }, (row) => buffer().getLine(row))
    if (found) {
      selection = {
        start: { col: found.start.column, row: found.start.row },
        end: { col: found.end.column, row: found.end.row },
      }
    } else if (onPrompt(cell) || !selectWordAt(cell)) {
      openMenu(x, y)
      return true
    }
    drag = { origin: selection, from: { x, y }, x, y, shift: 0, moving: false }
    apply(found)
    return byCursor(cell)
  }
  function openMenu(x, y) {
    clear()
    menuOpen = true
    post({ kind: 'hold-menu', active: true, x, y, command: blocks.blocks().length > 0 })
  }
  /**
   * The run of non-blank characters around a cell, as a terminal word holds paths whole, over the rows it wrapped onto;
   * false on a blank.
   */
  function selectWordAt(cell) {
    const wrapped = (row) => {
      const line = buffer().getLine(row)
      return !!line && line.isWrapped
    }
    const blank = ({ col, row }) => {
      const line = buffer().getLine(row)
      return !line || !(line.translateToString(false)[col] || '').trim()
    }
    const previous = ({ col, row }) =>
      col > 0 ? { col: col - 1, row } : wrapped(row) ? { col: term.cols - 1, row: row - 1 } : null
    const next = ({ col, row }) =>
      col < term.cols - 1 ? { col: col + 1, row } : wrapped(row + 1) ? { col: 0, row: row + 1 } : null
    if (blank(cell)) return false
    let start = cell,
      end = cell
    for (let at = previous(start); at && !blank(at); at = previous(at)) start = at
    for (let at = next(end); at && !blank(at); at = next(at)) end = at
    selection = { start, end }
    return true
  }
  /** The selection from what the drag began with to the finger. */
  function stretch() {
    const target = cellAt(drag.x, drag.y, drag.shift)
    if (!target) return
    const { start, end } = drag.origin
    selection = before(target, start)
      ? { start: target, end }
      : before(target, end)
        ? { start, end }
        : { start, end: target }
    apply()
  }
  /** Keeps scrolling and selecting while the finger stays at the top or bottom it moved towards. */
  function scrollAtEdge(now) {
    scrolling = 0
    const size = grid()
    if (!drag || !drag.moving || !size) return
    const edge = size.height * 1.5
    const bottom = size.top + size.height * term.rows
    // A drag along the first or last row stays on it.
    const travelled = drag.y - drag.from.y
    const step =
      drag.y < size.top + edge && travelled < -size.height / 2
        ? -1
        : drag.y > bottom - edge && travelled > size.height / 2
          ? 1
          : 0
    if (!step) return
    if (now - scrolledAt >= SCROLL_MS) {
      scrolledAt = now
      term.scrollLines(step)
      stretch()
    }
    scrolling = requestAnimationFrame(scrollAtEdge)
  }
  function dragTo(x, y) {
    if (!drag || !selection) return
    if (!drag.moving && Math.hypot(x - drag.from.x, y - drag.from.y) < DRIFT) return
    drag.moving = true
    drag.x = x
    drag.y = y
    stretch()
    if (!scrolling) scrolling = requestAnimationFrame(scrollAtEdge)
  }
  /** The finger lifted: the selection stays and its menu comes back. */
  function drop() {
    const moved = !!drag && drag.moving
    drag = null
    if (moved) report()
  }
  function grab(handle) {
    if (!selection) return
    const stays = handle === 'start' ? selection.end : selection.start
    // The end handle sits after its last character, so it takes the character whose middle is left of the finger.
    drag = {
      origin: { start: stays, end: stays },
      from: null,
      x: 0,
      y: 0,
      shift: handle === 'end' ? -0.5 : 0,
      moving: true,
    }
    report()
  }
  function moveHandle(x, y) {
    if (!drag) return
    if (!drag.from) drag.from = { x, y }
    dragTo(x, y)
  }
  function selectBlock() {
    if (!selection) return
    const ranges = blocks.blocks()
    const block = ranges.length ? terminalBlockAt(ranges, selection.start.row) : null
    if (!block) return
    selection = { start: { col: 0, row: block.start }, end: { col: term.cols - 1, row: block.end } }
    apply()
  }
  function selectAll() {
    const last = buffer().length - 1
    if (last < 0) return
    selection = { start: { col: 0, row: 0 }, end: { col: term.cols - 1, row: last } }
    apply()
  }
  // Output, scrolling and resizing move the text under the handles.
  const follow = () => {
    if (!selection || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!selection) return
      if (follows()) report()
      else clear()
    })
  }
  term.onRender(follow)
  term.onScroll(follow)
  term.onResize(() => clear())
  term.onSelectionChange(() => {
    // xterm let it go itself, as at a click, so the handles go too.
    if (!applying && selection && !term.hasSelection()) {
      selection = null
      drag = null
      unpin()
      report()
    }
  })
  // A touch anywhere on the terminal lets the selection go; a long press there then picks a new word.
  document.addEventListener('pointerdown', () => clear(), true)
  // Typing ends both, whether the keyboard sends keys or only text.
  for (const type of ['keydown', 'beforeinput', 'input']) document.addEventListener(type, () => clear(), true)
  function receive(event) {
    let value
    try {
      value = JSON.parse(event.data)
    } catch {
      return
    }
    if (value.kind === 'selection-grab' && (value.handle === 'start' || value.handle === 'end')) grab(value.handle)
    if (value.kind === 'selection-move') {
      if (Number.isFinite(value.x) && Number.isFinite(value.y)) moveHandle(value.x, value.y)
    }
    if (value.kind === 'selection-drop') drop()
    if (value.kind === 'selection-clear' || value.kind === 'key' || value.kind === 'paste') clear()
    if (value.kind === 'selection-all') selectAll()
    if (value.kind === 'selection-block') selectBlock()
  }
  window.addEventListener('message', receive)
  document.addEventListener('message', receive)
  return { holdAt, dragTo, drop, clear }
}
