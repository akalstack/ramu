/*
 * The timing of what hovering a list row shows. Cards and tooltips share these delays, and the thread rows' cards also
 * share a group, so only one is open and moving along the list switches it without waiting the full delay again.
 */
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'

/** How long the pointer rests before the first card or tooltip shows. */
export const HOVER_OPEN_DELAY_MS = 600

/** The rest on another row that moves an open card there; long enough that crossing a row on the way to it does not. */
export const HOVER_SWITCH_DELAY_MS = 100

/** How long after the pointer leaves an open card stays, so it can be reached again. */
export const HOVER_CLOSE_DELAY_MS = 150

/** How long after one closes the next still shows without the full delay. */
export const HOVER_WARM_MS = 300

export function createHoverGroup() {
  let current: (() => void) | null = null
  let warmUntil = 0
  return {
    warm: () => current !== null || Date.now() < warmUntil,
    /** How long the pointer rests before a card shows: none right after one closed, a moment while one is still open. */
    delay: () => (current ? HOVER_SWITCH_DELAY_MS : Date.now() < warmUntil ? 0 : HOVER_OPEN_DELAY_MS),
    /** Takes the one open place, closing whichever card held it. */
    claim(replaced: () => void) {
      const previous = current
      current = replaced
      if (previous !== replaced) previous?.()
    },
    release(replaced: () => void) {
      if (current !== replaced) return
      current = null
      warmUntil = Date.now() + HOVER_WARM_MS
    },
    /** A press or a scroll ends the run: the next card waits the full delay. */
    cool() {
      warmUntil = 0
    },
  }
}

export interface HoverState {
  open: boolean
  /** Appears or goes without motion: moving from one card to the next, or getting out of the way. */
  instant: boolean
}

/**
 * One row's card. `watch` listens, only while the card is waiting or open, for what should put it away (a scroll, the
 * window losing focus) and returns how to stop.
 */
export function createHoverIntent(
  group: ReturnType<typeof createHoverGroup>,
  onChange: (state: HoverState) => void,
  watch?: (interrupt: () => void) => () => void,
  /** Asked when the wait ends: whether anything else, such as an open menu, has the person's attention. */
  clear: () => boolean = () => true,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let unwatch: (() => void) | undefined
  let open = false
  // The row was just pressed or its card dismissed: nothing shows again until the pointer or focus leaves it.
  let spent = false

  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const sync = () => {
    if (timer !== undefined || open) unwatch ??= watch?.(interrupt)
    else {
      unwatch?.()
      unwatch = undefined
    }
  }
  const close = (instant: boolean) => {
    cancel()
    if (open) {
      open = false
      group.release(replaced)
      onChange({ open: false, instant })
    }
    sync()
  }
  const replaced = () => close(true)
  const interrupt = () => {
    close(true)
    group.cool()
  }
  const leave = () => {
    spent = false
    cancel()
    sync()
  }
  return {
    /** The pointer moved on the row, or keyboard focus reached it: the wait starts over. */
    rest() {
      if (spent || open) return
      cancel()
      timer = setTimeout(() => {
        timer = undefined
        if (!clear()) return sync()
        const instant = group.warm()
        open = true
        group.claim(replaced)
        onChange({ open: true, instant })
        sync()
      }, group.delay())
      sync()
    },
    /** The pointer or focus left the row. An open card stays until `close`, so the pointer can move into it. */
    leave,
    dismiss() {
      spent = true
      interrupt()
    },
    // It goes as fast as the pointer left: a fading card would lie beside the next row's.
    close: () => close(true),
    interrupt,
  }
}

/** The thread rows' cards, wherever they are listed. */
const rows = createHoverGroup()

const CARD = '[data-slot="hover-card-content"]'
const nothingOpen = () => !document.querySelector('[role="menu"], [role="listbox"]:not([hidden] *)')
const types = (event: globalThis.KeyboardEvent) =>
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  (event.key.length === 1 || event.key === 'Backspace') &&
  !(event.target instanceof Element && event.target.closest(CARD))

/**
 * The hover card of one row: `triggerProps` go on the row, `open` and `onOpenChange` on the card's root. The card
 * library still closes it (its safe path into the card, Escape, blur); opening is decided here.
 */
export function useHoverIntent(
  blocked: boolean,
  {
    onNear,
    onFocusToo = false,
  }: {
    /** The pointer came to the row: what its card shows can be read while it rests there. */
    onNear?: () => void
    /** Keyboard focus opens the card as well, for one whose words are nowhere else. */
    onFocusToo?: boolean
  } = {},
) {
  const [state, setState] = useState<HoverState>({ open: false, instant: false })
  const row = useRef<Element | null>(null)
  const near = useRef(false)
  const controller = useRef<ReturnType<typeof createHoverIntent> | null>(null)
  const intent = () =>
    (controller.current ??= createHoverIntent(
      rows,
      setState,
      (interrupt) => {
        // Only a scroll that moves this row: a transcript following its agent scrolls all the time.
        const scrolled = (event: Event) => {
          if (row.current && event.target instanceof Node && event.target.contains(row.current)) interrupt()
        }
        const typed = (event: globalThis.KeyboardEvent) => {
          if (types(event)) interrupt()
        }
        document.addEventListener('scroll', scrolled, true)
        document.addEventListener('keydown', typed, true)
        window.addEventListener('blur', interrupt)
        return () => {
          document.removeEventListener('scroll', scrolled, true)
          document.removeEventListener('keydown', typed, true)
          window.removeEventListener('blur', interrupt)
        }
      },
      nothingOpen,
    ))
  const rest = (element: Element) => {
    if (blocked) return
    row.current = element
    if (!near.current) onNear?.()
    near.current = true
    intent().rest()
  }
  useEffect(() => {
    if (blocked) controller.current?.interrupt()
  }, [blocked])
  useEffect(() => () => controller.current?.interrupt(), [])
  return {
    open: state.open && !blocked,
    instant: state.instant,
    /** Puts the card away once something in it was pressed. */
    put: () => intent().interrupt(),
    onOpenChange(next: boolean, details: { reason: string; cancel: () => void }) {
      if (next) details.cancel()
      else if (details.reason === 'escape-key') intent().dismiss()
      else if (details.reason === 'outside-press') intent().interrupt()
      else intent().close()
    },
    triggerProps: {
      // Movement, not entering: rows scrolling under a still pointer are not someone resting on them.
      onPointerMove(event: PointerEvent<Element>) {
        // A held button is a drag or a selection passing over.
        if (event.pointerType === 'touch' || event.buttons) return
        // A button on the row is reached for to press it: the card would come up over it.
        const button = event.target instanceof Element && event.target.closest('button')
        if (button && button !== event.currentTarget && event.currentTarget.contains(button))
          return controller.current?.interrupt()
        rest(event.currentTarget)
      },
      onPointerLeave() {
        near.current = false
        intent().leave()
      },
      onPointerDown: () => intent().dismiss(),
      onFocus(event: FocusEvent<Element>) {
        if (onFocusToo && event.target === event.currentTarget && event.target.matches(':focus-visible'))
          rest(event.currentTarget)
      },
      onBlur(event: FocusEvent<Element>) {
        // Opening a thread moves focus to its composer: a row still under the pointer has not been left.
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover'))
          intent().leave()
      },
      onKeyDownCapture(event: KeyboardEvent<Element>) {
        if (event.key === 'Enter' || event.key === 'Escape') intent().dismiss()
      },
    },
  }
}
