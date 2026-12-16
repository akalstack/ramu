import type { ComputerSessionSummary } from './api'
import type { ComputerAction, ComputerModifier } from './computerBridge'
import type { LeaseRefusal } from './control/lease'

/** Who controls the computer, in the words every viewer shows. Copy keys are English source strings. */
export function computerControllerLabel(session: ComputerSessionSummary): string {
  if (session.interruption === 'local-input') return 'Paused while you use this computer’s mouse or keyboard'
  if (session.paused) return 'Control paused'
  if (session.controller.kind === 'human')
    return session.controlledHere === false
      ? 'Another of your devices has control'
      : 'You are using it. The agent picks it up again when it needs it and you have stopped.'
  if (session.controller.kind === 'agent') return 'The agent is using it'
  return session.released ? 'Handed back. Take over to use it again.' : 'Free to use'
}

/** The server refuses a take-over from a second device with this wording; the viewer then asks the controller instead. */
export const needsHandoff = (message: string): boolean => /handoff/i.test(message)

/** The host's words for each control refusal. Viewers recognise the ones a person's input can meet by these words. */
export const COMPUTER_REFUSALS: Record<LeaseRefusal, string> = {
  'human-controlled': 'The person is controlling this computer. Wait for them to give control back.',
  'agent-controlled': 'Another run controls this computer session.',
  'not-controller': 'This device does not control the computer.',
  'stale-generation': 'Control changed since this action was prepared. Observe the screen again.',
  'needs-observation': 'Observe the screen before acting.',
  paused: 'Computer input is paused until the person explicitly resumes control.',
  'handoff-required': 'Another device controls this computer. Request an explicit handoff.',
}
/** A person's input waits for the agent's last action to settle; the host refuses it meanwhile, before running it. */
export const COMPUTER_INPUT_BUSY = 'The agent is finishing its last action. Try again in a moment.'
/** Someone at the computer itself used its mouse or keyboard, so remote input stopped before it ran. */
export const COMPUTER_LOCAL_INPUT =
  'Someone is using this computer’s mouse or keyboard, so computer use paused. Give control back when they are done.'

/**
 * Why the host turned a person's input away before running it, or null for an error the viewer shows. `stale`: control
 * changed hands since the picture the input was aimed at; `busy`: the agent's last action is settling; `control`: this
 * device does not control the screen now, which the viewer's control line already says.
 */
export function computerInputRefusal(message: string): 'stale' | 'busy' | 'control' | null {
  // A desktop call's message can carry Electron's wrapper ahead of the host's own words.
  const has = (text: string) => message.endsWith(text)
  if (has(COMPUTER_REFUSALS['stale-generation'])) return 'stale'
  if (has(COMPUTER_INPUT_BUSY)) return 'busy'
  if (has(COMPUTER_REFUSALS['not-controller']) || has(COMPUTER_REFUSALS.paused) || has(COMPUTER_LOCAL_INPUT))
    return 'control'
  return null
}

/** How long a viewer waits for the agent's last action before sending the person's input again, and how often. */
const BUSY_WAIT_MS = 250
const BUSY_TRIES = 12

/**
 * Sends one input from the person and settles the refusals that are only control changing hands, so the viewer shows
 * nothing for them. Only refusals of input that never ran are handled: an input whose outcome is unknown is thrown and
 * never sent again. A stale picture is sent once more at the current generation, and only while this device still
 * controls the screen, so it never takes control from the agent or another device. Throws what the person should see.
 */
