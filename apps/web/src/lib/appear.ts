import { useLayoutEffect, useRef, useState } from 'react'
import { byKeyboard, motionOff } from './spring'

/** `still` is there without having opened in front of the person, such as the summary of a thread just switched to. */
export type AppearPhase = 'gone' | 'still' | 'arriving' | 'leaving'
export type Appearance = { open: boolean; visible: boolean; phase: AppearPhase }

/** What a surface does next. Only opening or closing it in view moves it; coming into view with its page does not. */
export function nextAppearance(last: Appearance, open: boolean, visible: boolean): Appearance {
  if (last.open === open && last.visible === visible) return last
  const phase = !visible
    ? 'gone'
    : !last.visible
      ? open
        ? 'still'
        : 'gone'
      : open
        ? 'arriving'
        : last.phase === 'gone'
          ? 'gone'
          : 'leaving'
  return { open, visible, phase }
}

/**
 * Opens and closes a surface that lies over content and has no Base UI part to do it: it stays mounted while it leaves.
 * Spread `props` on it; motion.css moves what carries `data-appear`, and turning it around midway starts from where it is.
 */
export function useAppear<T extends HTMLElement>(open: boolean, visible = true) {
  const ref = useRef<T>(null)
  const [state, setState] = useState<Appearance>(() => ({ open, visible, phase: open && visible ? 'still' : 'gone' }))
  const next = nextAppearance(state, open, visible)
  if (next !== state) setState(next)
  const { phase } = next
  useLayoutEffect(() => {
    if (phase !== 'leaving') return
    let current = true
    const gone = () => {
      if (current) setState((last) => (last.phase === 'leaving' ? { ...last, phase: 'gone' } : last))
    }
    const moves = motionOff() || byKeyboard() ? [] : (ref.current?.getAnimations() ?? [])
    if (moves.length) void Promise.allSettled(moves.map((move) => move.finished)).then(gone)
    else gone()
    return () => {
      current = false
    }
  }, [phase])
  return { shown: phase !== 'gone', props: { ref, 'data-appear': phase, inert: phase === 'leaving' } }
}
