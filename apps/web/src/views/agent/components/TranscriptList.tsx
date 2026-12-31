import {
  createContext,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { LegendList, type LegendListRef, type MaintainScrollAtEndOptions } from '@legendapp/list/react'
import { createPortal } from 'react-dom'
import { attachNestedWheelLatch } from '../../../chat/wheelLatch'
import { t as translate, useLanguage } from '../../../i18n'
import { clearView } from '../../../lib/clearView'
import { reducedMotion, scrollMotion } from '../../../workspace/panelMotion'
import { PANE_MOVED, usePaneShown } from '../../../workspace/paneShown'
import { NEAR_BOTTOM_PX } from '../constants'
import { leavesViewEmpty } from '@ramu/shared/chat/earlierFill'
import { REVEAL_PAD_PX, revealShift } from '@ramu/shared/chat/disclosureReveal'
import { endShift, glideStep, heightsAround, openedBottom } from '../lib/disclosureReveal'
import {
  awayFromEnd,
  closedAt,
  disclosed,
  END_PX,
  gestured,
  heldPlace,
  measured,
  newFollowIntent,
  pressed,
  resized,
  scrolled,
  wentToEnd,
} from '../lib/followIntent'
import { anchorShift, readingLine, readingNode } from '../lib/readingAnchor'
import { rowType, transcriptOpening, type TranscriptAnchor, type TranscriptRow } from '../lib/transcriptRows'
import {
  PANEL_TRANSCRIPT_CLASS,
  ROW_FOOT_CLASS,
  TRANSCRIPT_COLUMN_CLASS,
  TRANSCRIPT_VIEWPORT_CLASS,
  UNDER_COMPOSER_CLASS,
} from '../styles'
import { ScrollToLatestButton, TRANSCRIPT_END_SPACE_CLASS } from './ScrollToLatestButton'
import { OpenRows, rememberedRows } from '../lib/openRows'
import { ReaderPlace, TranscriptReader } from '../lib/readerPlace'

/**
 * Every way the end can move: new rows, rows growing as a reply streams or folding. The viewport resizing is kept at the
 * end below, in the frame it resized, so only one place moves the view then.
 */
const FOLLOW_END = {
  animated: false,
  on: { dataChange: true, itemLayout: true, footerLayout: true },
} as const satisfies MaintainScrollAtEndOptions
/** Rows added above, and rows above taking their real height as they are drawn, leave the view where it is. */
const KEEP_IN_VIEW = { data: true, size: true }
/** How long a pressed disclosure is held under the pointer while its row is measured and drawn again. */
const HOLD_MS = 400
/** How long the view keeps moving to show what a disclosure opened: a part that loads its lines arrives late. */
const REVEAL_MS = 1000
/** A disclosure: a menu's or picker's trigger also says whether it is expanded, but opens over the list. */
const DISCLOSURE = '[aria-expanded]:not([aria-haspopup])'
/** The longest a kept copy stays undrawn for the host's newer rows: a local read takes a fraction of it. */
const CATCH_UP_MS = 120
/** After the last change, longer than a glide to the end, the view is checked to be there. */
const SETTLED_MS = 500
/** Rows start at about this height until drawn; a turn is often taller. */
const ESTIMATED_ROW_PX = 160
/** How near the first row, in view heights, the reader comes before the turns above it are added. */
const EARLIER_WITHIN = 1
/**
 * How the list sits in its place: the thread's centred reading column, a sub-agent's conversation in the narrow panel
 * beside it, or an aside's closer set questions and answers under its message box.
 */
const LAYOUT = {
  // The chat's title bar floats over the view's top, as the message box does over its foot.
  thread: {
    viewport: `${TRANSCRIPT_VIEWPORT_CLASS} scroll-pt-(--pane-bar-h) [--scrollbar-head:var(--chat-find-foot,var(--pane-bar-h,0px))]`,
    column: TRANSCRIPT_COLUMN_CLASS,
    head: 'pt-[calc(var(--pane-bar-h,0px)+16px)]',
    foot: ROW_FOOT_CLASS,
  },
  panel: { viewport: PANEL_TRANSCRIPT_CLASS, column: 'min-w-0', head: 'pt-4', foot: ROW_FOOT_CLASS },
  aside: {
    viewport: `${PANEL_TRANSCRIPT_CLASS} ${UNDER_COMPOSER_CLASS}`,
    column: 'min-w-0',
    head: 'pt-3.5',
    foot: 'pb-2.5',
  },
}

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
const rowKeyOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-transcript-row]')?.dataset
    .transcriptRow
