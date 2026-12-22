import { expect, it } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { latestTasks } from '@ramu/shared/chat/agentTasks'
import { holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { toBlocks } from '../src/views/agent/lib/blocks'
import { toTurns, turnParts } from '../src/views/agent/lib/turns'

const turnsOf = (events: AgentEvent[]) =>
  toTurns(
    events.map((event) => ({ kind: 'event' as const, event })),
    events,
  ).map(({ ended, interrupted, failed }) => ({ ended, interrupted: !!interrupted, failed: !!failed }))
const result = (text: string, isError = false): AgentEvent => ({ kind: 'result', isError, text, costUsd: null })

it('distinguishes clean answers, user stops, and error failures from provider status', () => {
  expect(
    turnsOf([{ kind: 'user', text: 'go' }, result('Added an AbortController so a run can be interrupted.')]),
  ).toEqual([{ ended: true, interrupted: false, failed: false }])
  for (const status of ['interrupted', 'cancelled', '[Request interrupted by user]'])
    expect(turnsOf([{ kind: 'user', text: 'go' }, result(status)])).toEqual([
      { ended: true, interrupted: true, failed: false },
    ])
  expect(turnsOf([{ kind: 'user', text: 'go' }, result('error_during_execution', true)])).toEqual([
    { ended: true, interrupted: false, failed: true },
  ])
})

it('treats a turn the agent carried on from, after a steered message, as finished rather than stopped', () => {
  expect(
    turnsOf([
      { kind: 'user', text: 'go' },
      { kind: 'text', text: 'working' },
      { kind: 'user', text: 'also add tests' },
      result('Done.'),
    ]),
  ).toEqual([
    { ended: true, interrupted: false, failed: false },
    { ended: true, interrupted: false, failed: false },
  ])
  expect(
    turnsOf([
      { kind: 'user', text: 'go' },
      { kind: 'state', state: 'stopped', at: 2 },
      { kind: 'user', text: 'continue' },
      result('Done.'),
    ])[0],
  ).toEqual({ ended: false, interrupted: true, failed: false })
  expect(
    turnsOf([
      { kind: 'user', text: 'go' },
      { kind: 'state', state: 'failed', at: 2 },
    ])[0],
  ).toEqual({ ended: false, interrupted: false, failed: true })
  // An idle state without a provider result never implies a stop or failure, while a subsequent explicit stop does.
  expect(
    turnsOf([
      { kind: 'user', text: 'go', at: 1 },
      { kind: 'state', state: 'idle', at: 2 },
    ])[0],
  ).toEqual({ ended: false, interrupted: false, failed: false })
  expect(
    turnsOf([
      { kind: 'user', text: 'go', at: 1 },
      { kind: 'state', state: 'idle', at: 2 },
      { kind: 'state', state: 'stopped', at: 3 },
    ])[0],
  ).toEqual({ ended: false, interrupted: true, failed: false })
})

it('opens a new turn when the agent works again after a result, such as a goal continuing on its own', () => {
  expect(
    turnsOf([
      { kind: 'user', text: 'where do things stand?' },
      { kind: 'text', text: 'The project is clean.' },
      result('The project is clean.'),
      { kind: 'thinking', text: 'Resuming the goal' },
      { kind: 'text', text: 'Building the hero next.' },
    ]),
  ).toEqual([
    { ended: true, interrupted: false, failed: false },
    { ended: false, interrupted: false, failed: false },
  ])
})

it('keeps a steered message inside its turn, with one start, and splits the turn into parts at it', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'go', at: 1000 },
    { kind: 'text', text: 'working', at: 2000 },
    { kind: 'user', text: 'also add tests', steered: true, at: 3000 },
    { kind: 'text', text: 'adding tests', at: 4000 },
    result('Done.'),
  ]
  const turns = toTurns(
    events.map((event) => ({ kind: 'event' as const, event })),
    events,
  )
  expect(turns).toHaveLength(1)
  expect(turns[0]!.startedAt).toBe(1000)
  const parts = turnParts(turns[0]!.items)
  expect(
    parts.map((part) =>
      part.steer?.kind === 'event' && part.steer.event.kind === 'user' ? part.steer.event.text : null,
    ),
  ).toEqual([null, 'also add tests'])
  expect(parts.map((part) => part.items.length)).toEqual([1, 2])
})

