import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import type { TouchedProjects } from '@ramu/shared/chat/touchedProjects'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { openDb } from '../src/db'
import { createDispatcher, type Services } from '../src/ipc'
import { deviceMayInvoke } from '../src/remote/access'
import type { DeviceInfo } from '../src/remote/devices'
import { Workspace } from '../src/workspace/workspace'

let tmp: string
let ws: Workspace
let db: ReturnType<typeof openDb>

const saved = process.env.RAMU_FOLDER

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-touched-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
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

  it('refuses chats.touched, files, git, and terminals to viewers and paired hosts', () => {
    const viewer = { id: 'v', name: 'Viewer', role: 'viewer' } as DeviceInfo
    const pairedHost = { id: 'h', name: 'Host', role: 'owner', kind: 'host' } as DeviceInfo
    for (const method of ['chats.touched', 'files.all', 'files.read', 'git.status', 'git.commit', 'term.open']) {
      expect(viewerMayInvoke(method)).toBe(false)
      expect(deviceMayInvoke(viewer, method)).toBe(false)
      expect(deviceMayInvoke(pairedHost, method)).toBe(false)
    }
  })

  it('commits to the selected project checkout, not the chat folder, and persists terminal taskId', async () => {
    const repoDir = join(tmp, 'repo')
    execFileSync('git', ['init', '-b', 'main', repoDir])
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'test@example.com'])
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Test User'])
    writeFileSync(join(repoDir, 'a.txt'), 'initial\n')
    execFileSync('git', ['-C', repoDir, 'add', 'a.txt'])
    execFileSync('git', ['-C', repoDir, 'commit', '-m', 'init'])

    const project = ws.createProject('Alpha')
    const repo = await ws.addRepository(project.id, repoDir)
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Chat', mode: 'current' })
    const chatFolder = ws.fileBindings(chat.id)[0]!.cwd
    writeFileSync(join(chatFolder, 'note.txt'), 'chat note\n')
    writeFileSync(join(repoDir, 'a.txt'), 'updated from chat\n')

    const dispatcher = createDispatcher(
      { userData: join(tmp, 'profile'), send: () => {}, native: async () => undefined },
      {
        workspace: ws,
        agents: { activeWriter: () => null },
        watchers: { ensure() {}, git: { invalidate: async () => {} } },
        storedPreferences: () => ({}),
      } as unknown as Services,
    )
    try {
      const ctx = `project:${project.id}`
      await dispatcher.invoke('git.stage', [ctx, repo.id, ['a.txt']])
      await dispatcher.invoke('git.commit', [ctx, repo.id, 'Update alpha'])
      const log = execFileSync('git', ['-C', repoDir, 'log', '-n', '1', '--pretty=%s'], { encoding: 'utf8' }).trim()
      expect(log).toBe('Update alpha')

      await dispatcher.invoke('ui.setTask', [
        chat.id,
        {
          views: [{ kind: 'terminal', id: 'term-1', repoId: repo.id, taskId: ctx }],
          activeViewId: 'term-1',
        },
      ])
      const saved = ws.getTaskUi(chat.id)
      expect(saved.views[0]).toMatchObject({ kind: 'terminal', id: 'term-1', repoId: repo.id, taskId: ctx })
    } finally {
      dispatcher.close()
    }
  })
})
