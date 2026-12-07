import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { LegendList, type LegendListRef, type MaintainScrollAtEndOptions } from '@legendapp/list/react'
import { attachNestedWheelLatch } from '../../../chat/wheelLatch'
import { t as translate, useLanguage } from '../../../i18n'
import { scrollMotion } from '../../../workspace/panelMotion'
import { NEAR_BOTTOM_PX } from '../constants'
import { awayFromEnd, gestured, measured, newFollowIntent, pressed, scrolled, wentToEnd } from '../lib/followIntent'
import { rowType, transcriptOpening, type TranscriptAnchor, type TranscriptRow } from '../lib/transcriptRows'
import { PANEL_TRANSCRIPT_CLASS, TRANSCRIPT_COLUMN_CLASS, TRANSCRIPT_VIEWPORT_CLASS } from '../styles'
import { ScrollToLatestButton } from './ScrollToLatestButton'
import { OpenRows } from '../lib/openRows'

/** Every way the end can move: new rows, rows growing as a reply streams or folding, and the viewport resizing. */
const FOLLOW_END = {
  animated: false,
  on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
} as const satisfies MaintainScrollAtEndOptions
/** Rows added above, and rows above taking their real height as they are drawn, leave the view where it is. */
const KEEP_IN_VIEW = { data: true, size: true }
/** Rows start at about this height until drawn; a turn is often taller. */
const ESTIMATED_ROW_PX = 160
/** The padding the reading column had at its top and bottom, drawn as the list's own header and footer. */
const FOOTER = <div aria-hidden className="h-7" />
/**
 * How the list sits in its place: the thread's centred reading column, or a sub-agent's conversation in the narrow
 * panel beside it. Both are turns spaced alike.
 */
const LAYOUT = {
  thread: { viewport: TRANSCRIPT_VIEWPORT_CLASS, column: TRANSCRIPT_COLUMN_CLASS },
  panel: { viewport: PANEL_TRANSCRIPT_CLASS, column: 'min-w-0' },
}

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
const rowKeyOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-transcript-row]')?.dataset
    .transcriptRow
const keyOf = (row: TranscriptRow) => row.key
const typeOf = (row: TranscriptRow) => rowType(row.key)

