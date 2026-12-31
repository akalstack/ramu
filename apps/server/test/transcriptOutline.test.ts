import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { eventWrites } from '../src/agent/eventWrites'
import { buildHandoff, transcriptOf } from '../src/agent/handoff'
import { transcriptOutline } from '../src/agent/transcriptOutline'
import { ownRecall } from '../src/memory/sessionSearch'

function withThread(events: AgentEvent[], check: (db: ReturnType<typeof openDb>) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-outline-'))
  const db = openDb(join(dir, 'ramu.db'))
  try {
    db.exec(`INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'no-project', 'T', 'current', 'idle', 0);
      INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('s', 't', 'codex', '/', 'idle', 0);`)
    for (const event of events) eventWrites(db).insert('s', event)
    eventWrites(db).commit(true)
    check(db)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

const turns = (count: number, words: string): AgentEvent[] =>
  Array.from({ length: count }, (_, n): AgentEvent[] => [
    { kind: 'user', text: `Request ${n} ${words}` },
    { kind: 'thinking', text: 'Not for anyone else' },
    { kind: 'tool-use', toolUseId: `c${n}`, name: 'Bash', summary: `run ${n}`, input: 'i'.repeat(500) },
    { kind: 'tool-result', toolUseId: `c${n}`, isError: n % 2 === 1, summary: `ran ${n}` },
    { kind: 'text', text: `Reply ${n} ${words}` },
  ]).flat()

it('reads the same conversation as the whole events do, large tool output with a long summary included', () => {
  const events: AgentEvent[] = [
    ...turns(4, 'words'),
    { kind: 'tool-use', toolUseId: 'big', name: 'Write', summary: 'w'.repeat(5_000), input: 'x'.repeat(60_000) },
    {
      kind: 'tool-result',
      toolUseId: 'big',
      isError: true,
      summary: 'r'.repeat(5_000),
      content: [{ type: 'text', text: 'y'.repeat(60_000) }],
    },
    { kind: 'agent', agentId: 'h', name: 'Helper', status: 'completed', summary: 'Found it' },
    { kind: 'text', agentId: 'h', text: 'From the helper' },
  ]
  withThread(events, (db) => {
    const outline = [...transcriptOutline(db, 's')]
    expect(outline).toHaveLength(events.length)
    expect(JSON.stringify(outline).length).toBeLessThan(20_000)
    expect(transcriptOf(outline)).toBe(transcriptOf(events))
    const options = { from: 'codex' as const, to: 'claude-code' as const, budgetBytes: 9_000 }
    expect(buildHandoff(outline, options)).toEqual(buildHandoff(events, options))
  })
})

it('keeps the start and the end of a very long conversation', () => {
  const events = turns(4_000, 'some words of a long conversation')
  const kept = transcriptOf(events)
  expect(kept.startsWith('USER: Request 0 ')).toBe(true)
  expect(kept.endsWith('Reply 3999 some words of a long conversation')).toBe(true)
  const [start, end] = kept.split('\n[Middle of older transcript omitted]\n')
  expect([start!.length, end!.length]).toEqual([20_000, 100_000])
})

it('recalls a thread’s own events by their place, however its numbers run', () => {
  withThread(turns(6, 'words'), (db) => {
    // Rows cleared earlier leave gaps in the numbers.
    db.prepare("DELETE FROM agent_events WHERE session_id = 's' AND seq BETWEEN 3 AND 7").run()
    const recalled = (startSeq: number, limit: number, narrow = {}) =>
      ownRecall(db, 's', startSeq, limit, narrow).map(({ seq, event }) => {
        const { kind, text } = event as { kind: string; text?: string }
        return [seq, text ?? kind]
      })
    expect(recalled(3, 3)).toEqual([
      [3, 'tool-use'],
      [4, 'tool-result'],
      [5, 'Reply 1 words'],
    ])
    expect(recalled(1, 5, { kinds: ['user'], last: 2 })).toEqual([
      [16, 'Request 4 words'],
      [21, 'Request 5 words'],
    ])
    expect(recalled(20, 5, { kinds: ['user'] })).toEqual([[21, 'Request 5 words']])
    expect(recalled(100, 5)).toEqual([])
  })
})
