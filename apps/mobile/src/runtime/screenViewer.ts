import type { ScreenNextStep } from '@ramu/shared/screenViewerProblem'

/** What the phone does for a viewer's next step. */
export type ScreenStepAction =
  { kind: 'retry' } | { kind: 'reconnect' } | { kind: 'settings'; section: 'computer' | 'devices' } | { kind: 'close' }

export function screenStepAction(step: ScreenNextStep, device: boolean): ScreenStepAction {
  if (step === 'settings') return { kind: 'settings', section: device ? 'devices' : 'computer' }
  return { kind: step }
}

/**
 * The toolbar's control toggle: Take over while the agent or another device has the screen, Let the agent continue
 * while this phone has it (drawn as on), and nothing while nobody has it (the first touch takes it) or the phone may
 * only watch. Waiting for the device in control to allow it leaves it disabled.
 */
export function controlToggle(state: {
  viewOnly: boolean
  /** This phone may use the host's computer and test devices. */
  allowed: boolean
  /** The agent or another device has the screen. */
  takeable: boolean
  inControl: boolean
  asked: boolean
}): { action: 'take' | 'release'; label: string; selected: boolean; disabled: boolean } | null {
  if (state.viewOnly) return null
  if (state.inControl) return { action: 'release', label: 'Let the agent continue', selected: true, disabled: false }
  if (!state.allowed || !state.takeable) return null
  return { action: 'take', label: 'Take over', selected: false, disabled: state.asked }
}

/**
 * Whether the line under the toolbar says who has the screen. Using it yourself, or a free screen, needs no words: the
 * toggle shows it, and the screen keeps the height.
 */
export const showsControlLine = (state: { viewOnly: boolean; free: boolean; inControl: boolean; asked: boolean }) =>
  state.viewOnly || state.asked || (!state.free && !state.inControl)
