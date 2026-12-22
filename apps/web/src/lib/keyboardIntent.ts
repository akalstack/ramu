const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn'])

/** Whether a key press counts as a keyboard action; holding a modifier alone, before the pointer clicks, does not. */
export function isKeyboardAction(event: Pick<KeyboardEvent, 'key'>): boolean {
  return !MODIFIERS.has(event.key)
}

/**
 * Marks the document from a key press until the next pointer press, so what a key opens or closes (the palette, a
 * menu, a dialog) appears and goes at once: a shortcut used a hundred times a day must not wait on a fade
 * (motion.css, docs/contributing/ui.md).
 */
export function installKeyboardIntent(
  root: Pick<Element, 'setAttribute' | 'removeAttribute'> = document.documentElement,
  // On the window, ahead of the shortcuts, which end the event there.
  events: EventTarget = window,
): void {
  events.addEventListener(
    'keydown',
    (event) => {
      if (isKeyboardAction(event as KeyboardEvent)) root.setAttribute('data-keyboard-action', '')
    },
    true,
  )
  events.addEventListener('pointerdown', () => root.removeAttribute('data-keyboard-action'), true)
}