it('puts a message steered in too late for its turn at the head of the work done for it', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'where do things stand?', at: 1000 },
    { kind: 'user', text: 'fix the header', steered: true, at: 2000 },
    { kind: 'text', text: 'Everything is in place.', at: 3000 },
    result('Everything is in place.'),
    { kind: 'text', text: 'Fixing the header.', at: 5000 },
    result('Fixed.'),
  ]
  const turns = toTurns(
    events.map((event) => ({ kind: 'event' as const, event })),
    events,
  )
  const said = (block: (typeof turns)[number]['user']) =>
    block?.kind === 'event' && block.event.kind === 'user' ? block.event.text : null
  expect(turns.map((turn) => said(turn.user))).toEqual(['where do things stand?', 'fix the header'])
  expect(turns[0]!.items.some((block) => said(block) !== null)).toBe(false)
  expect(turns[1]!.startedAt).toBe(2000)
})

it('leaves a steered message in its turn when a goal carries on by itself after the answer', () => {
  const goal = (turns: number, at: number): AgentEvent =>
    ({
      kind: 'goal',
      goal: { id: 'g', objective: 'Ship it', status: 'active', turns, reason: '', updatedAt: at },
      at,
    }) as AgentEvent
  const steered: AgentEvent[] = [
    { kind: 'user', text: 'go', at: 1000 },
    { kind: 'user', text: 'also add tests', steered: true, at: 2000 },
    { kind: 'thinking', text: 'Adding them too', at: 2500 },
    { kind: 'text', text: 'Done.', at: 3000 },
    { ...result('Done.'), at: 4000 },
  ]
  const said = (turn: ReturnType<typeof toTurns>[number]) =>
    turn.user?.kind === 'event' && turn.user.event.kind === 'user' ? turn.user.event.text : null
  const read = (events: AgentEvent[]) =>
    toTurns(
      events.map((event) => ({ kind: 'event' as const, event })),
      events,
    )
  // The goal's next turn is its own work: the steer keeps its part, and its "Continued for", in the turn above.
  const carried = read([...steered, goal(1, 5000), { kind: 'text', text: 'Next step.', at: 6000 }])
  expect(carried.map(said)).toEqual(['go', null])
  expect(turnParts(carried[0]!.items).map((part) => part.steer !== null)).toEqual([false, true])
  expect(carried[1]!.startedAt).toBe(6000)
  // Without a goal the provider ran the late message as its next turn, which it heads.
  expect(read([...steered, { kind: 'text', text: 'Next step.', at: 6000 }]).map(said)).toEqual(['go', 'also add tests'])
})

it('keeps updates with the message they were sent with, whether it opened the turn or came in late', () => {
  const report: AgentEvent = { kind: 'user', text: 'Report', steered: true, joined: true, at: 2100 }
  const run = (events: AgentEvent[]) =>
    toTurns(
      events.map((event) => ({ kind: 'event' as const, event })),
      events,
    ).map((turn) =>
      [turn.user, ...turn.items].flatMap((block) =>
        block?.kind === 'event' && block.event.kind === 'user' ? [block.event.text] : [],
      ),
    )
  const work: AgentEvent[] = [
    { kind: 'text', text: 'Done.', at: 3000 },
    result('Done.'),
    { kind: 'text', text: 'Carrying on.', at: 5000 },
    result('Done again.'),
  ]
  // The agent read it with the first message, so the work it later picks up by itself is not headed by it.
  expect(run([{ kind: 'user', text: 'Go', at: 2000 }, report, ...work])).toEqual([['Go', 'Report'], []])
  const late: AgentEvent = { kind: 'user', text: 'Fix it', steered: true, at: 2000 }
  expect(run([{ kind: 'user', text: 'Go', at: 1000 }, late, report, ...work])).toEqual([['Go'], ['Fix it', 'Report']])
})

it('takes work left on the host as the work it stands for', () => {
  const run = (steps: number) => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'Go', at: 1000 },
      { kind: 'user', text: 'Also this', steered: true, at: 2000 },
      { kind: 'earlier-work', from: 3, to: 6, steps, at: 2500 },
      { kind: 'text', text: 'Done.', at: 3000 },
      result('Done.'),
      { kind: 'earlier-work', from: 9, to: 12, steps: 2, at: 5000 },
      result('More.'),
    ]
    return toTurns(
      events.map((event) => ({ kind: 'event' as const, event })),
      events,
    ).map((turn) => (turn.user?.kind === 'event' && turn.user.event.kind === 'user' ? turn.user.event.text : null))
  }
  // Its calls saw the steered message, which stays in its turn; thoughts alone did not act on it.
  expect(run(2)).toEqual(['Go', null])
  expect(run(0)).toEqual(['Go', 'Also this'])
})

