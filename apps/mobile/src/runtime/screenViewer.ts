import type { ScreenNextStep } from '@ramu/shared/screenViewerProblem'

/** What the phone does for a viewer's next step. */
export type ScreenStepAction =
  { kind: 'retry' } | { kind: 'reconnect' } | { kind: 'settings'; section: 'computer' | 'devices' } | { kind: 'close' }

export function screenStepAction(step: ScreenNextStep, device: boolean): ScreenStepAction {
  if (step === 'settings') return { kind: 'settings', section: device ? 'devices' : 'computer' }
  return { kind: step }
}
