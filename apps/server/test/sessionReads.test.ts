import { beforeEach, expect, it } from 'vitest'
import { turnStartedAt } from '@ramu/shared/chat/agentActivity'
import { NEXT_MESSAGE_KINDS, nextMessagePoint } from '@ramu/shared/chat/nextMessage'
import { requestOutcomes } from '@ramu/shared/chat/questions'
import type { AgentEvent } from '@ramu/shared/types'
import { AgentService } from '../src/agent'
import { openDb, type Db } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'

let db: Db
let svc: AgentService

beforeEach(() => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  svc = new AgentService(db, () => {}, fakeQuery)
})

const save = (id: string, events: AgentEvent[]) => {
  const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  events.forEach((event, index) => insert.run(id, index + 1, JSON.stringify(event)))
}

/** A small repeatable generator, so a failure names a conversation that fails again. */
const random = (seed: number) => () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
  return seed / 4_294_967_296
}

function conversation(seed: number): AgentEvent[] {
  const next = random(seed)
  const chance = (share: number) => next() < share
  return Array.from({ length: Math.floor(next() * 14) }, (_, index) => {
    const at = chance(0.1) ? {} : { at: 1000 + index }
    const helper = chance(0.15) ? { agentId: 'helper' } : {}
    const kind = ['user', 'text', 'thinking', 'tool-use', 'tool-result', 'result', 'state', 'queue', 'goal', 'goal'][
      Math.floor(next() * 10)
    ]
    const steer = kind === 'user' && chance(0.5) ? { steered: true, ...(chance(0.4) ? { joined: true } : {}) } : {}
    const body =
      kind === 'queue'
        ? { messages: [] }
        : kind === 'goal'
          ? // A goal's next turn saves it active with the turn counted; held, cleared or not yet continued it is not.
            {
              goal: chance(0.15)
                ? null
                : {
                    id: 'g',
                    status: chance(0.6)
                      ? 'active'
                      : ['paused', 'blocked', 'turn-limit', 'completed'][Math.floor(next() * 4)],
                    turns: chance(0.7) ? 2 : 0,
                  },
            }
          : { text: 'x', toolUseId: `t${index}`, state: 'running' }
    return { kind, ...body, ...steer, ...helper, ...at } as unknown as AgentEvent
  })
}

it('finds where a turn began exactly as reading the whole transcript does', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const events = conversation(seed)
    save(`s${seed}`, events)
    expect(svc.turnStartedAt(`s${seed}`), `conversation ${seed}: ${JSON.stringify(events)}`).toBe(turnStartedAt(events))
  }
})

it('starts a held thread’s clock at what woke it, as reading the whole transcript does', () => {
  const goal = (status: string, at: number) => ({ kind: 'goal', goal: { id: 'g', status, turns: 1 }, at })
  const result = (at: number) => ({ kind: 'result', isError: false, text: '', costUsd: null, at })
  const work = (at: number) => ({ kind: 'text', text: 'x', at })
  const wakes = [
    [goal('active', 9000)],
    [{ kind: 'user', text: 'x', from: { kind: 'thread-message' }, at: 9000 }],
    [{ kind: 'user', text: 'x', from: { kind: 'ramu', continues: true }, at: 9000 }],
  ]
  const holds = [
    [goal('blocked', 3000), result(4000)],
    [result(4000), goal('paused', 5000)],
  ]
  for (const [index, events] of holds
    .flatMap((held) =>
      wakes.map((wake) => [{ kind: 'user', text: 'x', at: 1000 }, work(2000), ...held, ...wake, work(9500)]),
    )
    .entries()) {
    save(`h${index}`, events as AgentEvent[])
    expect(svc.turnStartedAt(`h${index}`), `case ${index}`).toBe(turnStartedAt(events as AgentEvent[]))
    expect(svc.turnStartedAt(`h${index}`), `case ${index}`).toBeGreaterThanOrEqual(9000)
  }
})

it('reads only the kinds asked for, in order', () => {
  const events = [
    { kind: 'question', requestId: 'q', questions: [] },
    { kind: 'text', text: 'Long' },
    { kind: 'request-resolved', requestId: 'q', outcome: 'answered' },
    { kind: 'question', requestId: 'r', questions: [] },
    { kind: 'user', text: 'Go' },
    { kind: 'result', isError: false, text: '', costUsd: null },
  ] as unknown as AgentEvent[]
  save('s', events)
  expect(svc.eventsOfKinds('s', ['request-resolved', 'question'])).toEqual([events[0], events[2], events[3]])
  expect(svc.eventsOfKinds('other', ['question'])).toEqual([])
  expect(svc.eventCount('s')).toBe(6)
  // What is read is enough for each use of it.
  const brief = svc.eventsOfKinds('s', NEXT_MESSAGE_KINDS)
  expect(requestOutcomes(brief)).toEqual(requestOutcomes(events))
  expect(nextMessagePoint(brief, 'idle')).toBe(nextMessagePoint(events, 'idle'))
  save('done', [events[0]!, events[1]!, events[2]!, events[4]!, events[5]!])
  expect(nextMessagePoint(svc.eventsOfKinds('done', NEXT_MESSAGE_KINDS), 'idle')).not.toBeNull()
})

