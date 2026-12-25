import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { CHAT_PROJECT_REFUSAL, Workspace } from '../src/workspace/workspace'
import { InAppChat } from '../src/connectors/channels/inAppChat'

let tmp: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-chat-project-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

describe('a chat is never given a project', () => {
  it('refuses to move a chat into a project and leaves it a chat', async () => {
    const chat = await new InAppChat(db, ws, true, () => 'en').start()
    expect(() => ws.moveTaskToProject(chat, 'any-project')).toThrow(CHAT_PROJECT_REFUSAL)
    expect(ws.getTask(chat).projectId).toBe(NO_PROJECT)
  })

  it('still moves an ordinary no-project thread past the chat check', async () => {
    const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Scratch', mode: 'current' })
    expect(() => ws.moveTaskToProject(thread.id, 'missing')).not.toThrow(CHAT_PROJECT_REFUSAL)
  })

  it('makes a bound chat a chat again, and refuses a thread that was never a chat', async () => {
    const chat = await new InAppChat(db, ws, true, () => 'en').start()
    db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run('some-project', chat)
    expect(ws.returnTaskToChat(chat).projectId).toBe(NO_PROJECT)
    expect(() => ws.returnTaskToChat(chat)).toThrow('already a project')
    const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Scratch', mode: 'current' })
    db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run('some-project', thread.id)
    expect(() => ws.returnTaskToChat(thread.id)).toThrow('Only a project')
  })
})
