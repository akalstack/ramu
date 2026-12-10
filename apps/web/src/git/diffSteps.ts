import { useEffect, useRef, type RefObject } from 'react'

/** Previous and Next change in the diff on screen. ⌥↑/⌥↓ move lines in an editor, which a read-only diff never does. */
export const DIFF_STEP_KEYS = { previous: 'alt+up', next: 'alt+down' } as const
export type DiffStep = keyof typeof DIFF_STEP_KEYS

const EVENT = 'ramu:diff-step'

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
