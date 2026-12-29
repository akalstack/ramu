import { byKeyboard, motionOff, offsetNow, settle, springFrom, springOut } from '../lib/spring'

/**
 * How the sidebar opens and closes: the layout lands in one step, then it slides over from its edge while the chat's
 * reading column glides to its new middle. Both only move on the compositor, so a long transcript, a terminal and an
 * editor lay out once per toggle instead of once per frame. The workspace panel opens and closes at once.
 */
type Slide = { axis: 'x' | 'y'; distance: number }

const still = () => motionOff() || byKeyboard()
const along = (axis: 'x' | 'y', distance: number) => (axis === 'x' ? { x: distance } : { y: distance })

/** Slides panes in from `distance` away, or on from where a slide out had taken them. */
export function slideIn(elements: readonly (Element | null | undefined)[], { axis, distance }: Slide) {
  for (const element of elements) {
    if (!element) continue
    if (still()) settle(element)
    else springFrom(element, along(axis, offsetNow(element)[axis] || distance))
  }
}

/** Slides a pane out, then runs `done`, which hides it. */
export function slideOut(element: Element, { axis, distance }: Slide, done: () => void) {
  if (still()) {
    settle(element)
    done()
  } else springOut(element, along(axis, distance), done)
}

const COLUMN_PARTS = ':is(.transcript-frame, .composer-dock)'
/**
 * The parts of the shown chat that sit on its centred reading column. One that made room for the summary is placed by the
 * summary's card instead of the middle, so the sidebar hardly moves it and it does not glide.
 */
const COLUMN = `.task-pane[data-panel-visible] .main-chat:not([data-beside-chat], [data-chat-room]) ${COLUMN_PARTS}`
/** The same parts once the chat has made room. */
const PLACED = `.task-pane[data-panel-visible] .main-chat[data-chat-room] ${COLUMN_PARTS}`

/** Ends a glide of a reading column that has made room for the summary, so its text is never under the card. */
export function settleColumn() {
  for (const part of document.querySelectorAll(PLACED)) settle(part)
}

/**
 * Glides the reading column from where it was, `distance` to the side, to the middle it has now. A column that grew
 * starts at the pane's near edge instead of behind it, so no line is cut.
 */
export function glideColumn(distance: number) {
  if (still()) return
  // The room beside the column is left to CSS, since measuring it here would lay the transcript out an extra time.
  const edge = 'min(0px, (var(--chat-column-width) - 100%) / 2)'
  for (const part of document.querySelectorAll(COLUMN))
    springFrom(part, { x: `max(${edge}, ${offsetNow(part).x + distance}px)` })
}
