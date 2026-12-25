const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn'])

/** Whether a key press counts as a keyboard action; holding a modifier alone, before the pointer clicks, does not. */
export function isKeyboardAction(event: Pick<KeyboardEvent, 'key'>): boolean {
  return !MODIFIERS.has(event.key)
}

/**
 * Marks the document from a key press until the next pointer press, so what a key opens or closes (the palette, a
 * menu, a dialog) appears and goes at once: a shortcut used a hundred times a day must not wait on a fade
 * (motion.css, docs/contributing/ui.md). A pointer press is marked the same way until the next key press, because
 * the browser starts showing keyboard focus on a clicked button as soon as a modifier such as Shift is held
 * (styles.css).
 */
export function installKeyboardIntent(
  root: Pick<Element, 'setAttribute' | 'removeAttribute'> = document.documentElement,
  // On the window, ahead of the shortcuts, which end the event there.
  events: EventTarget = window,
): void {
  events.addEventListener(
    'keydown',
    (event) => {
      if (!isKeyboardAction(event as KeyboardEvent)) return
      root.setAttribute('data-keyboard-action', '')
      root.removeAttribute('data-pointer-action')
    },
    true,
  )
  events.addEventListener(
    'pointerdown',
    () => {
      root.removeAttribute('data-keyboard-action')
      root.setAttribute('data-pointer-action', '')
    },
    true,
  )
}
