import { expect, it } from 'vitest'
import { openDb } from '../src/db'
import { attachmentsInUse } from '../src/background/attachmentsInUse'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

it('names what the given threads’ histories and saved drafts show, not other threads’ files', async () => {
  const db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  const session = db.prepare(
    "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'codex', '/', 'idle', 0)",
  )
  const event = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)')
  session.run('s1', 'open')
  session.run('s2', 'finished')
  event.run('s1', JSON.stringify({ kind: 'user', attachments: [{ id: id(1) }] }))
  event.run('s2', JSON.stringify({ kind: 'user', attachments: [{ id: id(2) }] }))
  db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run('draft', JSON.stringify([id(3)]))

  expect([...(await attachmentsInUse(db, ['open']))].sort()).toEqual([id(1), id(3)])
  db.close()
})
