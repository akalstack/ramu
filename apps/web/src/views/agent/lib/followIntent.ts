/**
 * Whether the reader let go of the latest output, decided from what they did rather than from where the transcript
 * is. The browser moves the view up by itself: rows above fold while a large block arrives below, and the scroll is
 * clamped in the same frame. Following stopped on such a move would not start again until the reader scrolled back
 * down, so only an upward move the reader caused counts here. Coming back is theirs too: the list's own scroll to the
 * end is heard a frame after it was made, by when the reader may have let go, so being at the end proves nothing.
 */
export type FollowIntent = {
  released: boolean
  /** Since letting go, the reader has turned back toward the end or taken hold again: only then does reaching it count. */
  returning: boolean
  lastTop: number
  pointerDown: boolean
  /** When the reader last pressed, clicked or used a key outside a text field: what they start scrolls with. */
  inputAt: number
  /** Where the reader was when the transcript was hidden, while it is. */
  hiddenTop: number | null
  /** A disclosure opened at the end is gliding there with what it opened, so the way back is not offered meanwhile. */
  headingToEnd: boolean
}

/** A press, click or key starts a scroll within a frame or two; anything later is not its doing. */
export const INPUT_SCROLL_MS = 300
/** How close to the end counts as at it. */
export const END_PX = 8
const MOVED_PX = 0.5

export const newFollowIntent = (top = 0): FollowIntent => ({
  released: false,
  returning: false,
  lastTop: top,
  pointerDown: false,
  inputAt: -Infinity,
  hiddenTop: null,
  headingToEnd: false,
})

function letGo(intent: FollowIntent) {
  intent.released = true
  intent.returning = false
}

/**
 * A wheel turned or a finger moved over the transcript, by `deltaY` as a wheel counts it. `releaseFollow` and the
 * scrollbar's thumb send the same wheel. Up lets go. Down turns back toward the end, and at it (`gap` is what is left below the view) follows
 * again: nothing scrolls there, so no scroll would say it, and a reader who opened a disclosure at the end has no other
 * way back to following until more arrives.
 */
export function gestured(intent: FollowIntent, deltaY: number, gap: number) {
  if (deltaY < 0) letGo(intent)
  else if (deltaY > 0) {
    if (gap <= END_PX) wentToEnd(intent)
    else intent.returning = true
  }
}

/** A press, a release of one, or a key outside a text field. */
export function pressed(intent: FollowIntent, now: number, pointer?: 'down' | 'up') {
  intent.inputAt = now
  if (pointer !== 'up') intent.returning = true
  if (pointer) intent.pointerDown = pointer === 'down'
}

/**
 * The reader asked for the end, by sending or with the way back to it. The press that asked is spent: the view moves
 * up for a moment as a sent message's row comes in, and read as that press's doing, Send left its message off screen.
 */
export function wentToEnd(intent: FollowIntent) {
  intent.released = false
  intent.headingToEnd = false
  intent.pointerDown = false
  intent.inputAt = -Infinity
}

/** The transcript moved. `gap` is what is left below the view. */
export function scrolled(intent: FollowIntent, top: number, gap: number, now: number) {
  const up = top < intent.lastTop - MOVED_PX
  intent.lastTop = top
  if (up) {
    // Dragging a selection, or a click or key that brings something above into view. A move that still
    // ends at the end is not leaving it: Send's own click shrinks the message box, which shifts the view up.
    if (gap <= END_PX) return
    if (intent.pointerDown || now - intent.inputAt < INPUT_SCROLL_MS) letGo(intent)
  } else if (gap <= END_PX && intent.returning) {
    intent.released = false
  }
}

/** The reader let go and is not at the end, so the way back to it is offered. `gap` is what is left below the view. */
export const awayFromEnd = (intent: FollowIntent, gap: number) =>
  intent.released && !intent.headingToEnd && gap > END_PX

/**
 * Where a shown view goes when its room for messages changes from `previous` to `room`: the window resized, or the
 * message box over its foot grew or shrank a line or its tray came or went. Following, the last line stays on the box's
 * edge, set in the frame that resized so it moves once and never bounces; let go, the lines being read stay where they
 * are (undefined). `contentHeight` is what scrolls, without the space kept for the box.
 */
export function resized(intent: FollowIntent, previous: number, room: number, contentHeight: number) {
  if (!previous || !room || previous === room || intent.released) return undefined
  const top = Math.max(0, contentHeight - room)
  intent.lastTop = top
  return top
}

/**
 * The reader pressed a disclosure in a row: a tool group, a turn's summary, a card's details. What opens grows below
 * what they pressed, so the list stops following: kept at the end, it would push the row they clicked up by the whole
 * opened part's height at once, and a streamed line would take the view off what they opened to read. Pressed at the
 * end, the view glides back there if the row stays in view (see `endShift`). Closing one leaves following as it was
 * (see `closedAt`).
 */
export function disclosed(intent: FollowIntent, opening: boolean) {
  if (opening) letGo(intent)
}

/** A disclosure was closed, with `gap` left below the view: with the end back in view, the reader is at it again. */
export function closedAt(intent: FollowIntent, gap: number) {
  if (gap <= END_PX) wentToEnd(intent)
}

/**
 * Where the view goes so the disclosure the reader pressed stays under the pointer: it was `was` from the view's top
 * when pressed and is `now` after its row resized. The view moves by the difference, within what it can scroll; a
 * closing part at the end can leave too little below to hold it, and the view stops at the end. Undefined when it has
 * not moved.
 */
export function heldPlace(intent: FollowIntent, scrollTop: number, was: number, now: number, maxTop: number) {
  if (Math.abs(now - was) <= MOVED_PX) return undefined
  const top = Math.min(Math.max(0, scrollTop + now - was), Math.max(0, maxTop))
  if (Math.abs(top - scrollTop) <= MOVED_PX) return undefined
  intent.lastTop = top
  return top
}

/**
 * The transcript's view measured `height`. A thread or chat kept open behind another one is hidden (display: none),
 * and a hidden box has no scroll position: the browser puts one back as it shows again, clamped to what it has laid out
 * by then (often well above where the reader was, or the top), and that move is nobody's. Returns where a view shown
 * again goes: the end while following, or the place the reader left.
 */
export function measured(intent: FollowIntent, height: number): number | 'end' | undefined {
  if (!height) {
    intent.hiddenTop ??= intent.lastTop
    return undefined
  }
  const top = intent.hiddenTop
  if (top === null) return undefined
  intent.hiddenTop = null
  intent.lastTop = top
  return intent.released ? top : 'end'
}
