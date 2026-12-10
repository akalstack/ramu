import { expect, it } from 'vitest'
import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import { reduceTranscript, type TranscriptModel } from '../src/views/agent/lib/transcriptModel'

/** A small deterministic random source, so a failing sequence can be replayed from its seed. */
function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2 ** 31
    return state / 2 ** 31
  }
}

const goal = (status: ChatGoal['status'], turns: number): ChatGoal => ({
  id: 'goal',
  objective: 'Ship it',
  status,
  turns,
  reason: '',
  updatedAt: 1,
})

/** Events of every kind the transcript reads, in the shapes a thread records them. */
function nextEvent(pick: () => number, step: number, at: number): AgentEvent {
  const id = `call-${step}`
  const earlier = `call-${Math.max(0, step - 1 - Math.floor(pick() * 3))}`
  const roll = pick()
  if (roll < 0.1) return { kind: 'user', text: `Message ${step}`, at }
  if (roll < 0.13) return { kind: 'user', text: `Steer ${step}`, steered: true, at }
  if (roll < 0.3) return { kind: 'text', text: `Reply ${step}`, messageId: `m${step}`, at }
  if (roll < 0.38) return { kind: 'thinking', text: `Thought ${step}`, at }
  if (roll < 0.55) return { kind: 'tool-use', toolUseId: id, name: 'Bash', summary: `ls ${step}`, input: 'ls', at }
  if (roll < 0.66) return { kind: 'tool-result', toolUseId: earlier, isError: pick() < 0.2, summary: 'ok', at }
  if (roll < 0.7) return { kind: 'result', isError: false, text: 'Done', costUsd: null, at }
  if (roll < 0.73) return { kind: 'state', state: pick() < 0.5 ? 'idle' : 'running', at }
  if (roll < 0.76)
    return {
      kind: 'agent',
      agentId: `helper-${step % 3}`,
      name: 'Explore',
      status: pick() < 0.5 ? 'running' : 'completed',
      toolUseId: earlier,
      at,
    }
  if (roll < 0.79) return { kind: 'text', text: `Helper says ${step}`, agentId: `helper-${step % 3}`, at }
  if (roll < 0.82)
    return {
      kind: 'permission-request',
      requestId: `ask-${step}`,
      toolName: 'Bash',
      title: 'Run ls',
      detail: 'ls',
      ...(pick() < 0.5 ? { toolUseId: `call-${step + 1}` } : {}),
      at,
    }
  if (roll < 0.85) return { kind: 'request-resolved', requestId: `ask-${step - 1}`, outcome: 'allowed', at }
  if (roll < 0.87) return { kind: 'goal', goal: goal(pick() < 0.7 ? 'active' : 'completed', step % 4), at }
  if (roll < 0.89) return { kind: 'error', message: 'Something failed', at }
  if (roll < 0.91) return { kind: 'usage', readings: [], at }
  if (roll < 0.93) return { kind: 'tool-use', toolUseId: id, name: 'mcp__ramu__ask_user', summary: 'Ask', at }
  if (roll < 0.95) return { kind: 'question', requestId: `q-${step}`, questions: [], at } as AgentEvent
  return { kind: 'thinking', text: `More thought ${step}`, at }
}

/** Everything a full read gives, for comparing a reduced model with one read from nothing. */
const shown = (model: TranscriptModel) => {
  const { facts: _facts, events: _events, ...rest } = model
  return rest
}