/**
 * The thread's transcript, drawn as a virtualized list: only the rows near the view are in the page. It opens at the
 * end, or where the reader left it, and stays hidden until it has landed there. It keeps the latest output in view
 * while the reader is at the end and lets go only when they move away themselves (see followIntent), and rows added
 * above, such as earlier turns, leave what is being read where it is.
 *
 * Rows that are kept in the page while off screen: every row while `everything` is set (Find searches the page),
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
  scrollToEnd,
  onViewport,
  layout = 'thread',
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
  /** Receives the action that scrolls to the end and follows from there. */
  scrollToEnd?: Ref<() => void>
  onViewport?: (element: HTMLDivElement | null) => void
  layout?: keyof typeof LAYOUT
}) {
  useLanguage()
  const list = useRef<LegendListRef | null>(null)
  const [opening] = useState(() => transcriptOpening(rows, initial))
  const intent = useRef({ ...newFollowIntent(), released: !opening.end })
  const [following, setFollowing] = useState(opening.end)
  const [away, setAway] = useState(false)
  const [ready, setReady] = useState(false)
  const landed = useRef(false)
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [touched, setTouched] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  // What the reader opened in this conversation, kept while it is open however often its rows are drawn again.
  const [openRows] = useState(() => new Map<string, boolean>())

  // Heard on the way down from the document, so the reader's part is known before the list hears the scroll.
  useLayoutEffect(() => {
    if (!viewport) return
    const state = intent.current
    state.lastTop = viewport.scrollTop
    const gap = () => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    const sync = () => {
      setFollowing(!state.released)
      setAway(awayFromEnd(state, gap()))
    }
    const inside = (event: Event) => event.target instanceof Node && viewport.contains(event.target)
    const onWheel = (event: WheelEvent) => {
      if (!inside(event) || event.ctrlKey) return
      gestured(state, { kind: 'wheel', deltaY: event.deltaY })
      sync()
    }
    const onTouch = (event: Event) => {
      if (!inside(event)) return
      gestured(state, { kind: 'touch' })
      sync()
    }
    const onScroll = (event: Event) => {
      // The scroll the browser makes as a hidden view shows again is put right below, not taken as where it was read.
      if (event.target !== viewport || state.hiddenTop !== null) return
      const left = gap()
      scrolled(state, viewport.scrollTop, left, performance.now())
      if (stick) stick.current = left < NEAR_BOTTOM_PX
      const reading = anchor && list.current?.anchorVisibleContent({ hold: false })
      if (anchor && reading) anchor.current = reading
      sync()
    }
    const onDown = () => pressed(state, performance.now(), 'down')
    const onUp = () => pressed(state, performance.now(), 'up')
    const onKey = (event: KeyboardEvent) => {
      if (!editable(event.target)) pressed(state, performance.now())
    }
    // Heard after that scroll, before the frame is painted, so the view never shows where the browser put it.
    const visibility = new ResizeObserver(() => {
      // A list drawn hidden lands where it opens by itself once shown.
      if (!landed.current) return
      const place = measured(state, viewport.clientHeight)
      if (place === 'end') void list.current?.scrollToEnd({ animated: false })
      else if (place !== undefined) viewport.scrollTop = place
      if (place !== undefined) sync()
    })
    visibility.observe(viewport)
    const listen = { capture: true, passive: true }
    const detachLatch = attachNestedWheelLatch(viewport)
    document.addEventListener('wheel', onWheel, listen)
    document.addEventListener('touchmove', onTouch, listen)
    document.addEventListener('scroll', onScroll, listen)
    window.addEventListener('pointerdown', onDown, listen)
    window.addEventListener('pointerup', onUp, listen)
    window.addEventListener('pointercancel', onUp, listen)
    document.addEventListener('keydown', onKey, listen)
    // Growth while the reader is away shows the button even though nothing scrolled.
    const stopSizes = list.current?.getState().listen('totalSize', sync)
    // The list lets go of the end by itself on a move it took for the reader's (the browser clamping the scroll as
    // rows fold); only the reader lets go here, so it goes back.
    const stopFollow = list.current?.getState().listen('isFollowingEnd', (value) => {
      if (!value && !state.released) void list.current?.scrollToEnd({ animated: false })
    })
    return () => {
      visibility.disconnect()
      detachLatch()
      document.removeEventListener('wheel', onWheel, listen)
      document.removeEventListener('touchmove', onTouch, listen)
      document.removeEventListener('scroll', onScroll, listen)
      window.removeEventListener('pointerdown', onDown, listen)
      window.removeEventListener('pointerup', onUp, listen)
      window.removeEventListener('pointercancel', onUp, listen)
      document.removeEventListener('keydown', onKey, listen)
      stopSizes?.()
      stopFollow?.()
    }
  }, [viewport, stick, anchor])

  // Back at the end after the list stopped following (content shrank to meet the view, say): it follows again.
  useLayoutEffect(() => {
    if (following && list.current && !list.current.getState().isFollowingEnd)
      void list.current.scrollToEnd({ animated: false })
  }, [following])

  const toEnd = (behavior: ScrollBehavior) => {
    wentToEnd(intent.current)
    setFollowing(true)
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
  const keep = [
    ...touched,
    ...(pinned ? [pinned] : []),
    ...(spanned.length ? rows.slice(Math.min(...spanned), Math.max(...spanned) + 1).map(keyOf) : []),
  ]

  return (
    <OpenRows.Provider value={openRows}>
      <LegendList<TranscriptRow>
        ref={attach}
        data={rows}
        keyExtractor={keyOf}
        getItemType={typeOf}
        // The space between rows: the list places rows itself, so a CSS gap would not reach them, and its own gap
        // leaves one more below the last row.
        renderItem={({ item, index }) => (
          <div data-transcript-row={item.key} className={index ? 'min-w-0 pt-3.5' : 'min-w-0'}>
            {item.render()}
          </div>
        )}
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
        ListHeaderComponent={<div className="pt-3">{header}</div>}
        ListFooterComponent={FOOTER}
        contentContainerClassName={place.column}
        role="region"
        tabIndex={0}
        aria-label={translate('Conversation')}
        // Hidden until it has landed where it opens, so the jump there is never seen.
        className={`size-full min-h-0 min-w-0 overscroll-contain contain-content ${place.viewport} ${ready ? '' : 'invisible'}`}
      />
      <ScrollToLatestButton working={working} active={away} onClick={() => toEnd(scrollMotion())} />
    </OpenRows.Provider>
  )
}