const agent = (agentId: string, patch: Partial<Extract<AgentEvent, { kind: 'agent' }>>): AgentEvent => ({
  kind: 'agent',
  agentId,
  name: agentId,
  status: 'completed',
  ...patch,
})

it('keeps work the agent picked up by itself soon after in the turn above, and makes later work its own', () => {
  const run = (gap: number) => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'run the checks in the background', at: 1000 },
      { kind: 'text', text: 'Started them.', at: 2000 },
      { ...result('Started them.'), at: 3000 },
      { kind: 'init', provider: 'claude-code', model: 'm', cwd: '/', providerSessionId: 's', at: 3000 + gap },
      { kind: 'tool-use', toolUseId: 'read', name: 'Read', summary: 'log', at: 4000 + gap },
      { kind: 'text', text: 'They passed.', at: 6000 + gap },
      { ...result('They passed.'), at: 7000 + gap },
    ]
    return toTurns(
      [
        { kind: 'event', event: events[0]! },
        { kind: 'event', event: events[1]! },
        { kind: 'event', event: events[2]! },
        { kind: 'tools', tools: [events[4] as Extract<AgentEvent, { kind: 'tool-use' }>] },
        { kind: 'event', event: events[5]! },
        { kind: 'event', event: events[6]! },
      ],
      events,
    )
  }
  // A background command ending a few seconds later carries the same turn on: one clock, its next piece marked.
  const carried = run(6000)
  expect(carried.map(({ startedAt, endedAt }) => ({ startedAt, endedAt }))).toEqual([
    { startedAt: 1000, endedAt: 13_000 },
  ])
  expect(carried[0]!.resumes).toHaveLength(1)
  // Long after the turn and its helpers stopped, it is a turn of its own, with its own time.
  const later = 11 * 60_000
  expect(run(later).map(({ startedAt, endedAt }) => ({ startedAt, endedAt }))).toEqual([
    { startedAt: 1000, endedAt: 3000 },
    { startedAt: 4000 + later, endedAt: 7000 + later },
  ])
})

it('ends a turn when the sub-agents it started were done, never past the turn after it', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'review this', at: 1000 },
    agent('reviewer', { startedAt: 2000, endedAt: 60_000 }),
    agent('server', { taskType: 'local_bash', startedAt: 2000, endedAt: 900_000 }),
    { kind: 'text', text: 'The reviewer is on it.', at: 3000 },
    { ...result('The reviewer is on it.'), at: 4000 },
  ]
  const ended = (list: AgentEvent[]) =>
    toTurns(
      list.map((event) => ({ kind: 'event' as const, event })),
      list,
    )[0]!.endedAt
  expect(ended(events)).toBe(60_000)
  expect(ended([...events, { kind: 'user', text: 'never mind', at: 20_000 }])).toBe(20_000)
  // One still running has no end yet: the turn row counts live instead.
  expect(
    ended(events.map((event) => (event.kind === 'agent' ? { ...event, status: 'running' as const } : event))),
  ).toBe(4000)
})

it('keeps the last turn at work while a command the agent waits on runs, and ends it when the command does', () => {
  const command = { taskType: 'local_bash', background: true, startedAt: 2000 }
  const events = (patch: Partial<Extract<AgentEvent, { kind: 'agent' }>>): AgentEvent[] => [
    { kind: 'user', text: 'run the tests', at: 1000 },
    agent('tests', { ...command, ...patch }),
    agent('server', { ...command, status: 'running' }),
    { kind: 'text', text: 'They are running.', at: 3000 },
    { ...result('They are running.'), at: 4000 },
  ]
  const turn = (list: AgentEvent[]) =>
    toTurns(
      list.flatMap((event) => (event.kind === 'agent' ? [] : [{ kind: 'event' as const, event }])),
      list,
    )[0]!
  // The thread view counts the turn live while any task holds it.
  const held = (list: AgentEvent[]) => latestTasks(list).some(holdsTurn)
  const waiting = events({ status: 'running', awaited: true })
  expect(held(waiting)).toBe(true)
  expect(turn(waiting).endedAt).toBe(4000)
  const done = events({ status: 'completed', awaited: true, endedAt: 60_000 })
  expect(held(done)).toBe(false)
  expect(turn(done).endedAt).toBe(60_000)
  // A command the agent never said it was waiting on runs beside the turn.
  expect(held(events({ status: 'running' }))).toBe(false)
  expect(turn(events({ status: 'completed', endedAt: 60_000 })).endedAt).toBe(4000)
})

