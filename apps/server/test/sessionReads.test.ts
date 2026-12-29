import { beforeEach, expect, it, vi } from 'vitest'
import { turnStartedAt } from '@ramu/shared/chat/agentActivity'
import { NEXT_MESSAGE_KINDS, nextMessagePoint } from '@ramu/shared/chat/nextMessage'
import { requestOutcomes } from '@ramu/shared/chat/questions'
import type { AgentEvent } from '@ramu/shared/types'
import { AgentService } from '../src/agent'
import { INSERT_EVENT_SQL, UPDATE_EVENT_SQL } from '../src/agent/eventRevision'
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

const append = (id: string, event: AgentEvent) => db.prepare(INSERT_EVENT_SQL).run(id, id, id, JSON.stringify(event))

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

it('keeps where a turn began while it runs, and finds it again as soon as a row can move it', () => {
  for (let seed = 1; seed <= 600; seed++) {
    const id = `grown${seed}`
    const events: AgentEvent[] = []
    for (const [index, event] of conversation(seed).entries()) {
      events.push(event)
      append(id, event)
      expect(svc.turnStartedAt(id), `conversation ${seed} at ${index}: ${JSON.stringify(events)}`).toBe(
        turnStartedAt(events),
      )
    }
  }
})

it('does not walk back through a long goal’s turns again for each line its turn puts out', () => {
  const id = 'long-goal'
  const events = [
    { kind: 'user', text: 'x', at: 1 },
    ...Array.from({ length: 40 }, (_, turn) => [
      { kind: 'goal', goal: { id: 'g', status: 'active', turns: turn + 1 }, at: 10 * turn + 2 },
      { kind: 'text', text: 'x', at: 10 * turn + 3 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 10 * turn + 4 },
    ]).flat(),
    { kind: 'text', text: 'x', at: 1000 },
  ] as AgentEvent[]
  const add = (event: AgentEvent) => {
    events.push(event)
    append(id, event)
  }
  for (const event of events.splice(0)) add(event)
  const started = svc.turnStartedAt(id)
  expect(started).toBe(turnStartedAt(events))
  add({ kind: 'text', text: 'more', at: 1001 } as AgentEvent)
  const prepare = vi.spyOn(db, 'prepare')
  expect(svc.turnStartedAt(id)).toBe(started)
  expect(prepare.mock.calls.length).toBeLessThan(5)
  prepare.mockRestore()
  add({ kind: 'user', text: 'new', at: 2000 } as AgentEvent)
  expect(svc.turnStartedAt(id)).toBe(2000)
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
  expect([svc.lastSeq('s'), svc.lastSeq('other')]).toEqual([6, 0])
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

it('reads one thread’s sessions as reading every thread’s does', () => {
  session('one', 't1', 'idle')
  session('two', 't1', 'running')
  session('helper', 't1', 'running', 'one')
  session('other', 't2', 'idle')
  save('one', [{ kind: 'user', text: 'Go', at: 1 }])
  expect(svc.listByTask('t1')).toEqual(new Map([['t1', svc.listByTask().get('t1')!]]))
  expect(svc.listByTask('none').size).toBe(0)
})

it('reads the checks a thread ran exactly as reading every tool call and result does', async () => {
  const { observedChecks } = await import('@ramu/shared/workCards')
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
    const trail = svc.checkTrail(`c${seed}`)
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

/** Writes as the service does, so every row moves the session's revision. */
const edit = (id: string, seq: number, event: AgentEvent) =>
  db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify(event), id, id, seq)

it('lists what a fresh read lists after messages, helpers, requests and removed turns', () => {
  const next = random(7)
  const ids = Array.from({ length: 20 }, (_, index) => `s${index}`)
  for (const [index, id] of ids.entries()) session(id, `t${index % 15}`, 'running')
  const at = () => Math.floor(next() * 10_000)
  for (let step = 0; step < 400; step++) {
    const id = ids[Math.floor(next() * ids.length)]!
    const rows = (db.prepare('SELECT count(*) AS n FROM agent_events WHERE session_id = ?').get(id) as { n: number }).n
    const event = [
      { kind: 'user', text: `Message ${step}`, at: at() },
      { kind: 'text', text: `Reply ${step}`, at: at() },
      { kind: 'agent', agentId: `h${step % 3}`, name: `Helper ${step}`, status: step % 2 ? 'running' : 'completed' },
      { kind: 'permission-request', requestId: `r${step % 5}`, toolName: 'Bash', title: `Run ${step}` },
      { kind: 'request-resolved', requestId: `r${step % 5}` },
    ][Math.floor(next() * 5)] as AgentEvent
    const choice = next()
    if (choice < 0.7 || !rows) append(id, event)
    else if (choice < 0.85) edit(id, 1 + Math.floor(next() * rows), event)
    else if (choice < 0.95)
      db.prepare('UPDATE agent_sessions SET state = ? WHERE id = ?').run(next() < 0.5 ? 'idle' : 'restored', id)
    else {
      svc.historyTrimmed(id)
      db.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq = ?').run(id, rows)
    }
    if (step % 4) continue
    const fresh = new AgentService(db, () => {}, fakeQuery)
    expect(svc.all(), `step ${step}`).toEqual(fresh.all())
    expect(svc.listByTask(), `step ${step}`).toEqual(fresh.listByTask())
  }
})

it('reads no other thread again when one loses a message', () => {
  for (const id of ['a', 'b']) {
    session(id, id, 'running')
    append(id, { kind: 'user', text: `Ask ${id}` } as AgentEvent)
    append(id, { kind: 'agent', agentId: 'h', name: `Helper of ${id}`, status: 'running' } as AgentEvent)
  }
  const names = () => svc.all().map((row) => row.title)
  expect(names().sort()).toEqual(['Ask a', 'Ask b', 'Helper of a', 'Helper of b'])
  // Written without moving a revision, so only a thread that is read again shows it.
  db.exec("UPDATE agent_events SET event = replace(replace(event, 'Ask', 'Asked'), 'Helper', 'Helped')")
  svc.historyTrimmed('a')
  expect(names().sort()).toEqual(['Ask b', 'Asked a', 'Helped of a', 'Helper of b'])
})

it('follows the checks of a thread that goes on working as a fresh read does', async () => {
  const { observedChecks } = await import('@ramu/shared/workCards')
  const next = random(11)
  const command = (text: string) => ({ name: 'Bash', input: JSON.stringify({ command: text }) })
  let calls = 0
  for (let step = 0; step < 300; step++) {
    const toolUseId = `call-${calls}`
    const choice = next()
    if (choice < 0.5) {
      calls++
      append('w', {
        kind: 'tool-use',
        toolUseId: `call-${calls}`,
        summary: '',
        ...(choice < 0.3 ? command('pnpm test') : choice < 0.4 ? command('ls') : { name: 'Edit', input: '{}' }),
      } as AgentEvent)
    } else if (choice < 0.9)
      append('w', {
        kind: 'tool-result',
        toolUseId,
        isError: next() < 0.3,
        summary: 'Tests 3 passed',
        ...(next() < 0.2 ? { content: [{ type: 'diff', path: 'a.ts', oldText: null, newText: 'b' }] } : {}),
      } as AgentEvent)
    else {
      // A call whose input arrives later is written over in place.
      const row = db
        .prepare(
          "SELECT seq, event FROM agent_events WHERE session_id = 'w' AND json_extract(event, '$.kind') = 'tool-use' ORDER BY seq DESC LIMIT 1",
        )
        .get() as { seq: number; event: string } | undefined
      if (row) edit('w', row.seq, { ...JSON.parse(row.event), ...command('pnpm typecheck') })
    }
    const fresh = new AgentService(db, () => {}, fakeQuery)
    expect(observedChecks(svc.checkTrail('w')), `step ${step}`).toEqual(observedChecks(fresh.checkTrail('w')))
  }
})
