import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { INSERT_EVENT_SQL } from '../src/agent/eventRevision'
import { bodiesOf } from '../src/agent/eventBodies'
import { buildHandoff } from '../src/agent/handoff'
import {
  deleteConversation,
  HistoryTrim,
  KEPT_MESSAGES,
  MARKER_TITLE,
  type HistoryTrimHost,
} from '../src/agent/historyTrim'

const DAY = 86_400_000
const NOW = 400 * DAY
const OLD = NOW - 100 * DAY
const LIMITS = { toolDetailsDays: 7, chatHistoryDays: 30 }

let dir: string
let db: Db
let state: Map<string, unknown>
let host: HistoryTrimHost & {
  removeAttachment: ReturnType<typeof vi.fn<(id: string) => void>>
  messagesRemoved: ReturnType<typeof vi.fn<(id: string, seq: number) => void>>
  rewound: ReturnType<typeof vi.fn<(id: string) => void>>
}
let conversations: Set<string>
let openThreads: Set<string>

function thread(taskId: string, sessionId = `s-${taskId}`) {
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'no-project', ?, 'current', 'idle', 0)",
  ).run(taskId, taskId)
  db.prepare(
    "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'claude-code', '/', 'idle', 0)",
  ).run(sessionId, taskId)
  return sessionId
}

function add(sessionId: string, event: AgentEvent): number {
  db.prepare(INSERT_EVENT_SQL).run(sessionId, sessionId, sessionId, JSON.stringify(event))
  return (db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(sessionId) as { seq: number })
    .seq
}

/** One finished turn: the person's message, thinking, a tool call and its output, the reply and its result. */
function turn(sessionId: string, at: number, text = 'hello') {
  const user = add(sessionId, { kind: 'user', text, at })
  add(sessionId, { kind: 'thinking', text: 'pondering', at })
  add(sessionId, {
    kind: 'tool-use',
    toolUseId: `tool-${user}`,
    name: 'Bash',
    summary: 'ls',
    input: 'ls -la',
    at,
  })
  add(sessionId, {
    kind: 'tool-result',
    toolUseId: `tool-${user}`,
    isError: false,
    summary: '3 files',
    content: [{ type: 'text', text: 'a\nb\nc' }],
    at,
  })
  add(sessionId, { kind: 'text', text: `reply to ${text}`, at })
  add(sessionId, { kind: 'result', isError: false, text: 'done', costUsd: 0.5, at })
  return user
}

const compacted = (sessionId: string, at = NOW - DAY) => add(sessionId, { kind: 'compaction', state: 'completed', at })

const rows = (sessionId: string) =>
  (
    db.prepare('SELECT seq, event FROM agent_events WHERE session_id = ? ORDER BY seq').all(sessionId) as {
      seq: number
      event: string
    }[]
  ).map((row) => ({ seq: row.seq, event: JSON.parse(row.event) as AgentEvent }))