export async function sendComputerInput(options: {
  generation: number
  send(generation: number): Promise<unknown>
  /** The screen's control state as the host has it now. */
  session(): Promise<ComputerSessionSummary | null>
  wait?(ms: number): Promise<void>
}): Promise<void> {
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let generation = options.generation
  let reread = false
  let busy = 0
  for (;;) {
    try {
      await options.send(generation)
      return
    } catch (reason) {
      const refusal = computerInputRefusal(reason instanceof Error ? reason.message : String(reason))
      if (!refusal) throw reason
      if (refusal === 'control') return
      if (refusal === 'busy') {
        if (++busy > BUSY_TRIES) return
        await wait(BUSY_WAIT_MS)
        continue
      }
      if (reread) return
      reread = true
      const now = await options.session().catch(() => null)
      if (!now || now.paused || now.controller.kind !== 'human' || now.controlledHere !== true) return
      generation = now.generation
    }
  }
}

/** Where a tap or click lands on a frame drawn with `contain` inside a box: letterbox bars are outside the frame. */
export function frameOffset(
  touch: { x: number; y: number },
  box: { width: number; height: number },
  frame: { width: number; height: number },
): { x: number; y: number } | null {
  if (!(box.width > 0 && box.height > 0 && frame.width > 0 && frame.height > 0)) return null
  const fit = Math.min(box.width / frame.width, box.height / frame.height)
  const shown = { width: frame.width * fit, height: frame.height * fit }
  const left = (box.width - shown.width) / 2
  const top = (box.height - shown.height) / 2
  const x = touch.x - left
  const y = touch.y - top
  if (x < 0 || y < 0 || x > shown.width || y > shown.height) return null
  return {
    x: Math.min(frame.width - 1, Math.max(0, Math.round((x / shown.width) * frame.width))),
    y: Math.min(frame.height - 1, Math.max(0, Math.round((y / shown.height) * frame.height))),
  }
}

export type ComputerOs = 'macos' | 'linux' | 'windows'

/** How long a finger or button rests before it is a long press on a touch screen. */
export const LONG_PRESS_MS = 500

/** A press on the person's viewer as the long press it was, when the screen takes one. */
export function longPress(touch: boolean | undefined, heldMs: number): { longPressMs?: number } {
  return touch && heldMs >= LONG_PRESS_MS ? { longPressMs: Math.min(5000, Math.round(heldMs)) } : {}
}

/** The way to turn a device next, from the shape of the picture it shows now. */
export const turnedOrientation = (screen: { width: number; height: number }) =>
  screen.width > screen.height ? ('portrait' as const) : ('landscape-left' as const)

/** Keys every computer runtime presses by name; printable characters are typed instead. */
const NAMED_KEYS = new Set([
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'Escape',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
])

/**
 * One keystroke from the viewer's own keyboard, as the action for the remote computer. Command on a Mac and Control
 * elsewhere are the same shortcut, so they swap when the viewer and the computer differ. Returns null for keys the
 * computer cannot press (lone modifiers, dead keys, input-method composition).
 */
export function computerKeyAction(
  event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  os: { viewer?: ComputerOs; target?: ComputerOs } = {},
): ComputerAction | null {
  const { key } = event
  if (!key || ['Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Process', 'Unidentified', 'CapsLock'].includes(key))
    return null
  let { ctrlKey: control, metaKey: meta } = event
  const viewerMac = os.viewer === 'macos'
  const targetMac = os.target === 'macos'
  if (os.viewer && os.target && viewerMac !== targetMac) [control, meta] = [meta, control]
  const modifiers: ComputerModifier[] = [
    ...(control ? (['Control'] as const) : []),
    ...(event.altKey ? (['Alt'] as const) : []),
    ...(meta ? (['Meta'] as const) : []),
  ]
  const chord = modifiers.length > 0
  const withShift = (): ComputerModifier[] => (event.shiftKey ? [...modifiers, 'Shift'] : modifiers)
  if (NAMED_KEYS.has(key)) return { kind: 'key', key, ...(withShift().length ? { modifiers: withShift() } : {}) }
  if (key === ' ') return chord ? { kind: 'key', key: 'Space', modifiers: withShift() } : { kind: 'type', text: ' ' }
  if ([...key].length !== 1) return null
  if (!chord) return { kind: 'type', text: key }
  const letter = key.toLowerCase()
  return /^[a-z0-9]$/.test(letter) ? { kind: 'key', key: letter, modifiers: withShift() } : null
}

