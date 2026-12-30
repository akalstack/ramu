import { expect, it } from 'vitest'
import { openDb } from '../src/db'
import { endedTurnOutcome } from '../src/background/threadOutcome'

it('tells another agent why a thread failed, not whose login it was on', () => {
  const db = openDb(':memory:')
  db.exec(`INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1);
    INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Thread','current','idle',1);
    INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1);`)
  const text = 'Signed in as someone@made-up.example. The plan limit was reached.'
  db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
    's',
    JSON.stringify({ kind: 'result', isError: true, text }),
  )
  expect(endedTurnOutcome(db, 's')).toEqual({
    status: 'failed',
    error: 'Signed in as [email hidden]. The plan limit was reached.',
  })
  db.close()
})