const keyOf = (row: TranscriptRow) => row.key
/** The list keeps measured rows, and through them the page elements they drew, for as long as this function lives. */
const ownKeyOf = () => (row: TranscriptRow) => row.key
const typeOf = (row: TranscriptRow) => rowType(row.key)

const LatestRows = createContext<ReadonlyMap<string, TranscriptRow>>(new Map())
/** A row as the chat view last described it. */
function LatestRow({ row }: { row: TranscriptRow }) {
  return (use(LatestRows).get(row.key) ?? row).render()
}

/**
 * The thread's transcript, drawn as a virtualized list: only the rows near the view are in the page. It opens at the
 * end, or where the reader left it, and stays hidden until it has landed there. It keeps the latest output in view
 * while the reader is at the end and lets go only when they move away themselves (see followIntent), and rows added
 * above, such as earlier turns, leave what is being read where it is.
 *
 * Rows that are kept in the page while off screen: every row while `everything` is set (a jump looks for its target),
 * `pinned`, rows the reader has touched (what they opened or typed into stays as they left it) and rows a text
 * selection spans.
 */
export function TranscriptList({
  rows,
  header,
  initial,
  stick,
  anchor,
  everything,
  pinned,
  working,
  behind = false,
  scrollToEnd,
  onViewport,
  jumpSlot,
  layout = 'thread',
  conversation,
  onEarlier,
  onFill,
  filling = false,
}: {
  rows: TranscriptRow[]
  header: ReactNode
  /** Where the reader left this thread, if they did. */
  initial: { stick: boolean; anchor?: TranscriptAnchor } | undefined
  /** Kept current for the chat view: whether the reader is near the end, and the row they are reading. */
  stick?: RefObject<boolean>
  anchor?: RefObject<TranscriptAnchor | undefined>
  everything: boolean
  pinned: string | null
  working: boolean
  /** The rows are a kept copy the host's read may add to: opening waits a moment for it, so they are drawn once. */
  behind?: boolean
  /** Receives the action that scrolls to the end and follows from there. */
  scrollToEnd?: Ref<() => void>
  onViewport?: (element: HTMLDivElement | null) => void
  /**
   * Optional anchor sitting directly above an overlaid composer stack so the scroll-to-latest button tracks the
   * composer's real top edge and column center without measuring offsets.
   */
  jumpSlot?: HTMLElement | null
  layout?: keyof typeof LAYOUT
  /** Names the thread, so what the reader opened in it is kept while the window runs, through switching away and back. */
  conversation?: string
  /**
   * Adds the turns before the first row as the reader scrolls up toward it. Only the reader's own move away from the
   * end asks, so a thread opened at its end stays on its last page.
   */
  onEarlier?: () => void
  /** Adds the turns before the first row because those there leave the view partly empty. The end stays followed. */
  onFill?: () => void
  /** Earlier turns are on their way. */
  filling?: boolean
}) {
  useLanguage()
  const list = useRef<LegendListRef | null>(null)
  const endSpace = useRef<HTMLDivElement>(null)
  const [keyExtractor] = useState(ownKeyOf)
  // The chat view describes its rows anew each time it is drawn. The list places every row again and reads the page's
  // layout for new data, so it gets new data only when a row came or went; the rows drawn read their latest content.
  const [listed, setListed] = useState(rows)
  const sameKeys = listed.length === rows.length && listed.every((row, index) => row.key === rows[index]?.key)
  if (!sameKeys) setListed(rows)
  const data = sameKeys ? listed : rows
  const latest = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows])
  const [opening] = useState(() => transcriptOpening(rows, initial))
  const intent = useRef({ ...newFollowIntent(), released: !opening.end })
  const [following, setFollowing] = useState(opening.end)
  const [away, setAway] = useState(false)
  const [ready, setReady] = useState(false)
  const [waited, setWaited] = useState(false)
  const [revealed, setRevealed] = useState(false)
  // Rows that leave the view empty get the turns before them first, so the conversation opens in one step.
  const [short, setShort] = useState(false)
  if (!revealed && ready && ((!behind && !short) || waited)) setRevealed(true)
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), CATCH_UP_MS)
    return () => clearTimeout(timer)
  }, [])
  const landed = useRef(false)
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [touched, setTouched] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  // What the reader opened in this conversation, kept however often its rows are drawn again.
  const [openRows] = useState(() => rememberedRows(conversation))
  const [reader] = useState(() => new ReaderPlace(!opening.end))
  // The rows in the page, and what is told when any of them changes height.
  const rowElements = useRef(new Set<Element>())
  const rowSizes = useRef<ResizeObserver | null>(null)
  const observeRow = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    rowElements.current.add(element)
    rowSizes.current?.observe(element)
    return () => {
      rowElements.current.delete(element)
      rowSizes.current?.unobserve(element)
    }
  }, [])

  // Heard on the way down from the document, so the reader's part is known before the list hears the scroll.
  useLayoutEffect(() => {
    if (!viewport) return
    const state = intent.current
    state.lastTop = viewport.scrollTop
    const gap = () => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    const sync = () => {
      setFollowing(!state.released)
      reader.set(state.released)
      setAway(awayFromEnd(state, gap()))
    }
    const inside = (event: Event) => event.target instanceof Node && viewport.contains(event.target)
    // What the reader is looking at while they are away from the end, and how far below the view's top it was: whatever
    // changes height around it (a reply streaming, an image loading, steps folding) leaves it where it was.
    let reading: { node: Element; top: number; line: Range | null; lineTop: number } | null = null
    // Where the view was put to keep it there, so that move is not taken for the reader's.
    let ownTop: number | null = null
    const below = (node: Element | Range) => node.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    const read = (node?: Element) => {
      reading = null
      if (!state.released || !viewport.clientHeight) return
      // The title bar covers the view's top, so the first line in sight is the one under it.
      const top = clearView(viewport).top
      const found = node ?? readingNode(rowElements.current, top)
      if (!found) return
      const line = node ? null : readingLine(found, top)
      reading = { node: found, top: below(found), line, lineTop: line ? below(line) : 0 }
    }
    const keepReading = () => {
      if (!reading || !state.released || state.hiddenTop !== null || !viewport.clientHeight) return
      // Folded away or drawn again: what took its place is what is read from now on.
      if (!reading.node.isConnected) return read()
      // Text written anew empties the range, and its paragraph's top is what is left to go by.
      if (reading.line && (reading.line.collapsed || !reading.line.startContainer.isConnected)) reading.line = null
      const { line } = reading
      const shift = line ? anchorShift(reading.lineTop, below(line)) : anchorShift(reading.top, below(reading.node))
      if (!shift) return
      viewport.scrollTop += shift
      ownTop = viewport.scrollTop
      state.lastTop = ownTop
      reading.top = below(reading.node)
      if (line) reading.lineTop = below(line)
    }
    // Told after the list has placed its rows and made its own correction for the same change, before the frame is
    // painted: the list keeps the first row wholly in view still, which is not always where the reader is.
    const rowObserver = new ResizeObserver(keepReading)
    for (const element of rowElements.current) rowObserver.observe(element)
    rowSizes.current = rowObserver
    // The disclosure the reader pressed, held where it was until its row has its new height; the reader scrolling ends it.
    let hold: { frame: number } | null = null
    const release = () => {
      if (hold) cancelAnimationFrame(hold.frame)
      hold = null
      if (!state.headingToEnd) return
      state.headingToEnd = false
      sync()
    }
    const onClick = (event: MouseEvent) => {
      const trigger = event.target instanceof Element ? event.target.closest(DISCLOSURE) : null
      if (!trigger || !viewport.contains(trigger)) return
      const opening = trigger.getAttribute('aria-expanded') === 'false'
      const fromEnd = opening && (!state.released || state.headingToEnd || gap() <= END_PX)
      release()
      disclosed(state, opening)
      state.headingToEnd = fromEnd
      sync()
      read(trigger)
      // Where the pressed disclosure belongs: where it was, then higher as the view moves down to show what it opened.
      let was = trigger.getBoundingClientRect().top
      const row = trigger.closest('[data-transcript-row]')
      const before = opening && row ? heightsAround(trigger, row) : null
      const started = performance.now()
      let last = started
      let frames = 0
      const reduced = reducedMotion()
      // The bottom of what opened: the part the disclosure names, or what grew beside it.
      const opened = () => {
        const id = trigger.getAttribute('aria-controls')
        const part = id ? document.getElementById(id) : null
        if (part) return part.getBoundingClientRect().bottom
        return before ? openedBottom(trigger, before) : undefined
      }
      const step = () => {
        if (!hold) return
        const time = performance.now()
        const waited = time - started
        if (!trigger.isConnected || waited > (opening ? REVEAL_MS : HOLD_MS)) {
          if (state.headingToEnd) {
            // The last of the way, and whatever streamed in during the glide; from here the list follows.
            viewport.scrollTop = viewport.scrollHeight
            wentToEnd(state)
            sync()
          }
          return release()
        }
        const view = viewport.getBoundingClientRect()
        const now = trigger.getBoundingClientRect().top
        // How far its row's new height moved it, undone; then the way left to what it opened, a frame's share of it.
        const drift = now - was
        const bottom = opening && !fromEnd ? opened() : undefined
        let left =
          bottom === undefined
            ? 0
            : revealShift(was - view.top, bottom - drift - view.top, clearView(viewport).bottom - view.top)
        if (fromEnd) {
          const toEnd = gap() - drift
          left = endShift(was - clearView(viewport).top, toEnd, REVEAL_PAD_PX)
          const reaches = left >= toEnd - 0.5
          if (state.headingToEnd !== reaches) {
            state.headingToEnd = reaches
            sync()
          }
        }
        const glide = glideStep(left, time - last, reduced)
        last = time
        const from = viewport.scrollTop
        const place = heldPlace(state, from, was, now + glide, viewport.scrollHeight - viewport.clientHeight)
        if (place !== undefined) {
          viewport.scrollTop = place
          // The view's own move: not the reader coming back to the end, and what they read is now where it was put.
          ownTop = viewport.scrollTop
          state.lastTop = ownTop
          was = now - (ownTop - from)
          read(trigger)
        }
        // Closed with the end in view: the list follows from here, with nothing of the row left to hold. Not on the
        // first frame, which comes before the list has the row's new size and so still reads the end where it was.
        if (!opening && ++frames > 1 && gap() <= END_PX) {
          closedAt(state, gap())
          sync()
          return release()
        }
        // Shown, and its row had the time to settle.
        // Heading to the end it stays until the time is up, so a part that loads late is still weighed.
        if (opening && waited > HOLD_MS && left === 0 && !state.headingToEnd) return release()
        hold.frame = requestAnimationFrame(step)
      }
      hold = { frame: requestAnimationFrame(step) }
    }
    const onWheel = (event: WheelEvent) => {
      if (!inside(event) || event.ctrlKey) return
      release()
      gestured(state, event.deltaY, gap())
      sync()
      if (!reading) read()
    }
    let touchY: number | undefined
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY
    }
    const onTouch = (event: TouchEvent) => {
      const from = touchY
      touchY = event.touches[0]?.clientY
      if (!inside(event) || from === undefined || touchY === undefined) return
      release()
      gestured(state, from - touchY, gap())
      sync()
      if (!reading) read()
    }
    const onScroll = (event: Event) => {
      // The scroll the browser makes as a hidden view shows again is put right below, not taken as where it was read.
      if (event.target !== viewport || state.hiddenTop !== null) return
      const left = gap()
      const own = ownTop !== null && Math.abs(viewport.scrollTop - ownTop) < 1
      ownTop = null
      if (own) state.lastTop = viewport.scrollTop
      else {
        scrolled(state, viewport.scrollTop, left, performance.now())
        read()
      }
      if (stick) stick.current = left < NEAR_BOTTOM_PX
      const reading = anchor && list.current?.anchorVisibleContent({ hold: false })
      if (anchor && reading) anchor.current = reading
      sync()
    }
    // A press or a key during a hold is the reader taking the view: a scrollbar dragged, a page key.
    const onDown = () => {
      release()
      pressed(state, performance.now(), 'down')
    }
    const onUp = () => pressed(state, performance.now(), 'up')
    const onKey = (event: KeyboardEvent) => {
      if (editable(event.target)) return
      release()
      pressed(state, performance.now())
    }
    // Heard after that scroll, before the frame is painted, so the view never shows where the browser put it. It is the
    // one thing that moves the view as it resizes or as the message box over its foot does, which the space after the
    // last row follows, so the box growing a line moves the transcript once.
    const spaceBelow = () => endSpace.current?.offsetHeight ?? 0
    let room = viewport.clientHeight - spaceBelow()
    const visibility = new ResizeObserver(() => {
      const previous = room
      const height = viewport.clientHeight
      const below = spaceBelow()
      room = height - below
      // A list drawn hidden lands where it opens by itself once shown.
      if (!landed.current) return
      const place = measured(state, height)
      if (place === 'end') void list.current?.scrollToEnd({ animated: false })
      else if (place !== undefined) viewport.scrollTop = place
      else {
        const top = resized(state, previous, room, viewport.scrollHeight - below)
        if (top !== undefined) viewport.scrollTop = top
      }
      if (place !== undefined) sync()
    })
    visibility.observe(viewport)
    if (endSpace.current) visibility.observe(endSpace.current)
    const listen = { capture: true, passive: true }
    const detachLatch = attachNestedWheelLatch(viewport)
    document.addEventListener('wheel', onWheel, listen)
    document.addEventListener('touchstart', onTouchStart, listen)
    document.addEventListener('touchmove', onTouch, listen)
    document.addEventListener('scroll', onScroll, listen)
    window.addEventListener('pointerdown', onDown, listen)
    window.addEventListener('pointerup', onUp, listen)
    window.addEventListener('pointercancel', onUp, listen)
    document.addEventListener('keydown', onKey, listen)
    viewport.addEventListener('click', onClick, true)
    // Growth while the reader is away shows the button even though nothing scrolled.
    const stopSizes = list.current?.getState().listen('totalSize', sync)
    // The list lets go of the end by itself on a move it took for the reader's (the browser clamping the scroll as
    // rows fold); only the reader lets go here, so it goes back.
    const stopFollow = list.current?.getState().listen('isFollowingEnd', (value) => {
      if (!value && !state.released) void list.current?.scrollToEnd({ animated: false })
    })
    return () => {
      release()
      viewport.removeEventListener('click', onClick, true)
      visibility.disconnect()
      rowObserver.disconnect()
      rowSizes.current = null
      detachLatch()
      document.removeEventListener('wheel', onWheel, listen)
      document.removeEventListener('touchstart', onTouchStart, listen)
      document.removeEventListener('touchmove', onTouch, listen)
      document.removeEventListener('scroll', onScroll, listen)
      window.removeEventListener('pointerdown', onDown, listen)
      window.removeEventListener('pointerup', onUp, listen)
      window.removeEventListener('pointercancel', onUp, listen)
      document.removeEventListener('keydown', onKey, listen)
      stopSizes?.()
      stopFollow?.()
    }
  }, [viewport, stick, anchor, reader])

  // Back at the end after the list stopped following (content shrank to meet the view, say): it follows again.
  useLayoutEffect(() => {
    if (following && list.current && !list.current.getState().isFollowingEnd)
      void list.current.scrollToEnd({ animated: false })
  }, [following])

  // While it was out of sight the view may have stood in a taller place (beside its project it is lower by the panel's
  // bar), where the browser moves it to fit. Back at its old size, no resize says so. It is shown and moved in either
  // order, so both put it right.
  const shown = usePaneShown()
  useLayoutEffect(() => {
    if (!shown || !viewport) return
    const keepEnd = () => {
      const state = intent.current
      if (!landed.current || state.released || state.headingToEnd || !viewport.clientHeight) return
      // Set here as after a resize: the list, still at what it took for the end, would not move for some time.
      const end = viewport.scrollHeight - viewport.clientHeight
      if (end - viewport.scrollTop <= END_PX) return
      state.lastTop = end
      viewport.scrollTop = end
    }
    const onMoved = (event: Event) => {
      if ((event as CustomEvent<HTMLElement>).detail.contains(viewport)) keepEnd()
    }
    // In this same frame, once the pane is laid out.
    const frame = requestAnimationFrame(keepEnd)
    window.addEventListener(PANE_MOVED, onMoved)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener(PANE_MOVED, onMoved)
    }
  }, [shown, viewport])

  // A page that does not fill the view cannot be scrolled, so nothing would ever ask for the turns before it.
  const fills = useRef(0)
  const fillable = !!onFill
  const fill = useRef(onFill)
  useLayoutEffect(() => {
    fill.current = onFill
  })
  useEffect(() => {
    if (!ready || !fillable || !shown || !viewport) return setShort(false)
    if (filling) return
    // Once the new rows are measured; the list sizes itself a frame after it has them.
    const frame = requestAnimationFrame(() => {
      const empty = leavesViewEmpty(viewport.scrollHeight, viewport.clientHeight, fills.current)
      setShort(empty)
      if (!empty) return
      fills.current++
      fill.current?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, fillable, filling, shown, viewport, data])

  // Whatever moved the end without the list hearing of it (rows settling while the window was covered, say), a reader
  // who follows it sees the last row.
  useEffect(() => {
    if (!following || !viewport) return
    const timer = setTimeout(() => {
      const state = intent.current
      if (!landed.current || state.released || state.headingToEnd || state.hiddenTop !== null || !viewport.clientHeight)
        return
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > END_PX)
        void list.current?.scrollToEnd({ animated: false })
    }, SETTLED_MS)
    return () => clearTimeout(timer)
  }, [rows, following, viewport])

  const toEnd = (behavior: ScrollBehavior) => {
    wentToEnd(intent.current)
    setFollowing(true)
    reader.set(false)
    setAway(false)
    void list.current?.scrollToEnd({ animated: behavior === 'smooth' })
  }
  // Sending goes there at once. A glide would start toward the end as it was before the message was added, and pull the
  // view back up to it as the message came in, before the list brought it down again.
  useImperativeHandle(scrollToEnd, () => () => toEnd('auto'))

  // Whatever the reader opened, typed into or pressed in a row lives in that row, so the row stays in the page. It is
  // noted once the press is over: drawing the list again between a press and its release moved the row under the
  // pointer, so the release landed elsewhere and the click never reached the row.
  useEffect(() => {
    if (!viewport) return
    let pressedKey: string | undefined
    const keep = (key: string | undefined) => {
      if (key) setTouched((keys) => (keys.includes(key) ? keys : [...keys, key]))
    }
    const down = (event: Event) => {
      pressedKey = rowKeyOf(event.target as Node | null)
    }
    // After the click has run, in a task of its own.
    const up = () => {
      const key = pressedKey
      pressedKey = undefined
      if (key) setTimeout(() => keep(key))
    }
    const focus = (event: Event) => {
      // Focus a press gives arrives before its release; the release keeps the row then.
      if (!pressedKey) keep(rowKeyOf(event.target as Node | null))
    }
    viewport.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    viewport.addEventListener('focusin', focus, true)
    return () => {
      viewport.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      viewport.removeEventListener('focusin', focus, true)
    }
  }, [viewport])

  // A row leaving the page would take a selection's end with it.
  useEffect(() => {
    if (!viewport) return
    const update = () => {
      const selection = document.getSelection()
      const range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : null
      const keys =
        range && range.intersectsNode(viewport)
          ? [rowKeyOf(range.startContainer), rowKeyOf(range.endContainer)].filter((key) => key !== undefined)
          : []
      setSelected((current) =>
        current.length === keys.length && current.every((key, i) => key === keys[i]) ? current : keys,
      )
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [viewport])

  // Stable, so the list hands over its scroller once rather than on every render.
  const attach = useCallback(
    (handle: LegendListRef | null) => {
      list.current = handle
      const element = (handle?.getScrollableNode() ?? null) as HTMLDivElement | null
      setViewport(element)
      onViewport?.(element)
    },
    [onViewport],
  )
  const place = LAYOUT[layout]
  const indexOf = new Map(rows.map((row, index) => [row.key, index]))
  const spanned = selected.map((key) => indexOf.get(key)).filter((index) => index !== undefined)
  const last = rows.at(-1)
  const keep = [
    ...touched,
    // The end being followed is in the page whatever the list believes is in view.
    ...(following && last ? [last.key] : []),
    ...(pinned ? [pinned] : []),
    ...(spanned.length ? rows.slice(Math.min(...spanned), Math.max(...spanned) + 1).map(keyOf) : []),
  ]

  const renderItem = useCallback(
    ({ item }: { item: TranscriptRow }) => (
      <div ref={observeRow} data-transcript-row={item.key} className={`min-w-0 ${place.foot}`}>
        <LatestRow row={item} />
      </div>
    ),
    [observeRow, place.foot],
  )

  return (
    <OpenRows.Provider value={openRows}>
      <TranscriptReader.Provider value={reader}>
        <LatestRows.Provider value={latest}>
          <LegendList<TranscriptRow>
            ref={attach}
            data={data}
            keyExtractor={keyExtractor}
            getItemType={typeOf}
            // The space between rows is each row's own foot: the list places rows itself, so a CSS gap would not reach
            // them.
            renderItem={renderItem}
            estimatedItemSize={ESTIMATED_ROW_PX}
            initialScrollAtEnd={opening.end}
            {...(opening.end ? {} : { initialScrollIndex: { index: opening.index, viewOffset: opening.viewOffset } })}
            alwaysRender={everything ? { top: rows.length } : { keys: keep }}
            maintainScrollAtEnd={following ? FOLLOW_END : false}
            maintainScrollAtEndThreshold={1}
            maintainVisibleContentPosition={KEEP_IN_VIEW}
            onReady={() => {
              landed.current = true
              setReady(true)
            }}
            onStartReached={
              onEarlier &&
              (() => {
                if (landed.current && intent.current.released) onEarlier()
              })
            }
            onStartReachedThreshold={EARLIER_WITHIN}
            ListHeaderComponent={<div className={place.head}>{header}</div>}
            ListFooterComponent={<div ref={endSpace} className={TRANSCRIPT_END_SPACE_CLASS} />}
            contentContainerClassName={place.column}
            role="region"
            tabIndex={0}
            aria-label={translate('Conversation')}
            // Hidden until it has landed where it opens, so the jump there is never seen; then there at once.
            className={`w-full flex-1 min-h-0 min-w-0 overscroll-contain contain-content ${place.viewport} ${revealed ? '' : 'invisible opacity-0'}`}
          />
        </LatestRows.Provider>
        {jumpSlot === undefined ? (
          <ScrollToLatestButton working={working} active={away} onClick={() => toEnd(scrollMotion())} />
        ) : jumpSlot ? (
          createPortal(
            <ScrollToLatestButton working={working} active={away} onClick={() => toEnd(scrollMotion())} />,
            jumpSlot,
          )
        ) : null}
      </TranscriptReader.Provider>
    </OpenRows.Provider>
  )
}