export type ComputerShortcut = { id: string; label: string; action: ComputerAction }

/** Keys a phone keyboard lacks, then the everyday shortcuts with the computer's own command key. */
export function computerShortcuts(os: ComputerOs | undefined): {
  keys: ComputerShortcut[]
  shortcuts: ComputerShortcut[]
} {
  const command: ComputerModifier = os === 'macos' ? 'Meta' : 'Control'
  const key = (id: string, label: string, name: string, modifiers?: ComputerModifier[]): ComputerShortcut => ({
    id,
    label,
    action: { kind: 'key', key: name, ...(modifiers ? { modifiers } : {}) },
  })
  return {
    keys: [
      key('escape', 'Esc', 'Escape'),
      key('tab', 'Tab', 'Tab'),
      key('enter', 'Enter', 'Enter'),
      key('backspace', 'Backspace', 'Backspace'),
      key('delete', 'Delete', 'Delete'),
      key('up', '↑', 'ArrowUp'),
      key('down', '↓', 'ArrowDown'),
      key('left', '←', 'ArrowLeft'),
      key('right', '→', 'ArrowRight'),
      key('home', 'Home', 'Home'),
      key('end', 'End', 'End'),
      key('pageUp', 'Page up', 'PageUp'),
      key('pageDown', 'Page down', 'PageDown'),
    ],
    shortcuts: [
      key('copy', 'Copy', 'c', [command]),
      key('paste', 'Paste', 'v', [command]),
      key('cut', 'Cut', 'x', [command]),
      key('undo', 'Undo', 'z', [command]),
      os === 'macos' ? key('redo', 'Redo', 'z', ['Meta', 'Shift']) : key('redo', 'Redo', 'y', ['Control']),
      key('selectAll', 'Select all', 'a', [command]),
      key('find', 'Find', 'f', [command]),
      key('switchApp', 'Switch app', 'Tab', [os === 'macos' ? 'Meta' : 'Alt']),
      key('closeWindow', 'Close window', 'w', [command]),
    ],
  }
}

/**
 * A test device's keys: the few a phone keyboard lacks, then the device's own buttons (Home, Back, the app switcher and
 * hiding the keyboard), which a computer's shortcuts would only confuse.
 */
export function testDeviceShortcuts(): { keys: ComputerShortcut[]; shortcuts: ComputerShortcut[] } {
  const key = (id: string, label: string, name: string): ComputerShortcut => ({
    id,
    label,
    action: { kind: 'key', key: name },
  })
  return {
    keys: [
      key('enter', 'Enter', 'Enter'),
      key('backspace', 'Backspace', 'Backspace'),
      key('tab', 'Tab', 'Tab'),
      key('up', '↑', 'ArrowUp'),
      key('down', '↓', 'ArrowDown'),
      key('left', '←', 'ArrowLeft'),
      key('right', '→', 'ArrowRight'),
    ],
    shortcuts: [...TEST_DEVICE_NAVIGATION, key('hideKeyboard', 'Hide keyboard', 'DismissKeyboard')],
  }
}

/**
 * The device's own controls, always in reach beside its screen: a mirrored iPhone has no edge to swipe from and no
 * buttons, so these stand in for the gestures and the hardware keys. The host turns Back into an iPhone's edge swipe.
 */
export const TEST_DEVICE_NAVIGATION: readonly ComputerShortcut[] = [
  { id: 'back', label: 'Back', action: { kind: 'key', key: 'Back' } },
  { id: 'home', label: 'Home screen', action: { kind: 'key', key: 'Home' } },
  { id: 'appSwitcher', label: 'App switcher', action: { kind: 'key', key: 'AppSwitcher' } },
  { id: 'lock', label: 'Lock screen', action: { kind: 'key', key: 'Lock' } },
]