it('finds the person’s messages exactly as reading the whole transcript does', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const events = conversation(seed)
    save(`u${seed}`, events)
    expect(svc.userMessageSeqs(`u${seed}`), `conversation ${seed}`).toEqual(
      events.flatMap((e, i) => (e.kind === 'user' && !e.agentId ? [i + 1] : [])),
    )
  }
})

const session = (id: string, taskId: string, state: string, parent: string | null = null) =>
  db
    .prepare(
      "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at, parent_session_id) VALUES (?, ?, 'claude', '/tmp', ?, 0, ?)",
    )
    .run(id, taskId, state, parent)

it('counts the agents at work, and knows a thread with an agent, exactly as the whole session list does', () => {
  session('a', 't1', 'running')
  session('a-helper', 't1', 'running', 'a')
  session('b', 't2', 'starting')
  session('c', 't3', 'idle')
  session('d', 't4', 'needs-input')
  session('e-helper', 't5', 'running', 'missing')
  const whole = svc
    .all()
    .filter((entry) => !entry.parentId && ['starting', 'running'].includes(entry.state))
    .map(({ id, taskId, state }) => ({ id, taskId, state, parentId: null }))
  const byTask = (a: { taskId: string }, b: { taskId: string }) => a.taskId.localeCompare(b.taskId)
  expect(svc.atWork().sort(byTask)).toEqual(whole.sort(byTask))
  expect(
    svc
      .atWork()
      .map((entry) => entry.taskId)
      .sort(),
  ).toEqual(['t1', 't2'])
  expect(['t1', 't3', 't5', 't6'].map((taskId) => svc.hasMain(taskId))).toEqual([true, true, false, false])
})

it('lists a session’s own helpers without reading transcripts that belong to no session', () => {
  session('main', 't1', 'running')
  const helper = (agentId: string): AgentEvent =>
    ({ kind: 'agent', agentId, name: `Helper ${agentId}`, status: 'running', at: 1 }) as AgentEvent
  save('main', [{ kind: 'user', text: 'Go', at: 1 }, helper('h1')])
  // A deleted thread's leftover rows are not a session's, and were only ever read to be thrown away.
  save('gone', [helper('h2')])
  expect(
    svc
      .all()
      .map((entry) => entry.id)
      .sort(),
  ).toEqual(['main', 'native:main:h1'])
})

it('reads the checks a thread ran exactly as reading every tool call and result does', async () => {
  const { checkCallCommand, observedChecks } = await import('@ramu/shared/workCards')
  for (let seed = 1; seed <= 300; seed++) {
    const next = random(seed)
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]!
    const events = Array.from({ length: Math.floor(next() * 16) }, (_, index): AgentEvent[] => {
      const toolUseId = `call-${index}`
      const kind = pick(['check', 'check', 'command', 'edit', 'diff', 'text'] as const)
      if (kind === 'text') return [{ kind: 'text', text: 'Looking.', at: index }]
      const input =
        kind === 'edit'
          ? { name: 'Edit', input: JSON.stringify({ file_path: '/tmp/a.ts' }) }
          : {
              name: 'Bash',
              input: JSON.stringify({ command: kind === 'check' ? pick(['pnpm test', 'pnpm typecheck']) : 'ls' }),
            }
      const use = { kind: 'tool-use', toolUseId, summary: '', at: index, ...input } as AgentEvent
      const result = {
        kind: 'tool-result',
        toolUseId,
        isError: next() < 0.3,
        summary: pick(['Tests 3 passed', 'No tests found', 'said "diff"']),
        ...(kind === 'diff' ? { content: [{ type: 'diff', path: 'a.ts', oldText: null, newText: 'b' }] } : {}),
        at: index + 1,
      } as AgentEvent
      // A call still running has no result yet.
      return next() < 0.15 ? [use] : [use, result]
    }).flat()
    save(`c${seed}`, events)
    const whole = observedChecks(events.filter((event) => event.kind === 'tool-use' || event.kind === 'tool-result'))
    const trail = svc.checkTrail(`c${seed}`, (call) => checkCallCommand(call) !== null)
    expect(observedChecks(trail), `transcript ${seed}`).toEqual(whole)
    expect(trail.length).toBeLessThanOrEqual(events.length)
  }
})

it('a transcript stamp changes when a row is added, edited in place or removed, and only then', () => {
  db.prepare("INSERT INTO agent_events (session_id, seq, rev, event) VALUES ('s', 1, 1, ?)").run('{"kind":"text"}')
  const first = svc.eventsStamp('s')
  expect(svc.eventsStamp('s')).toBe(first)
  db.prepare("INSERT INTO agent_events (session_id, seq, rev, event) VALUES ('s', 2, 2, ?)").run('{"kind":"text"}')
  const added = svc.eventsStamp('s')
  expect(added).not.toBe(first)
  db.prepare('UPDATE agent_events SET event = \'{"kind":"user"}\', rev = 3 WHERE session_id = \'s\' AND seq = 1').run()
  const edited = svc.eventsStamp('s')
  expect(edited).not.toBe(added)
  db.prepare("DELETE FROM agent_events WHERE session_id = 's' AND seq = 1").run()
  expect(svc.eventsStamp('s')).not.toBe(edited)
  expect(svc.eventsStamp('other')).toBe('0:0')
})
