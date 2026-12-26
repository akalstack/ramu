import { useEffect, useRef, type RefObject } from 'react'

/** Previous and Next change in the diff on screen. ⌥↑/⌥↓ move lines in an editor, which a read-only diff never does. */
export const DIFF_STEP_KEYS = { previous: 'alt+up', next: 'alt+down' } as const
export type DiffStep = keyof typeof DIFF_STEP_KEYS
/** Ticks or unticks the file at the top of a review, going to the next unviewed one on a tick. */
export const VIEWED_KEYS = 'alt+v'

const EVENT = 'ramu:diff-step'
const VIEWED_EVENT = 'ramu:diff-viewed'

interface Focus {
  closest(selector: string): unknown
}
interface Candidate {
  checkVisibility(): boolean
  contains(node: unknown): boolean
}

/**
 * The diff a step moves in: the one holding focus, else the first one shown. None while focus is in a field, where
 * ⌥↑/⌥↓ move the caret, unless that field is the diff's own editor.
 */
export function diffStepTarget<T extends Candidate>(diffs: Iterable<T>, focus: Focus | null): T | undefined {
  if (
    focus?.closest('input, textarea, select, [contenteditable="true"], .xterm') &&
    (!focus.closest('.monaco-diff-editor') || focus.closest('.review-inline-zone'))
  )
    return undefined
  const shown = [...diffs].filter((diff) => diff.checkVisibility())
  return shown.find((diff) => focus && diff.contains(focus)) ?? shown[0]
}

// A diff that steps through its changes marks its root with `data-diff-steps` and listens with `useDiffSteps`.
const target = () => diffStepTarget(document.querySelectorAll<HTMLElement>('[data-diff-steps]'), document.activeElement)

export const canStepDiff = () => !!target()

export function stepDiff(direction: DiffStep) {
  target()?.dispatchEvent(new CustomEvent<DiffStep>(EVENT, { detail: direction }))
}

// A view that also keeps Viewed ticks says so, so the shortcut is offered only where it does something.
const viewedTarget = () =>
  diffStepTarget(document.querySelectorAll<HTMLElement>('[data-diff-viewed]'), document.activeElement)
export const canMarkViewed = () => !!viewedTarget()
export function markDiffViewed() {
  viewedTarget()?.dispatchEvent(new CustomEvent(VIEWED_EVENT))
}

/** Runs `onToggle` when the shortcut ticks a file in the review `node` holds. */
export function useDiffViewed(node: RefObject<HTMLElement | null>, onToggle: () => void) {
  const handler = useRef(onToggle)
  handler.current = onToggle
  // After every render: a view draws its loading line first, and its root only once the files are in.
  useEffect(() => {
    const element = node.current
    if (!element) return
    element.dataset.diffViewed = ''
    const toggle = () => handler.current()
    element.addEventListener(VIEWED_EVENT, toggle)
    return () => element.removeEventListener(VIEWED_EVENT, toggle)
  })
}

/**
 * The change a step goes to, from where the reader is: the neighbour of the one last stepped to while that is still in
 * view, else the first one below or above the top of what is being read. Null when the file has none left that way.
 * `tops` are the changes' distances below that line, in order, and `room` how far below it still shows.
 */
export function changeToStep(tops: readonly number[], last: number, room: number, direction: DiffStep): number | null {
  const lastTop = tops[last]
  // A pixel of rounding must not make the change just stepped to count as scrolled past.
  const inView = lastTop !== undefined && lastTop >= -1 && lastTop < room
  const next =
    direction === 'next'
      ? inView
        ? last + 1
        : tops.findIndex((top) => top >= -1)
      : inView
        ? last - 1
        : tops.findLastIndex((top) => top < -1)
  return next >= 0 && next < tops.length ? next : null
}

/**
 * The file a step past a file's last (or first) change goes on to, or null at the end of the list. Files already ticked
 * as viewed are passed over, unless the reader is in one and nothing unread is left that way.
 */
export function fileToStep(
  files: readonly { id: string }[],
  viewed: ReadonlySet<string>,
  from: string,
  direction: DiffStep,
): string | null {
  const at = files.findIndex((file) => file.id === from)
  if (at < 0) return null
  const ahead = direction === 'next' ? files.slice(at + 1) : files.slice(0, at).reverse()
  return (ahead.find((file) => !viewed.has(file.id)) ?? (viewed.has(from) ? ahead[0] : undefined))?.id ?? null
}

/** The file of a stacked review to act on: the one holding focus while it shows, else the first one below `top`. */
export function fileInView(root: HTMLElement, selector: string, top: number): HTMLElement | null {
  const focused = document.activeElement?.closest<HTMLElement>(selector)
  if (focused && root.contains(focused)) {
    // Scrolled away, the file with focus is no longer the one being read.
    const { top: start, bottom } = focused.getBoundingClientRect()
    if (bottom > top + 40 && start < window.innerHeight) return focused
  }
  return (
    [...root.querySelectorAll<HTMLElement>(selector)].find(
      (node) => node.checkVisibility() && node.getBoundingClientRect().bottom > top + 40,
    ) ?? null
  )
}

/** Runs `onStep` when the shortcut steps through the diff `node` holds. */
export function useDiffSteps(node: RefObject<HTMLElement | null>, onStep: (direction: DiffStep) => void) {
  const handler = useRef(onStep)
  handler.current = onStep
  useEffect(() => {
    const element = node.current
    if (!element) return
    const step = (event: Event) => handler.current((event as CustomEvent<DiffStep>).detail)
    element.addEventListener(EVENT, step)
    return () => element.removeEventListener(EVENT, step)
  }, [node])
}
