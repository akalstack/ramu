import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { openDb, type Db } from '../src/db'
import { SessionStore } from '../src/agent/sessionStore'

let db: Db, store: SessionStore, directory: string
let seq = 0
const say = (kind: 'user' | 'text', text: string) =>
  db
    .prepare('INSERT INTO agent_events (session_id,seq,event) VALUES (?,?,?)')
    .run('main', ++seq, JSON.stringify({ kind, text }))
beforeEach(() => {
  seq = 0
  directory = mkdtempSync(join(tmpdir(), 'ramu-title-context-'))
  db = openDb(join(directory, 'state.sqlite'))
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','Project',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','Thread','current','running',0)",
  )
  db.prepare(
    "INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('main','t','codex','/tmp','running',0)",
  ).run()
  store = new SessionStore({ onEvent() {} }, db)
})
afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

it('names a thread from what the person typed, never the context Ramu adds to it', () => {
  say('user', withHiddenContext('Fix the login redirect', "This project's repositories are exactly: api (/work/api)."))
  say('text', 'Looking at the redirect.')
  say('user', withHiddenContext('Also keep the old links', 'Open tab: src/router.ts'))
  expect(store.titleContext('t')).toEqual({
    users: ['Fix the login redirect', 'Also keep the old links'],
    replies: ['Looking at the redirect.'],
  })
})

it('drops a context block whose closing tag the bounded read cut off', () => {
  say('user', withHiddenContext('Short ask', 'x'.repeat(5000)))
  expect(store.titleContext('t').users).toEqual(['Short ask'])
})
