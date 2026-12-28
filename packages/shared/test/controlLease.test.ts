import { describe, expect, it } from 'vitest'
import {
  admitAgentAction,
  admitHumanInput,
  AGENT_QUIET_MS,
  agentBack,
  agentQuiet,
  controllerDisconnected,
  controllerReturned,
  giveToAgent,
  HAND_BACK_MS,
  handBack,
  humanInputReady,
  initialLease,
  leaseLapse,
  observed,
  RECONNECT_MS,
  revokeAgent,
  settleAgentAction,
  takeControl,
  takenByUse,
  type LeaseState,
} from '../src/control/lease'

const ok = (result: ReturnType<typeof giveToAgent>): LeaseState => {
  if (!result.ok) throw new Error(`refused: ${result.refused}`)
  return result.state
}

describe('control lease', () => {
  it('an agent acts only after release, at the current generation, and after a fresh observation', () => {
    const released = ok(giveToAgent(initialLease(), 'phone', 'run-1'))
    expect(admitAgentAction(released, 'run-1', released.generation)).toEqual({
      ok: false,
      refused: 'needs-observation',
    })
    const seen = observed(released, 'run-1')
    const admitted = ok(admitAgentAction(seen, 'run-1', seen.generation))
    expect(admitted.inFlight).toBe(1)
    expect(admitAgentAction(seen, 'run-1', seen.generation - 1)).toEqual({ ok: false, refused: 'stale-generation' })
    expect(admitAgentAction(seen, 'run-2', seen.generation)).toEqual({ ok: false, refused: 'agent-controlled' })
    expect(admitAgentAction(initialLease(), 'run-1', 0)).toEqual({ ok: false, refused: 'agent-controlled' })
  })

  it('human takeover advances the generation, refuses the agent and waits for in-flight work', () => {
    let state = observed(ok(giveToAgent(initialLease(), 'phone', 'run-1')), 'run-1')
    state = ok(admitAgentAction(state, 'run-1', state.generation))
    const before = state.generation
    const taken = ok(takeControl(state, 'phone'))
    expect(taken.generation).toBe(before + 1)
    expect(admitAgentAction(taken, 'run-1', before)).toEqual({ ok: false, refused: 'human-controlled' })
    expect(admitAgentAction(taken, 'run-1', taken.generation)).toEqual({ ok: false, refused: 'human-controlled' })
    // Human input waits for the earlier action to settle, and that settling does not touch the new generation.
    expect(humanInputReady(taken)).toBe(false)
    const settled = settleAgentAction(taken, before)
    expect(settled.inFlight).toBe(0)
    expect(humanInputReady(settled)).toBe(true)
  })

  it('release returns control to the agent, which must observe again before mutating', () => {
    const human = ok(takeControl(initialLease(), 'phone'))
    expect(humanInputReady(human)).toBe(true)
    const released = ok(giveToAgent(human, 'phone', 'run-1'))
    expect(released.generation).toBe(human.generation + 1)
    expect(admitAgentAction(released, 'run-1', released.generation)).toEqual({
      ok: false,
      refused: 'needs-observation',
    })
  })

  it('one human controller at a time: another of the person’s devices takes over, and the old one is shut out', () => {
    const phone = ok(takeControl(initialLease(), 'phone'))
    expect(giveToAgent(phone, 'desktop-b', 'run-1')).toEqual({ ok: false, refused: 'handoff-required' })
    const desktop = ok(takeControl(phone, 'desktop'))
    expect(desktop.controller).toEqual({ kind: 'human', deviceId: 'desktop' })
    expect(desktop.generation).toBe(phone.generation + 1)
    expect(admitHumanInput(desktop, 'phone', phone.generation)).toEqual({ ok: false, refused: 'not-controller' })
    expect(admitHumanInput(desktop, 'desktop', desktop.generation).ok).toBe(true)
    expect(admitHumanInput(desktop, 'desktop', desktop.generation - 1)).toEqual({
      ok: false,
      refused: 'stale-generation',
    })
    // And back again.
    expect(ok(takeControl(desktop, 'phone')).controller).toEqual({ kind: 'human', deviceId: 'phone' })
  })

  it('a disconnected human pauses input and never hands control to the agent', () => {
    const phone = ok(takeControl(initialLease(), 'phone'))
    const paused = controllerDisconnected(phone, 'phone')
    expect(paused.paused).toBe(true)
    expect(paused.controller).toEqual({ kind: 'human', deviceId: 'phone' })
    expect(admitHumanInput(paused, 'phone', paused.generation)).toEqual({ ok: false, refused: 'paused' })
    expect(admitAgentAction(paused, 'run-1', paused.generation)).toEqual({ ok: false, refused: 'paused' })
    expect(humanInputReady(paused)).toBe(false)
    expect(controllerDisconnected(phone, 'someone-else')).toBe(phone)
    // The same device reconnecting takes control again explicitly, advancing the generation.
    const back = ok(takeControl(paused, 'phone'))
    expect(back.paused).toBe(false)
    expect(back.generation).toBeGreaterThan(paused.generation)
  })

  it('stopping a run revokes its lease, and another run cannot revoke it', () => {
    const state = observed(ok(giveToAgent(initialLease(), 'phone', 'run-1')), 'run-1')
    expect(revokeAgent(state, 'run-2')).toBe(state)
    const revoked = revokeAgent(state, 'run-1')
    expect(revoked.controller).toEqual({ kind: 'none' })
    expect(admitAgentAction(revoked, 'run-1', revoked.generation)).toEqual({ ok: false, refused: 'agent-controlled' })
  })

  it('human input is not ready while the agent still has work in flight for the old generation', () => {
    let state = observed(ok(giveToAgent(initialLease(), 'phone', 'run-1')), 'run-1')
    state = ok(admitAgentAction(state, 'run-1', state.generation))
    expect(humanInputReady(state)).toBe(false)
    const generation = state.generation
    const taken = ok(takeControl(state, 'phone'))
    expect(humanInputReady(taken)).toBe(false)
    expect(humanInputReady(settleAgentAction(taken, generation))).toBe(true)
  })
})

