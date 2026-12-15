import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import type { TouchedProjects } from '@ramu/shared/chat/touchedProjects'
import { openDb } from '../src/db'
import { createDispatcher, type Services } from '../src/ipc'
import { Workspace } from '../src/workspace/workspace'

let tmp: string
let ws: Workspace
let db: ReturnType<typeof openDb>

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-touched-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'worktrees'))
})
afterEach(() => {
  delete process.env.RAMU_FOLDER
  rmSync(tmp, { recursive: true, force: true })
})

const link = (chat: string, thread: string, at: number, host: string | null = null) =>
  db
    .prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at, source_host) VALUES (?, ?, ?, ?, 1, ?, ?)',
    )
    .run(`link-${thread}`, `group-${chat}`, chat, thread, at, host)

describe('chats.touched', () => {
  it('lists the threads a chat started with their surviving checkout, and names those whose checkout is gone', async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Chat', mode: 'current' })
    const kept = await ws.createTask({ projectId: NO_PROJECT, title: 'Kept', mode: 'current' })
    const lost = await ws.createTask({ projectId: NO_PROJECT, title: 'Lost', mode: 'current' })
    const unrelated = await ws.createTask({ projectId: NO_PROJECT, title: 'Other', mode: 'current' })
    link(chat.id, kept.id, 1)
    link(chat.id, lost.id, 2)
    link(chat.id, 'deleted-thread', 3)
    link(unrelated.id, chat.id, 4)
    // A chat's folder is made when it is first used.
    ws.fileBindings(kept.id)
    rmSync(ws.fileBindings(lost.id)[0]!.cwd, { recursive: true, force: true })
    const dispatcher = createDispatcher(
      { userData: join(tmp, 'profile'), send: () => {}, native: async () => undefined },
      { workspace: ws } as Services,
    )
    try {
      const touched = (await dispatcher.invoke('chats.touched', [chat.id])) as TouchedProjects
      expect(touched.threads.map((thread) => thread.taskId)).toEqual([kept.id])
      expect(touched.threads[0]!.checkouts).toEqual([{ repoId: 'general', repoName: 'Thread files', branch: null }])
      expect(touched.gone).toEqual([{ taskId: lost.id, title: 'Lost' }])
      expect(touched.remote).toEqual([])
    } finally {
      dispatcher.close()
    }
  })
})