it('shows a background command ending after the answer as a note in that turn, not as a new turn', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'run the tests in the background' },
    { kind: 'text', text: 'Started them.' },
    result('done'),
    { kind: 'background-command-end', commandId: 'b', command: 'pnpm test', failed: false },
  ]
  const blocks = toBlocks(events)
  expect(blocks.at(-1)).toMatchObject({ kind: 'event', event: { kind: 'background-command-end' } })
  expect(toTurns(blocks, events)).toHaveLength(1)
})

it('marks a first turn whose start is not loaded yet, so it shows no time rather than a wrong one', () => {
  const cut = (events: AgentEvent[]) =>
    toTurns(
      events.map((event) => ({ kind: 'event' as const, event })),
      events,
    ).map((turn) => !!turn.cut)
  const answer: AgentEvent = { kind: 'text', text: 'done', at: 5000 }
  expect(cut([{ kind: 'user', text: 'go', at: 1000 }, answer, result('')])).toEqual([false])
  expect(cut([answer, result(''), { kind: 'user', text: 'next', at: 6000 }])).toEqual([true, false])
  expect(cut([{ kind: 'user', text: 'also', at: 3000, steered: true }, answer, result('')])).toEqual([true])
})

it('says only of a command that ran in the background that it finished, in threads an older host recorded too', () => {
  const ran = (agentId: string, background?: boolean) =>
    ({ kind: 'agent', agentId, name: agentId, taskType: 'local_bash', status: 'completed', background }) as AgentEvent
  const ended = (commandId: string, failed = false): AgentEvent => ({
    kind: 'background-command-end',
    commandId,
    command: commandId,
    failed,
  })
  const blocks = toBlocks([
    ran('foreground', false),
    ended('foreground'),
    ran('foreground failed', false),
    ended('foreground failed', true),
    ran('background', true),
    ended('background'),
    ran('moved', false),
    ran('moved', true),
    ended('moved'),
    ran('unsaid'),
    ended('unsaid'),
    ended('unknown', true),
  ])
  expect(
    blocks.flatMap((block) =>
      block.kind === 'event' && block.event.kind === 'background-command-end' ? [block.event.commandId] : [],
    ),
  ).toEqual(['background', 'moved', 'unsaid', 'unknown'])
  expect(blocks).toHaveLength(4)
})

it('keeps wakes from commands ending in the part they continue, and a report or steer opens its own', () => {
  const block = (event: AgentEvent) => ({ kind: 'event' as const, event })
  const ended = (text: string, at: number) =>
    block({
      kind: 'user',
      text,
      at,
      from: { kind: 'ramu', title: 'Background commands ended', continues: true },
    } as AgentEvent)
  const first = ended('Commands ended', 5000)
  const second = ended('Commands ended', 7000)
  const steer = block({ kind: 'user', text: 'and the docs', steered: true, at: 9000 } as AgentEvent)
  const report = block({
    kind: 'user',
    text: 'Review found two issues',
    at: 10000,
    from: { kind: 'ramu', title: 'Review' },
  } as AgentEvent)
  const third = ended('Commands ended', 11000)
  const items = [
    block({ kind: 'text', text: 'Waiting for the build.', at: 2000 }),
    first,
    block({ kind: 'text', text: 'Still waiting on the tests.', at: 6000 }),
    second,
    block({ kind: 'text', text: 'All green.', at: 8000 }),
    steer,
    report,
    third,
  ]
  const parts = turnParts(items, [first, second, report, third])
  expect(parts.map((part) => part.steer)).toEqual([null, steer, report])
  expect(parts[0]!.items).toContain(second)
  expect(parts[0]!.continuedFrom).toBe(3)
  expect(parts[2]!.items).toEqual([third])
})

it('times the work after a held goal as its own turn, without the wait', () => {
  const goal = (status: string, at: number): AgentEvent =>
    ({
      kind: 'goal',
      goal: { id: 'g', objective: 'Ship it', status, turns: 1, reason: '', updatedAt: at },
      at,
    }) as AgentEvent
  const events: AgentEvent[] = [
    { kind: 'user', text: 'go', at: 1000 },
    goal('active', 1000),
    { kind: 'text', text: 'Working.', at: 2000 },
    goal('blocked', 3000),
    { ...result('Blocked.'), at: 4000 },
    goal('active', 900_000),
    { kind: 'text', text: 'Carrying on.', at: 901_000 },
  ]
  const turns = toTurns(toBlocks(events), events)
  expect(turns.map((turn) => [turn.startedAt, turn.endedAt, turn.resumes?.length ?? 0])).toEqual([
    [1000, 4000, 0],
    [901_000, undefined, 0],
  ])
})