describe('handing back', () => {
  const must = (result: ReturnType<typeof takeControl>) => {
    if (!result.ok) throw new Error(result.refused)
    return result.state
  }

  it('keeps what was handed back from being taken by input that arrives late', () => {
    let state = must(takeControl(initialLease(), 'phone'))
    state = must(handBack(state, 'phone', 'run'))
    state = revokeAgent(state, 'run')
    expect(state.controller).toEqual({ kind: 'none' })
    expect(takenByUse(state)).toBe(false)
    state = must(giveToAgent(state, '', 'next'))
    expect(revokeAgent(state, 'next').released).toBe(true)
    expect(must(takeControl(state, 'phone')).released).toBe(false)
  })

  it('leaves a target nobody held free to use, and refuses another device', () => {
    expect(takenByUse(must(handBack(initialLease(), 'phone', null)))).toBe(true)
    const held = must(takeControl(initialLease(), 'desktop'))
    expect(handBack(held, 'phone', null)).toEqual({ ok: false, refused: 'handoff-required' })
  })
})

describe('what time alone changes', () => {
  const using = () => observed(ok(giveToAgent(initialLease(), '', 'run')), 'run')

  it('an agent that stopped using the target leaves it free, and carries on if nobody took it', () => {
    const state = using()
    expect(takenByUse(state)).toBe(false)
    const lapse = leaseLapse(state)!
    expect(lapse.ms).toBe(AGENT_QUIET_MS)
    expect(takenByUse(lapse.next)).toBe(true)
    expect(leaseLapse(lapse.next)).toBeNull()
    // Same generation and observation: a slow thinker is not sent back to look again when nothing changed hands.
    expect(ok(admitAgentAction(lapse.next, 'run', state.generation))).toMatchObject({ quiet: false, inFlight: 1 })
    expect(agentBack(lapse.next, 'run').quiet).toBe(false)
    expect(agentBack(lapse.next, 'other')).toBe(lapse.next)
  })

  it('once a person used it, the agent has to look again before it acts', () => {
    const state = agentQuiet(using())
    const taken = ok(takeControl(state, 'phone'))
    expect(taken.quiet).toBe(false)
    expect(admitAgentAction(taken, 'run', state.generation)).toEqual({ ok: false, refused: 'human-controlled' })
    const back = ok(giveToAgent(taken, 'phone', 'run'))
    expect(admitAgentAction(back, 'run', state.generation)).toEqual({ ok: false, refused: 'stale-generation' })
    expect(admitAgentAction(back, 'run', back.generation)).toEqual({ ok: false, refused: 'needs-observation' })
  })

  it('never goes quiet, nor is taken by use, while an action runs or is still settling', () => {
    const acting = ok(admitAgentAction(using(), 'run', 1))
    expect(leaseLapse(acting)).toBeNull()
    expect(agentQuiet(acting)).toBe(acting)
    expect(takenByUse({ ...acting, quiet: true })).toBe(false)
    expect(agentQuiet(using(), 'other').quiet).toBe(false)
  })

  it('a device that lost its connection carries on in time, and otherwise leaves the target to nobody', () => {
    const held = ok(takeControl(initialLease(), 'phone'))
    expect(leaseLapse(held)).toBeNull()
    const away = controllerDisconnected(held, 'phone')
    expect(controllerDisconnected(away, 'phone')).toBe(away)
    expect(takenByUse(away)).toBe(false)
    expect(controllerReturned(away, 'desktop')).toBe(away)
    const back = controllerReturned(away, 'phone')
    expect(admitHumanInput(back, 'phone', back.generation).ok).toBe(true)
    // What it sent before it went away is refused, not replayed.
    expect(admitHumanInput(back, 'phone', held.generation)).toEqual({ ok: false, refused: 'stale-generation' })
    const lapse = leaseLapse(away)!
    expect(lapse.ms).toBe(RECONNECT_MS)
    expect(lapse.next.controller).toEqual({ kind: 'none' })
    expect(takenByUse(lapse.next)).toBe(true)
  })

  it('a hand-back stops being recent, and the target is then free like any other', () => {
    const released = ok(handBack(ok(takeControl(initialLease(), 'phone')), 'phone', null))
    expect(takenByUse(released)).toBe(false)
    const lapse = leaseLapse(released)!
    expect(lapse.ms).toBe(HAND_BACK_MS)
    expect(takenByUse(lapse.next)).toBe(true)
    expect(leaseLapse(lapse.next)).toBeNull()
  })
})
