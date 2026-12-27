/**
 * Who has a browser page or a screen, as the person is told. Every place that shows it (the row above the message box,
 * the desktop's pane, the phone's viewer) reads it here, so they never disagree. `free` covers a page nobody uses:
 * using it is all it takes, so nothing is said and nothing is offered. `reconnecting` is this device's own control,
 * kept for a moment while its connection comes back.
 */
export type ControlHolder = 'free' | 'agent' | 'you' | 'elsewhere' | 'reconnecting'

export function controlHolder(facts: {
  controller: 'human' | 'agent' | 'none'
  paused?: boolean
  /** False when another of the person's devices has it; absent from a host that does not say. */
  controlledHere?: boolean
  pausedHere?: boolean
}): ControlHolder {
  if (facts.controller !== 'human') return facts.controller === 'agent' ? 'agent' : 'free'
  if (facts.pausedHere) return 'reconnecting'
  if (facts.controlledHere === false) return 'elsewhere'
  return facts.paused ? 'reconnecting' : 'you'
}

/** Taking over is for a page or screen someone else really has. */
export const offersTakeOver = (holder: ControlHolder): boolean => holder === 'agent' || holder === 'elsewhere'

export type ControlledThing = 'page' | 'computer' | 'device'

const AGENT: Record<ControlledThing, string> = {
  page: 'Agent is using this page',
  computer: 'Agent is using this computer',
  device: 'Agent is using this test device',
}
const YOU: Record<ControlledThing, string> = {
  page: "You're using this page",
  computer: "You're using this computer",
  device: "You're using this test device",
}

/** What to say about who has it, or null when there is nothing to say. Copy keys are English source strings. */
export function controlText(holder: ControlHolder, thing: ControlledThing): string | null {
  if (holder === 'agent') return AGENT[thing]
  if (holder === 'you') return YOU[thing]
  if (holder === 'elsewhere') return 'In use on another device'
  return holder === 'reconnecting' ? 'Reconnecting…' : null
}

/** The same beside a page or screen in a list, where a connection coming back is not worth a word. */
export const controlRowText = (holder: ControlHolder, thing: ControlledThing): string | null =>
  holder === 'reconnecting' ? null : controlText(holder, thing)