const kinds = (sessionId: string) => rows(sessionId).map((row) => row.event.kind)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-history-trim-'))
  db = openDb(':memory:')
  state = new Map()
  conversations = new Set()
  openThreads = new Set()
  host = {
    isConversation: (taskId) => conversations.has(taskId),
    threadOpen: (taskId) => openThreads.has(taskId),
    removeAttachment: vi.fn<(id: string) => void>(),
    removingMessages: () => {},
    messagesRemoved: vi.fn<(id: string, seq: number) => void>(),
    rewound: vi.fn<(id: string) => void>(),
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, value),
  }
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('tool details in threads', () => {
  it('clears old tool input, output and thinking, keeping messages, replies and each call’s summary', async () => {
    const id = thread('t')
    turn(id, OLD)
    compacted(id)
    const current = turn(id, NOW, 'now')
    const result = await new HistoryTrim(db, host).run(LIMITS, NOW)
    expect(result.slimmed).toBe(3)
    const before = rows(id).filter((row) => row.seq < current)
    expect(before.map((row) => row.event.kind)).toEqual([
      'user',
      'tool-use',
      'tool-result',
      'text',
      'result',
      'compaction',
    ])
    expect(before[1]!.event).toMatchObject({ kind: 'tool-use', name: 'Bash', summary: 'ls', cleared: 7 })
    expect(before[1]!.event).not.toHaveProperty('input')
    expect(before[2]!.event).toMatchObject({ kind: 'tool-result', summary: '3 files', cleared: 7 })
    expect(before[2]!.event).not.toHaveProperty('content')
    expect(before[3]!.event).toMatchObject({ kind: 'text', text: 'reply to hello' })
    // The current turn is never touched.
    expect(
      rows(id)
        .filter((row) => row.seq >= current)
        .map((row) => row.event.kind),
    ).toEqual(['user', 'thinking', 'tool-use', 'tool-result', 'text', 'result'])
    expect(host.rewound).toHaveBeenCalledWith(id)
    // A thread is not a chat: its messages all stay.
    expect(result.deleted).toBe(0)
  })

  it('looks again from the start once a conversation was cleared and numbers its events from 1', async () => {
    const id = thread('t')
    for (let i = 0; i < 4; i++) turn(id, OLD)
    compacted(id)
    turn(id, NOW)
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    deleteConversation(db, id)
    turn(id, OLD)
    compacted(id)
    turn(id, NOW)
    expect((await new HistoryTrim(db, host).run(LIMITS, NOW + DAY)).slimmed).toBe(3)
  })

  it('clears nothing the agent has not compacted', async () => {
    const id = thread('t')
    turn(id, OLD)
    add(id, { kind: 'compaction', state: 'started', at: OLD })
    turn(id, NOW)
    const untouched = JSON.stringify(rows(id))
    expect(await new HistoryTrim(db, host).run(LIMITS, NOW)).toEqual({ slimmed: 0, deleted: 0 })
    expect(JSON.stringify(rows(id))).toBe(untouched)

    // Only rows before the latest compaction go; an old turn after it stays whole.
    const other = thread('t2')
    const summarized = turn(other, OLD)
    compacted(other, OLD + DAY)
    const after = turn(other, OLD + 2 * DAY)
    turn(other, NOW)
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    const thinking = rows(other)
      .filter((row) => row.event.kind === 'thinking')
      .map((row) => row.seq)
    expect(thinking).not.toContain(summarized + 1)
    expect(thinking).toContain(after + 1)
  })

  it('waits for a thread that works or waits for the person, whatever its age', async () => {
    const states = ['starting', 'running', 'needs-input', 'stopped']
    for (const state of states) {
      const id = thread(state)
      turn(id, OLD)
      compacted(id)
      turn(id, NOW)
      db.prepare('UPDATE agent_sessions SET state = ? WHERE id = ?').run(state, id)
    }
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    const thinking = (state: string) => kinds(`s-${state}`).filter((kind) => kind === 'thinking').length
    expect(states.map(thinking)).toEqual([2, 2, 2, 1])
    db.exec("UPDATE agent_sessions SET state = 'idle'")
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    expect(states.map(thinking)).toEqual([1, 1, 1, 1])
  })

  it('keeps what another login, host or a saved copy of the thread continues from', async () => {
    const id = thread('t')
    turn(id, OLD, 'first request')
    compacted(id)
    turn(id, NOW, 'latest request')
    db.prepare('INSERT INTO thread_checkpoints VALUES (?, ?, ?, ?, ?)').run(
      't',
      'host',
      'device',
      '{"prompt":"p"}',
      OLD,
    )
    const events = () => rows(id).map((row) => row.event)
    const since = (list: AgentEvent[]) => list.slice(list.findIndex((event) => event.kind === 'compaction'))
    const before = since(events())
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    expect(since(events())).toEqual(before)
    const handoff = buildHandoff(events()).prompt
    for (const text of ['first request', 'reply to first request', 'latest request', 'reply to latest request'])
      expect(handoff).toContain(text)
    expect(db.prepare('SELECT data FROM thread_checkpoints').all()).toEqual([{ data: '{"prompt":"p"}' }])
  })

  it('keeps tool details while the setting says never', async () => {
    const id = thread('t')
    turn(id, OLD)
    compacted(id)
    turn(id, NOW)
    expect(await new HistoryTrim(db, host).run({ toolDetailsDays: 0, chatHistoryDays: 0 }, NOW)).toEqual({
      slimmed: 0,
      deleted: 0,
    })
  })

  it('works in batches, a transaction each, and forgets the cleared rows’ large outputs', async () => {
    const file = openDb(join(dir, 'ramu.db'))
    db.close()
    db = file
    const id = thread('t')
    for (let i = 0; i < 4; i++) turn(id, OLD + i)
    compacted(id)
    turn(id, NOW)
    const exec = vi.spyOn(db, 'exec')
    const dropRows = vi.spyOn(bodiesOf(db)!, 'dropRows')
    expect((await new HistoryTrim(db, host, 5).run(LIMITS, NOW)).slimmed).toBe(12)
    expect(exec.mock.calls.filter(([sql]) => sql === 'BEGIN IMMEDIATE')).toHaveLength(3)
    expect(dropRows.mock.calls.map(([, seqs]) => seqs.length)).toEqual([5, 5, 2])
  })
})

