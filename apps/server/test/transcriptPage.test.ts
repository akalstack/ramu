import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentService } from '../src/agent'
import { INSERT_EVENT_SQL, UPDATE_EVENT_SQL } from '../src/agent/eventRevision'
import { readTranscript } from '../src/agent/transcriptQueries'
import { openDb, type Db } from '../src/db'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'
import { fakeQuery } from '../src/providers/fakeAgent'
import { positionOf, readPage, type PageRequest, type TranscriptPage } from '@ramu/shared/transcriptPage'
import type { AgentEvent } from '@ramu/shared/types'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'

let db: Db
let now = 0
beforeEach(() => {
  now = 0
  db = openDb(':memory:')
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '/tmp');
    INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);
    INSERT INTO agent_sessions (id, task_id, provider, state, settings, cwd, created_at)
      VALUES ('s', 't', 'claude-code', 'idle', '{}', '/tmp', 0);`)
})
afterEach(() => db.close())

const lastSeq = () =>
  (db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = 's'").get() as { seq: number })
    .seq
const add = (event: object) => {
  const seq = lastSeq() + 1
  db.prepare(INSERT_EVENT_SQL).run('s', 's', 's', JSON.stringify({ at: ++now, ...event }))
  return seq
}
const edit = (seq: number, event: object) =>
  db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify({ at: seq, ...event }), 's', 's', seq)
/** A turn of `steps` calls, and where it starts. */
const turn = (name: string, steps: number) => {
  const start = add({ kind: 'user', text: name })
  for (let step = 0; step < steps; step++) {
    add({ kind: 'tool-use', toolUseId: `${name}-${step}`, name: 'Bash', summary: 'ls', input: { command: 'ls' } })
    add({ kind: 'tool-result', toolUseId: `${name}-${step}`, text: `out ${step}`, isError: false })
  }
  add({ kind: 'text', text: `${name} done` })
  return start
}
const service = () => new AgentService(db, () => {}, fakeQuery)
const reader = () => {
  const handlers = registerAgentHandlers({ agents: service() } as unknown as HandlerContext)
  return async (request: PageRequest = {}) =>
    (await handlers['agent.page']!.run(...(['s', request] as never[]))) as TranscriptPage
}
const texts = (page: { events: { event: AgentEvent }[] }) =>
  page.events.flatMap(({ event }) => (event.kind === 'user' || event.kind === 'text' ? [event.text] : []))

describe('agent.page', () => {
  it('gives a long thread’s newest turns, and only what changed since when asked again', async () => {
    for (let at = 0; at < 60; at++) turn(`t${at}`, 20)
    const read = reader()
    const page = await read()
    expect([page.reset, page.complete]).toEqual([true, false])
    expect(page.events.length).toBeLessThanOrEqual(600)
    expect(page.events[0]!.event.kind).toBe('user')
    expect(page.from).toBe(page.events[0]!.seq)
    expect(texts(page).at(-1)).toBe('t59 done')
    const added = add({ kind: 'user', text: 'more' })
    edit(page.from, { kind: 'user', text: 'changed' })
    const next = await read({ held: { cursor: page.cursor, mark: page.mark, from: page.from } })
    expect([next.reset, next.from]).toEqual([false, page.from])
    expect(next.events.map((row) => row.seq)).toEqual([added, page.from])
    expect((await read({ held: { cursor: next.cursor, mark: next.mark, from: next.from } })).events).toEqual([])
    expect(viewerMayInvoke('agent.page')).toBe(true)
  })

  it('goes back a page at a time to the first row, with no row missed or given twice', async () => {
    for (let at = 0; at < 60; at++) turn(`t${at}`, 20)
    const read = reader()
    for (const before of ['page', 'wide'] as const) {
      const page = await read()
      let position = positionOf(page)
      let all = texts(page)
      let reads = 0
      while (!position.complete) {
        const { cursor, mark, from } = position
        const earlier = await read({ held: { cursor, mark, from }, before })
        expect(earlier.from).toBeLessThan(from)
        expect(earlier.events.every(({ seq }) => seq < from)).toBe(true)
        all = [...texts(earlier), ...all]
        position = { ...position, from: earlier.from, complete: earlier.complete }
        reads++
      }
      expect(all).toEqual(Array.from({ length: 60 }, (_, at) => [`t${at}`, `t${at} done`]).flat())
      expect(reads).toBeLessThan(before === 'wide' ? 3 : 6)
    }
  })

  it('leaves the work of earlier turns out of an earlier page', async () => {
    for (let at = 0; at < 60; at++) turn(`t${at}`, 20)
    const read = reader()
    const { cursor, mark, from } = await read()
    const earlier = await read({ held: { cursor, mark, from }, before: 'wide' })
    expect(earlier.events.some(({ event }) => event.kind === 'earlier-work')).toBe(true)
    expect(earlier.events.length).toBeLessThan(500)
  })

  it('follows a turn longer than a page back to its start', async () => {
    turn('before', 2)
    const start = turn('long', 900)
    const read = reader()
    expect((await read()).from).toBeGreaterThan(start)
    const page = await readPage(read, undefined)
    expect(page.from).toBeLessThanOrEqual(start)
    expect(texts(page)).toContain('long')
  })

  /** A turn whose pictures take far more than a page where they are stored, and its answer. */
  const heavyTurn = (steps: number) => {
    turn('before', 40)
    add({ kind: 'user', text: 'draw it' })
    for (let step = 0; step < steps; step++) {
      add({ kind: 'tool-use', toolUseId: `p${step}`, name: 'view', summary: 'look', input: {} })
      add({
        kind: 'tool-result',
        toolUseId: `p${step}`,
        isError: false,
        content: [{ type: 'image', mimeType: 'image/png', data: 'A'.repeat(330_000) }],
      })
    }
    add({ kind: 'text', text: 'Here is the icon' })
    add({ kind: 'result', isError: false, text: 'Done' })
  }
  const compact = { kind: 'user', text: '/compact', from: { kind: 'ramu', title: 'Compacted', compaction: true } }

  it.each([
    ['Ramu’s own compaction', compact],
    ['a short message', { kind: 'user', text: 'thanks' }],
    ['a message steered into it', { kind: 'user', text: 'smaller', steered: true }],
  ])('keeps the last answer on the page when a heavy turn is followed by %s', (_name, message) => {
    heavyTurn(40)
    add(message)
    add({ kind: 'compaction', trigger: 'auto' })
    add({ kind: 'result', isError: false, text: '' })
    for (const later of [false, true]) {
      const { events, page } = readTranscript(db, { kind: 'page', sessionId: 's', request: {}, later })
      expect(texts({ events })).toContain('Here is the icon')
      expect(events.filter(({ event }) => event.kind === 'tool-result').length).toBeGreaterThanOrEqual(later ? 20 : 1)
      expect(page!.complete).toBe(false)
    }
    const { events } = readTranscript(db, { kind: 'tail', sessionId: 's', later: true })
    expect(texts({ events })).toContain('Here is the icon')
  })

  it('counts pictures as the reference a client is given, within what reading them may cost', () => {
    heavyTurn(10)
    const page = (later: boolean) => readTranscript(db, { kind: 'page', sessionId: 's', request: {}, later })
    expect(texts(page(true))).toContain('draw it')
    expect(texts(page(false))).not.toContain('draw it')
  })

  it('still begins with a whole turn when that keeps most of the page', async () => {
    turn('long', 900)
    const start = turn('next', 100)
    turn('last', 30)
    expect((await reader()()).from).toBe(start)
  })

  it('starts over when turns were removed and written anew, though the numbers have caught up', async () => {
    for (let at = 0; at < 4; at++) turn(`t${at}`, 3)
    const read = reader()
    const { cursor, mark, from } = await read()
    db.exec("DELETE FROM agent_events WHERE session_id = 's' AND seq >= 9")
    for (let at = 0; at < 6; at++) turn(`new${at}`, 3)
    for (const before of [undefined, 'page'] as const) {
      const next = await read({ held: { cursor, mark, from }, before })
      expect([next.reset, next.same]).toEqual([true, undefined])
      expect(texts(next)).not.toContain('t3')
    }
  })

  it('starts over for a database restored from before what the client holds', async () => {
    turn('kept', 3)
    const saved = lastSeq()
    turn('lost', 3)
    const read = reader()
    const { cursor, mark, from } = await read()
    db.exec(`DELETE FROM agent_events WHERE session_id = 's' AND seq > ${saved}`)
    expect((await read({ held: { cursor, mark, from } })).reset).toBe(true)
    turn('other', 9)
    const next = await read({ held: { cursor, mark, from } })
    expect(next.reset).toBe(true)
    expect(texts(next)).toEqual(['kept', 'kept done', 'other', 'other done'])
  })

  it('gives the newest page when too much changed, and says it is the same conversation', async () => {
    for (let at = 0; at < 3; at++) turn(`t${at}`, 3)
    const read = reader()
    const { cursor, mark, from } = await read()
    for (let at = 0; at < 60; at++) turn(`u${at}`, 20)
    const next = await read({ held: { cursor, mark, from } })
    expect([next.reset, next.same, next.complete]).toEqual([true, true, false])
    expect(next.events.length).toBeLessThanOrEqual(600)
    // One who is reading what they held keeps it: the rows between are read too.
    expect((await readPage(read, { cursor, mark, from, complete: true }, from)).from).toBe(1)
  })

  it('names what still counts from before the page: an open question, a helper at work, the queue', async () => {
    add({ kind: 'user', text: 'first' })
    const answered = add({ kind: 'question', requestId: 'q1', questions: [] })
    const open = add({ kind: 'question', requestId: 'q2', questions: [] })
    const done = add({ kind: 'agent', agentId: 'h1', status: 'running', name: 'one' })
    const helper = add({ kind: 'agent', agentId: 'h2', status: 'running', name: 'two' })
    const queue = add({ kind: 'queue', messages: [{ id: 'm', text: 'later' }] })
    add({ kind: 'request-resolved', requestId: 'q1' })
    add({ kind: 'agent', agentId: 'h1', status: 'completed', name: 'one' })
    for (let at = 0; at < 40; at++) turn(`t${at}`, 20)
    const read = reader()
    const page = await read()
    expect(page.apart.map((row) => row.seq)).toEqual([open, helper, queue])
    expect([answered, done].some((seq) => page.apart.some((row) => row.seq === seq))).toBe(false)
    // Answered since: the client is told, though the row is older than its page.
    edit(open, { kind: 'question', requestId: 'q2', questions: [], answered: true })
    add({ kind: 'request-resolved', requestId: 'q2' })
    const next = await read({ held: { cursor: page.cursor, mark: page.mark, from: page.from } })
    expect(next.events.map((row) => row.seq)).toContain(open)
    expect(next.apart.map((row) => row.seq)).toEqual([helper, queue])
  })

  it('answers for a thread with nothing in it yet', async () => {
    const read = reader()
    const page = await read()
    expect([page.reset, page.complete, page.events, page.apart]).toEqual([true, true, [], []])
    add({ kind: 'user', text: 'hello' })
    expect(texts(await read({ held: { cursor: page.cursor, mark: page.mark, from: page.from } }))).toEqual(['hello'])
  })
})
