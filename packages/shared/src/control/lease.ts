// One controller at a time over a shared target (a browser tab or a computer session): the agent, one human device,
// or nobody. Every change of owner advances a generation, so queued agent work, element references and observations
// from an earlier owner can be told apart from current ones. Pure state; the runtime does the actual input and capture.

export type Controller = { kind: 'none' } | { kind: 'agent'; runId: string } | { kind: 'human'; deviceId: string }

export interface LeaseState {
  controller: Controller
  /** Advances on every ownership change. */
  generation: number
  /** The target's input is paused because the human controller disconnected; nobody drives it until a handoff. */
  paused: boolean
  /** Agent work admitted for the current generation and not yet settled. */
  inFlight: number
  /** Work admitted under an earlier owner that has not settled yet; human input waits for it. */
  draining: number
  /** Whether a fresh observation was made since the agent last gained control. */
  observed: boolean
  /**
   * A person handed the target back. Their input no longer takes it, even once nobody drives it: only their explicit
   * Take over does. The agent is not held back by this.
   */
  released: boolean
}

export const initialLease = (): LeaseState => ({
  controller: { kind: 'none' },
  generation: 0,
  paused: false,
  inFlight: 0,
  draining: 0,
  observed: false,
  released: false,
})

export type LeaseRefusal =
  | 'human-controlled'
  | 'agent-controlled'
  | 'not-controller'
  | 'stale-generation'
  | 'needs-observation'
  | 'paused'
  | 'handoff-required'

export type LeaseResult = { ok: true; state: LeaseState } | { ok: false; refused: LeaseRefusal }

const refuse = (refused: LeaseRefusal): LeaseResult => ({ ok: false, refused })
const advance = (state: LeaseState, controller: Controller, patch: Partial<LeaseState> = {}): LeaseState => ({
  ...state,
  controller,
  generation: state.generation + 1,
  paused: false,
  inFlight: 0,
  draining: state.draining + state.inFlight,
  observed: false,
  ...patch,
})

/** The target goes to an agent run, which observes before it acts. A person's own hand-back is `handBack`. */
export function giveToAgent(state: LeaseState, deviceId: string, runId: string): LeaseResult {
  if (state.controller.kind === 'human' && state.controller.deviceId !== deviceId) return refuse('handoff-required')
  return { ok: true, state: advance(state, { kind: 'agent', runId }) }
}

/**
 * A person hands the target back, to an agent run or, with none, to nobody. Refused to a device other than the one in
 * control. Handing back what they held keeps it from being taken again by stray or late input.
 */
export function handBack(state: LeaseState, deviceId: string, runId: string | null): LeaseResult {
  if (state.controller.kind === 'human' && state.controller.deviceId !== deviceId) return refuse('handoff-required')
  const released = state.released || state.controller.kind === 'human'
  return { ok: true, state: advance(state, runId ? { kind: 'agent', runId } : { kind: 'none' }, { released }) }
}

/** A person's input takes a target nobody drives, so viewing and using are one step, unless they handed it back. */
export const takenByUse = (state: LeaseState): boolean => state.controller.kind === 'none' && !state.released

/**
 * A person takes control from any of their devices, including from another device that has it: the agent's queued work
 * and the other device's input are dropped (in-flight count resets for the new generation), and the device that lost
 * control sees the new generation and says so. The agent's actions are refused until release.
 */
export function takeControl(state: LeaseState, deviceId: string): LeaseResult {
  const owner = state.controller
  if (owner.kind === 'human' && owner.deviceId === deviceId && !state.paused) return { ok: true, state }
  return { ok: true, state: advance(state, { kind: 'human', deviceId }, { released: false }) }
}

/**
 * The controlling human device hands the target to another device after that device asked for it. Only the current
 * controller can do this; the new owner starts at a new generation, with nothing carried over.
 */
export function handOff(state: LeaseState, fromDeviceId: string, toDeviceId: string): LeaseResult {
  if (state.controller.kind !== 'human' || state.controller.deviceId !== fromDeviceId) return refuse('not-controller')
  return { ok: true, state: advance(state, { kind: 'human', deviceId: toDeviceId }) }
}

/** The human controller disconnected: input pauses. Control is never handed back to the agent automatically. */
export function controllerDisconnected(state: LeaseState, deviceId: string): LeaseState {
  if (state.controller.kind !== 'human' || state.controller.deviceId !== deviceId) return state
  return {
    ...state,
    paused: true,
    generation: state.generation + 1,
    inFlight: 0,
    draining: state.draining + state.inFlight,
  }
}

/** A run ends or is stopped: its lease and pending operations are revoked. */
export function revokeAgent(state: LeaseState, runId: string): LeaseState {
  if (state.controller.kind !== 'agent' || state.controller.runId !== runId) return state
  return advance(state, { kind: 'none' })
}

/** Agent observations are always allowed within a grant; they also satisfy the post-release observation rule. */
export function observed(state: LeaseState, runId: string): LeaseState {
  return state.controller.kind === 'agent' && state.controller.runId === runId ? { ...state, observed: true } : state
}

/**
 * Admits one agent mutation. It must come from the current run at the current generation, after an observation, and
 * never while a human controls the target or input is paused.
 */
export function admitAgentAction(state: LeaseState, runId: string, generation: number): LeaseResult {
  if (state.paused) return refuse('paused')
  if (state.controller.kind === 'human') return refuse('human-controlled')
  if (state.controller.kind !== 'agent' || state.controller.runId !== runId) return refuse('agent-controlled')
  if (generation !== state.generation) return refuse('stale-generation')
  if (!state.observed) return refuse('needs-observation')
  return { ok: true, state: { ...state, inFlight: state.inFlight + 1 } }
}

/** An admitted action settled. One from an earlier owner drains that backlog instead of touching the current count. */
export function settleAgentAction(state: LeaseState, generation: number): LeaseState {
  if (generation === state.generation) return state.inFlight > 0 ? { ...state, inFlight: state.inFlight - 1 } : state
  return state.draining > 0 ? { ...state, draining: state.draining - 1 } : state
}

/** Human input is accepted only from the controlling device, at the current generation, while not paused. */
export function admitHumanInput(state: LeaseState, deviceId: string, generation: number): LeaseResult {
  if (state.paused) return refuse('paused')
  if (state.controller.kind !== 'human' || state.controller.deviceId !== deviceId) return refuse('not-controller')
  if (generation !== state.generation) return refuse('stale-generation')
  return { ok: true, state }
}

/** Human input can start once the agent's in-flight work for the old generation has settled. */
export const humanInputReady = (state: LeaseState): boolean =>
  state.controller.kind === 'human' && !state.paused && state.inFlight === 0 && state.draining === 0
