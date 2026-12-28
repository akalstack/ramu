const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn'])

/** Whether a key press counts as a keyboard action; holding a modifier alone, before the pointer clicks, does not. */
export function isKeyboardAction(event: Pick<KeyboardEvent, 'key'>): boolean {
  return !MODIFIERS.has(event.key)
}

/** Keys that use or leave the control they are pressed on, unlike a shortcut or a letter. */
const FOCUS_KEYS = new Set(['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/**
 * Marks the document from a key press until the next pointer press, so what a key opens or closes (the palette, a
 * menu, a dialog) appears and goes at once: a shortcut used a hundred times a day must not wait on a fade
 * (motion.css, docs/contributing/ui.md). A pointer press is marked the same way until the keyboard moves or uses the
 * focus, because the browser starts showing keyboard focus on a clicked button as soon as any key is pressed, a
 * shortcut's too (styles.css).
 */
export function installKeyboardIntent(
  root: Pick<Element, 'setAttribute' | 'removeAttribute'> = document.documentElement,
  // On the window, ahead of the shortcuts, which end the event there.
  events: EventTarget = window,
): void {
  let byKey = false
  events.addEventListener(
    'keydown',
    (event) => {
      if (!isKeyboardAction(event as KeyboardEvent)) return
      root.setAttribute('data-keyboard-action', '')
      byKey = true
      if (FOCUS_KEYS.has((event as KeyboardEvent).key)) root.removeAttribute('data-pointer-action')
    },
    true,
  )
  // What a shortcut opened took the focus, so where it is now is the keyboard's.
  events.addEventListener(
    'focusin',
    () => {
      if (byKey) root.removeAttribute('data-pointer-action')
    },
    true,
  )
  events.addEventListener(
    'pointerdown',
    () => {
      byKey = false
      root.removeAttribute('data-keyboard-action')
      root.setAttribute('data-pointer-action', '')
    },
    true,
  )
}