describe('chat history', () => {
  /** A chat with `count` old turns, a compaction after them and a current turn. */
  function chat(count: number) {
    const id = thread('chat')
    conversations.add('chat')
    const starts: number[] = []
    for (let i = 0; i < count; i++) starts.push(turn(id, OLD + i, `old ${i}`))
    compacted(id)
    const current = turn(id, NOW, 'latest')
    return { id, starts, current }
  }
  const messages = (id: string) =>
    rows(id).filter(
      (row) => (row.event.kind === 'user' && row.event.from?.kind !== 'ramu') || row.event.kind === 'text',
    )

  it('deletes whole older turns, keeps the newest 50 messages and their costs, and leaves a note', async () => {
    const { id } = chat(40)
    const costs = db.prepare('SELECT COUNT(*) AS n FROM turn_costs').get() as { n: number }
    const result = await new HistoryTrim(db, host).run(LIMITS, NOW)
    expect(result.deleted).toBeGreaterThan(0)
    const kept = messages(id)
    expect(kept.length).toBeGreaterThanOrEqual(KEPT_MESSAGES)
    expect(kept.length).toBeLessThan(KEPT_MESSAGES + 2)
    // What stays begins with the person's message, after the note.
    const all = rows(id)
    const note = all.findIndex((row) => row.event.kind === 'user' && row.event.from?.kind === 'ramu')
    expect(all[note]!.event).toMatchObject({ from: { kind: 'ramu', title: MARKER_TITLE, values: { 0: '30' } } })
    expect(all[note + 1]!.event.kind).toBe('user')
    // What was recorded about the removed turns is told where they ended, which is the note's own number.
    expect(host.messagesRemoved.mock.calls).toEqual([[id, all[note]!.seq]])
    expect(db.prepare('SELECT COUNT(*) AS n FROM turn_costs').get()).toEqual(costs)

    // The note moves with the next pass instead of piling up.
    await new HistoryTrim(db, host).run(LIMITS, NOW + 2 * DAY)
    expect(rows(id).filter((row) => row.event.kind === 'user' && row.event.from?.kind === 'ramu')).toHaveLength(1)
  })

  it('keeps every message of a chat with fewer than 50', async () => {
    const { id } = chat(10)
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    expect(messages(id)).toHaveLength(22)
  })

  it('keeps an unanswered question and the card of a thread still open, and deletes the attachments only old messages used', async () => {
    const id = thread('chat')
    conversations.add('chat')
    openThreads.add('running-thread')
    add(id, {
      kind: 'user',
      text: 'look',
      attachments: [{ id: 'a-old', name: 'a.png', mimeType: 'image/png', size: 1, path: '/a' }],
      at: OLD,
    })
    add(id, {
      kind: 'files-sent',
      app: 'telegram',
      from: ['/tmp/report.pdf'],
      files: [{ id: 'a-sent', name: 'report.pdf', mimeType: 'application/pdf', size: 1, path: '/s' }],
      at: OLD,
    })
    const question = add(id, { kind: 'question', requestId: 'q1', questions: [], at: OLD })
    add(id, { kind: 'question', requestId: 'q2', questions: [], at: OLD })
    add(id, { kind: 'request-resolved', requestId: 'q2', outcome: 'answered', at: OLD })
    const card = add(id, {
      kind: 'threads-started',
      threads: [{ taskId: 'running-thread', title: 'Running', projectName: 'P' }],
      at: OLD,
    })
    add(id, {
      kind: 'threads-started',
      threads: [{ taskId: 'finished-thread', title: 'Finished', projectName: 'P' }],
      at: OLD,
    })
    add(id, {
      kind: 'user',
      text: 'again',
      attachments: [{ id: 'a-shared', name: 'b.png', mimeType: 'image/png', size: 1, path: '/b' }],
      at: OLD,
    })
    for (let i = 0; i < 30; i++) turn(id, OLD + i)
    compacted(id)
    add(id, {
      kind: 'user',
      text: 'same picture',
      attachments: [{ id: 'a-shared', name: 'b.png', mimeType: 'image/png', size: 1, path: '/b' }],
      at: NOW,
    })
    turn(id, NOW)
    await new HistoryTrim(db, host).run(LIMITS, NOW)
    const seqs = rows(id).map((row) => row.seq)
    expect(seqs).toContain(question)
    expect(seqs).toContain(card)
    expect(rows(id).some((row) => row.event.kind === 'threads-started' && row.seq !== card)).toBe(false)
    expect(rows(id).some((row) => row.event.kind === 'request-resolved')).toBe(false)
    expect(host.removeAttachment.mock.calls).toEqual([['a-old'], ['a-sent']])
  })

  it('leaves a thread’s messages alone however old they are', async () => {
    const id = thread('t')
    for (let i = 0; i < 40; i++) turn(id, OLD + i)
    compacted(id)
    turn(id, NOW)
    expect((await new HistoryTrim(db, host).run(LIMITS, NOW)).deleted).toBe(0)
    expect(rows(id).filter((row) => row.event.kind === 'user')).toHaveLength(41)
  })
})

describe('Clear conversation', () => {
  it('deletes the whole conversation, keeps its costs in Usage and gives back the attachments only it used', () => {
    const id = thread('chat')
    add(id, {
      kind: 'user',
      text: 'look',
      attachments: [{ id: 'a-only', name: 'a.png', mimeType: 'image/png', size: 1, path: '/a' }],
    })
    turn(id, OLD)
    const other = thread('t')
    add(other, {
      kind: 'user',
      text: 'shared',
      attachments: [{ id: 'a-shared', name: 'b.png', mimeType: 'image/png', size: 1, path: '/b' }],
    })
    add(id, {
      kind: 'user',
      text: 'shared too',
      attachments: [{ id: 'a-shared', name: 'b.png', mimeType: 'image/png', size: 1, path: '/b' }],
    })
    expect(deleteConversation(db, id, 5)).toEqual(['a-only'])
    expect(rows(id)).toEqual([])
    expect(db.prepare('SELECT session_id FROM turn_costs').all()).toEqual([{ session_id: `${id}:cleared:5` }])
    // Its next message starts again from the first row.
    expect(add(id, { kind: 'user', text: 'fresh start' })).toBe(1)
  })
})
