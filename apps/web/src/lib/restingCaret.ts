/** How long after the last key, press or focus the text caret goes on blinking. */
export const CARET_REST_MS = 10_000

/**
 * Lets the text caret stand still once nobody types for a while. Each blink draws the window again, twice a second for
 * as long as it is left open, which was most of what an idle window cost. It stays visible, and blinks again at the
 * next key, press or change of focus. The mark sits on the field alone, so setting it restyles nothing else.
 */
export function installRestingCaret(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let resting: Element | null = null
  const rest = () => {
    resting = document.activeElement
    resting?.setAttribute('data-caret-rests', '')
  }
  const wake = () => {
    resting?.removeAttribute('data-caret-rests')
    resting = null
    clearTimeout(timer)
    timer = setTimeout(rest, CARET_REST_MS)
  }
  const events = ['keydown', 'pointerdown', 'focusin', 'input'] as const
  // On the window, ahead of the shortcuts, which end the event there.
  for (const event of events) window.addEventListener(event, wake, { capture: true, passive: true })
  wake()
  return () => {
    for (const event of events) window.removeEventListener(event, wake, { capture: true })
    clearTimeout(timer)
    resting?.removeAttribute('data-caret-rests')
  }
}