it('reads the same transcript step by step as from nothing, whatever the events', () => {
  let updates = 0
  let extended = 0
  for (let seed = 1; seed <= 60; seed++) {
    const pick = random(seed)
    let events: AgentEvent[] = []
    let model: TranscriptModel | null = null
    let at = 1_000
    for (let step = 0; step < 160; step++) {
      at += Math.floor(pick() * 120_000)
      const roll = pick()
      const last = events.at(-1)
      if (roll < 0.35 && last && (last.kind === 'text' || last.kind === 'thinking') && !last.agentId)
        // A reply or thought streaming: the same row read again, longer.
        events = [...events.slice(0, -1), { ...last, text: `${last.text} more` }]
      else if (roll < 0.4 && events.length > 4)
        // An earlier row replaced, as a re-read can.
        events = events.map((event, index) => (index === events.length - 4 ? { ...event } : event))
      else if (roll < 0.43 && events.length > 6)
        // A rewind: the newest rows go.
        events = events.slice(0, -2)
      else if (roll < 0.47 && events.length > 6)
        // A row the host had held back shows in its place, before the newest ones.
        events = [...events.slice(0, -2), nextEvent(pick, step, at), ...events.slice(-2)]
      else events = [...events, nextEvent(pick, step, at)]
      const before: TranscriptModel | null = model
      model = reduceTranscript(model, events)
      // Facts carry over only when the update extended the newest turn.
      if (before && model.facts === before.facts) extended++
      updates++
      expect(shown(model), `seed ${seed}, step ${step}`).toEqual(shown(reduceTranscript(null, events)))
    }
  }
  // The sequences reach the incremental path often, so the comparison above covers it.
  expect(extended / updates).toBeGreaterThan(0.2)
})

const thread = (turns: number): AgentEvent[] =>
  Array.from({ length: turns }, (_, turn): AgentEvent[] => [
    { kind: 'user', text: `Step ${turn}`, at: turn * 10 + 1 },
    { kind: 'text', text: 'Looking', at: turn * 10 + 2 },
    { kind: 'tool-use', toolUseId: `t${turn}`, name: 'Bash', summary: 'ls', at: turn * 10 + 3 },
    { kind: 'tool-result', toolUseId: `t${turn}`, isError: false, summary: 'ok', at: turn * 10 + 4 },
    { kind: 'text', text: 'Done', at: turn * 10 + 5 },
    ...(turn < turns - 1
      ? [{ kind: 'result', isError: false, text: 'Done', costUsd: null, at: turn * 10 + 6 } as const]
      : []),
  ]).flat()

it('rebuilds only the newest turn while a reply streams, keeping every other turn and lookup', () => {
  const events = thread(30)
  const before = reduceTranscript(null, events)
  const reply = events.at(-1) as Extract<AgentEvent, { kind: 'text' }>
  const after = reduceTranscript(before, [...events.slice(0, -1), { ...reply, text: 'Done, and more' }])
  expect(after.turns.slice(0, -1).every((turn, index) => turn === before.turns[index])).toBe(true)
  expect(after.turns.at(-1)).not.toBe(before.turns.at(-1))
  expect(after.blocks.slice(0, -1).every((block, index) => block === before.blocks[index])).toBe(true)
  for (const key of ['results', 'outcomes', 'toolApprovals', 'interactive', 'goalNotes', 'tasks', 'helpers'] as const)
    expect(after[key], key).toBe(before[key])
})

it('keeps the objects of what a full read finds unchanged', () => {
  const events = thread(10)
  const before = reduceTranscript(null, events)
  // One turn's result read again as a new object forces a full read; only that turn's rows changed.
  const reread = events.map((event, index) => (index === 5 ? { ...event } : event))
  const after = reduceTranscript(before, reread)
  expect(after.blocks.filter((block) => !before.blocks.includes(block))).toEqual([{ kind: 'event', event: reread[5] }])
  expect(after.turns.filter((turn) => !before.turns.includes(turn))).toEqual([after.turns[0]])
  expect(after.outcomes).toBe(before.outcomes)
  expect(after.results).toBe(before.results)
  expect(after.toolApprovals).toBe(before.toolApprovals)
  expect(after.completedGoals).toBe(before.completedGoals)
})

it('keeps the turns that did not change when a call arrives', () => {
  const events = thread(5)
  const before = reduceTranscript(null, events)
  const after = reduceTranscript(before, [
    ...events,
    { kind: 'tool-use', toolUseId: 'next', name: 'Bash', summary: 'pnpm test', at: 1_000 },
  ])
  expect(after.turns.slice(0, -1)).toEqual(before.turns.slice(0, -1))
  expect(after.turns.slice(0, -1).every((turn, index) => turn === before.turns[index])).toBe(true)
  expect(after.turns.at(-1)!.items.at(-1)).toEqual({
    kind: 'tools',
    tools: [expect.objectContaining({ toolUseId: 'next' })],
  })
})
