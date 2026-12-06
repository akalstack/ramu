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
                : { id: 'g', status: chance(0.7) ? 'active' : 'paused', turns: chance(0.7) ? 2 : 0 },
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
