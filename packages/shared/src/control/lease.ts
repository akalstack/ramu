// One controller at a time over a shared target (a browser tab or a computer session): the agent, one human device,
// or nobody. Every change of owner advances a generation, so queued agent work, element references and observations
// from an earlier owner can be told apart from current ones. Pure state; the runtime does the actual input and capture.

export type Controller = { kind: 'none' } | { kind: 'agent'; runId: string } | { kind: 'human'; deviceId: string }

export interface LeaseState {
  controller: Controller
  /** Advances on every ownership change. */
  generation: number
  /**
   * The human controller's device lost its connection. It keeps the target, unused, until it is back
   * (`controllerReturned`) or the wait for it is over (`controllerLeft`).
   */
  paused: boolean
  /**
   * The agent holds the target but has stopped using it for a while, so a person takes it just by using it. The agent
   * carries on where it was if nobody has.
   */
  quiet: boolean
  /** Agent work admitted for the current generation and not yet settled. */
  inFlight: number
  /** Work admitted under an earlier owner that has not settled yet; human input waits for it. */
  draining: number
  /** Whether a fresh observation was made since the agent last gained control. */
  observed: boolean
  /**
   * A person handed the target back a moment ago, so input of theirs that arrives late does not take it again. It lasts
   * HAND_BACK_MS at most: after that a target nobody uses is free like any other. The agent is not held back by this.
   */
  released: boolean
}

export const initialLease = (): LeaseState => ({
  controller: { kind: 'none' },
  generation: 0,
  paused: false,
  quiet: false,
  inFlight: 0,
  draining: 0,
  observed: false,
  released: false,
})

/** How long after its last action an agent still counts as using a target: long enough to cover the step between two. */
export const AGENT_QUIET_MS = 10_000
/** How long a person's device that lost its connection keeps the target, on top of the time taken to notice. */
export const RECONNECT_MS = 10_000
/** How long input that arrives after a hand-back is taken for late rather than meant. */
export const HAND_BACK_MS = 3_000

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
  quiet: false,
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

/** Work admitted under this or an earlier owner has not settled yet. */
const working = (state: LeaseState) => state.inFlight > 0 || state.draining > 0

/**
 * A person's input takes a target nobody uses, so viewing and using are one step: one without an owner, or one its
 * agent has gone quiet on. Input that arrives late after a hand-back does not.
 */
export const takenByUse = (state: LeaseState): boolean =>
  !state.released && (state.controller.kind === 'none' || (state.quiet && !working(state)))

/** The agent stopped using the target, or waits for the person. Its own next action still finds what it last saw. */
export function agentQuiet(state: LeaseState, runId?: string): LeaseState {
  const owner = state.controller
  if (owner.kind !== 'agent' || state.quiet || working(state) || (runId !== undefined && owner.runId !== runId))
    return state
  return { ...state, quiet: true, released: false }
}

/** The run that holds the target uses it again. */
export function agentBack(state: LeaseState, runId: string): LeaseState {
  return state.quiet && state.controller.kind === 'agent' && state.controller.runId === runId
    ? { ...state, quiet: false }
    : state
}

/**
 * What time alone changes: how long until it does, counted from the last use, and the state it then has. Null while
 * nothing is due. An agent goes quiet, a device that stayed away loses the target, and a hand-back stops being recent.
 */
export function leaseLapse(state: LeaseState): { ms: number; next: LeaseState } | null {
  if (working(state)) return null
  const owner = state.controller
  if (owner.kind === 'agent') return state.quiet ? null : { ms: AGENT_QUIET_MS, next: agentQuiet(state) }
  if (owner.kind === 'human') return state.paused ? { ms: RECONNECT_MS, next: controllerLeft(state) } : null
  return state.released ? { ms: HAND_BACK_MS, next: { ...state, released: false } } : null
}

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

/** The human controller disconnected: its input stops, and the target waits a moment for it to come back. */
export function controllerDisconnected(state: LeaseState, deviceId: string): LeaseState {
  if (state.controller.kind !== 'human' || state.controller.deviceId !== deviceId || state.paused) return state
  return {
    ...state,
    paused: true,
    generation: state.generation + 1,
    inFlight: 0,
    draining: state.draining + state.inFlight,
  }
}

/**
 * The device is back in time and carries on. Input it sent before it went away carries an older generation, so it is
 * refused rather than replayed.
 */
export function controllerReturned(state: LeaseState, deviceId: string): LeaseState {
  return state.paused && state.controller.kind === 'human' && state.controller.deviceId === deviceId
    ? { ...state, paused: false }
    : state
}

/**
 * The device did not come back: the target is free. It goes to nobody, never straight to an agent, whose next action
 * takes it and has to observe first.
 */
export function controllerLeft(state: LeaseState): LeaseState {
  return state.controller.kind === 'human' && state.paused ? advance(state, { kind: 'none' }) : state
}

/** A run ends or is stopped: its lease and pending operations are revoked. */
export function revokeAgent(state: LeaseState, runId: string): LeaseState {
  if (state.controller.kind !== 'agent' || state.controller.runId !== runId) return state
  return advance(state, { kind: 'none' })
}

/** Agent observations are always allowed within a grant; they also satisfy the post-release observation rule. */
export function observed(state: LeaseState, runId: string): LeaseState {
  return state.controller.kind === 'agent' && state.controller.runId === runId
    ? { ...state, observed: true, quiet: false }
    : state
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
  return { ok: true, state: { ...state, quiet: false, inFlight: state.inFlight + 1 } }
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
