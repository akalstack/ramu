import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

it('dates a thread by its newest message or the end of its newest turn, not a helper’s or a steer’s', () => {
  const db = openDb(':memory:')
  const workspace = new Workspace(db, join(tmpdir(), 'ramu-activity-worktrees'))
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','Project',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','Thread','current','idle',100)",
  )
  db.exec(
    "INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('main','t','codex','/tmp','idle',100)",
  )
  const add = (seq: number, event: object) =>
    db.prepare('INSERT INTO agent_events (session_id,seq,event) VALUES (?,?,?)').run('main', seq, JSON.stringify(event))
  add(1, { kind: 'user', text: 'Build it', at: 1_000 })
  add(2, { kind: 'result', at: 50_000 })
  add(3, { kind: 'user', text: 'Now the docs', at: 60_000 })
  // A message steered into the running work joins it: the thread keeps its place until that work ends.
  add(5, { kind: 'user', text: 'Also the tests', steered: true, at: 70_000 })
  // A sub-agent finishing later is part of the turn, not the thread moving on.
  add(4, { kind: 'result', agentId: 'helper', at: 90_000 })
  expect(workspace.getTask('t').lastActiveAt).toBe(60_000)
  add(6, { kind: 'result', at: 95_000 })
  expect(workspace.getTask('t').lastActiveAt).toBe(95_000)
  db.close()
})
