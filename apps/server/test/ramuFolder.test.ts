import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT, type AgentEvent, type AgentSessionInfo } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { choreThread, profileRamuFolder, threadFolderName } from '../src/workspace/ramuFolder'
import { RamuChat } from '../src/background/ramuChat'
import { administratorAskHooks, projectFolderHooks } from '../src/agent/permissions'
import { administratorCommand } from '../src/agent/dangerousCommands'

let tmp: string, ramu: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-folder-test-'))
  ramu = join(tmp, 'Ramu')
  process.env.RAMU_FOLDER = ramu
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

const thread = (title: string) => ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
const real = (path: string) => realpathSync(path)

describe('threads with no project', () => {
  it('names folders every desktop accepts', () => {
    expect(threadFolderName('Sort photos: Bali/Lombok?')).toBe('Sort photos Bali Lombok')
    expect(threadFolderName('  ..hidden. ')).toBe('hidden')
    expect(threadFolderName('CON')).toBe('Thread CON')
    expect(threadFolderName('***')).toBe('Thread')
    expect(threadFolderName('x'.repeat(200))).toHaveLength(40)
  })

  it('keeps names short, cut at a word, and never splits an emoji', () => {
    expect(threadFolderName('Ramu redesign competitor research and sample mockups (desktop)')).toBe(
      'Ramu redesign competitor research and',
    )
    expect(threadFolderName('feature/very-long-branch-name-that-goes-on-and-on-forever')).toBe(
      'feature very-long-branch-name-that-goes',
    )
    const rocket = threadFolderName(`${'a'.repeat(39)}🚀🚀 more`)
    expect(rocket).toBe(`${'a'.repeat(39)}🚀`)
    expect(threadFolderName('🚀 Rilis alpha.7')).toBe('🚀 Rilis alpha.7')
    expect(threadFolderName('リリースノートを書く')).toBe('リリースノートを書く')
  })

  it('works in a folder named after its title, deduplicated and kept across a rename', async () => {
    const first = await thread('Receipts')
    const second = await thread('Receipts')
    expect(ws.agentScope(first.id).cwd).toBe(real(join(ramu, 'Receipts')))
    expect(ws.agentScope(second.id).cwd).toBe(real(join(ramu, 'Receipts 2')))
    ws.renameTask(first.id, 'Spreadsheet of receipts')
    expect(ws.agentScope(first.id).cwd).toBe(real(join(ramu, 'Receipts')))
    expect(ws.fileBindings(first.id)[0]!.cwd).toBe(real(join(ramu, 'Receipts')))
    // A folder the person already has is never taken over.
    mkdirSync(join(ramu, 'Notes'))
    expect(ws.agentScope((await thread('Notes')).id).cwd).toBe(real(join(ramu, 'Notes 2')))
  })

  it('keeps a folder it already had among Ramu’s data, and browsing allocates nothing', async () => {
    const old = await thread('Old chat')
    const legacy = join(tmp, 'data', 'chats', old.id)
    mkdirSync(legacy, { recursive: true })
    expect(ws.agentScope(old.id).cwd).toBe(real(legacy))
    const fresh = await thread('Not started')
    expect(ws.explorerBindings(fresh.id)).toEqual([])
    expect(existsSync(join(ramu, 'Not started'))).toBe(false)
  })

  it('removes an empty folder when the thread is finished, keeps one with files, and makes it again in place', async () => {
    const empty = await thread('Research')
    const folder = ws.agentScope(empty.id).cwd
    const used = await thread('Receipts')
    const kept = ws.agentScope(used.id).cwd
    writeFileSync(join(kept, 'list.txt'), 'kept')
    expect(ws.removeEmptyThreadFolder(empty.id)).toBe(true)
    expect(ws.removeEmptyThreadFolder(used.id)).toBe(false)
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(kept, 'list.txt'), 'utf8')).toBe('kept')
    // Its name stays its own while it is gone, so a new thread with the same title does not take it.
    expect(ws.agentScope((await thread('Research')).id).cwd).toBe(real(join(ramu, 'Research 2')))
    expect(ws.agentScope(empty.id).cwd).toBe(folder)
    expect(existsSync(folder)).toBe(true)
  })

  it('sweeps empty folders of done and archived threads, never of open ones or the chat', async () => {
    const done = await thread('Done chore')
    const archived = await thread('Archived chore')
    const open = await thread('Open chore')
    for (const task of [done, archived, open]) ws.agentScope(task.id)
    ws.setDone(done.id, true)
    ws.setArchived(archived.id, true)
    expect(ws.removeEmptyFinishedThreadFolders()).toBe(2)
    expect(existsSync(join(ramu, 'Done chore'))).toBe(false)
    expect(existsSync(join(ramu, 'Archived chore'))).toBe(false)
    expect(existsSync(join(ramu, 'Open chore'))).toBe(true)
    expect(existsSync(ramu)).toBe(true)
  })

  it('uses the Ramu folder itself for the No project view', () => {
    expect(ws.agentScope(`project:${NO_PROJECT}`).cwd).toBe(real(ramu))
  })

  it('moves a deleted thread’s folder to the trash, where it can be undone', async () => {
    const task = await thread('Tidy downloads')
    const folder = ws.agentScope(task.id).cwd
    writeFileSync(join(folder, 'list.txt'), 'kept')
    await ws.deleteTask(task.id, false)
    expect(existsSync(folder)).toBe(false)
    const [step] = ws.trash.steps(task.id)
    expect(step).toMatchObject({ kind: 'trash', count: 1, undone: false })
    await ws.trash.undo(step!.id)
    expect(readFileSync(join(folder, 'list.txt'), 'utf8')).toBe('kept')
  })
})

describe('Ramu’s chat', () => {
  const agents = (sessions: AgentSessionInfo[] = [], events: AgentEvent[] = [], percent = 0) => {
    const fresh: string[] = []
    return {
      fresh,
      agents: {
        list: () => sessions,
        get: (id: string) => sessions.find((s) => s.id === id)!,
        userMessageSeqs: () => events.flatMap((e, i) => (e.kind === 'user' && !e.agentId ? [i + 1] : [])),
        eventsOfKinds: (_id: string, kinds: AgentEvent['kind'][]) => events.filter((e) => kinds.includes(e.kind)),
        context: () => ({ used: percent, max: 100, percent, at: 0 }),
        startFresh: async (id: string) => {
          fresh.push(id)
        },
        openIdle: (taskId: string) => {
          const session = { id: `idle-${taskId}`, taskId } as AgentSessionInfo
          sessions.push(session)
          return session
        },
      } as unknown as ConstructorParameters<typeof RamuChat>[1],
    }
  }

  it('is one thread working in the Ramu folder, made again after it is deleted', async () => {
    const chat = new RamuChat(ws, agents().agents)
    const [a, b] = await Promise.all([chat.ensure(), chat.ensure()])
    expect(a).toEqual(b)
    expect(a.folder).toBe(real(ramu))
    expect(await chat.ensure()).toEqual(a)
    expect(ws.getTask(a.taskId)).toMatchObject({
      projectId: NO_PROJECT,
      title: 'Main chat',
      titleSource: 'manual',
      kind: 'ramu-chat',
    })
    // A name automatic titling gave it before is taken back.
    db.prepare("UPDATE tasks SET title = 'Greeting', title_source = 'generated' WHERE id = ?").run(a.taskId)
    await chat.ensure()
    expect(ws.getTask(a.taskId)).toMatchObject({ title: 'Main chat', titleSource: 'manual' })
    // The name an older version gave it becomes the main chat's.
    db.prepare("UPDATE tasks SET title = 'Ramu', title_source = 'manual' WHERE id = ?").run(a.taskId)
    await chat.ensure()
    expect(ws.getTask(a.taskId).title).toBe('Main chat')
    expect(choreThread(db, a.taskId)).toBe('chat')
    await ws.deleteTask(a.taskId, false)
    // Deleting the chat never takes the Ramu folder with it.
    expect(existsSync(ramu)).toBe(true)
    const again = await chat.ensure()
    expect(again.taskId).not.toBe(a.taskId)
    expect(again.folder).toBe(real(ramu))
  })

  it('starts a fresh session before a message when the last one began on an earlier day or is too full', async () => {
    const chat = new RamuChat(ws, agents().agents)
    const { taskId } = await chat.ensure()
    const yesterday = Date.now() - 86_400_000 * 2
    const session = { id: 's1', taskId, state: 'idle', createdAt: yesterday } as AgentSessionInfo
    const asked: AgentEvent[] = [{ kind: 'user', text: 'hi', at: yesterday }]
    const old = agents([session], asked)
    expect(await new RamuChat(ws, old.agents).rollIfDue('s1')).toBe(true)
    expect(old.fresh).toEqual(['s1'])
    const today = agents([{ ...session, createdAt: Date.now() }], asked)
    expect(await new RamuChat(ws, today.agents).rollIfDue('s1')).toBe(false)
    const full = agents([{ ...session, createdAt: Date.now() }], asked, 60)
    expect(await new RamuChat(ws, full.agents).rollIfDue('s1')).toBe(true)
    const other = agents([{ ...session, taskId: (await thread('Other')).id }], asked, 90)
    expect(await new RamuChat(ws, other.agents).rollIfDue('s1')).toBe(false)
  })
})

describe('chore guards', () => {
  const decide = async (hooks: ReturnType<typeof administratorAskHooks>, tool: string, input: unknown) =>
    hooks.PreToolUse![0]!.hooks[0]!(
      { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input } as never,
      'id',
      {
        signal: new AbortController().signal,
      },
    )

  it('keeps Ramu’s chat out of project folders and lets it write in the Ramu folder', async () => {
    const project = join(tmp, 'code', 'shop')
    mkdirSync(project, { recursive: true })
    mkdirSync(ramu, { recursive: true })
    const hooks = projectFolderHooks(ramu, () => [real(project)])
    expect(await decide(hooks, 'Write', { file_path: join(project, 'src', 'new.ts') })).toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringContaining('thread_start'),
      },
    })
    expect(await decide(hooks, 'Edit', { file_path: join(ramu, 'notes.md') })).toEqual({})
    expect(await decide(hooks, 'Write', { file_path: 'receipts.csv' })).toEqual({})
    expect(await decide(hooks, 'Write', { file_path: join(tmp, 'elsewhere.txt') })).toEqual({})
  })

  it('asks every time for a command with administrator rights', async () => {
    const hooks = administratorAskHooks()
    expect(
      await decide(hooks, 'Bash', { command: 'sudo sh -c "echo 127.0.0.1 api.local >> /etc/hosts"' }),
    ).toMatchObject({ hookSpecificOutput: { permissionDecision: 'ask' } })
    for (const command of [
      'brew install ffmpeg && sudo systemctl restart postgresql',
      'env FOO=1 doas reboot',
      'bash -lc "sudo rm /tmp/x"',
      'echo $(sudo cat /etc/shadow)',
      '/usr/bin/sudo ls',
    ])
      expect(administratorCommand(command), command).toBe('Runs with administrator rights')
    for (const command of ['ls ~/Downloads', 'echo pseudo', 'grep sudoers notes.txt', 'brew install ffmpeg'])
      expect(administratorCommand(command), command).toBeNull()
    expect(await decide(hooks, 'Bash', { command: 'ls' })).toEqual({})
  })
})

describe('the Ramu folder of a profile', () => {
  const installed = '/Users/me/Library/Application Support/Ramu'
  it('is ~/Ramu only for the installed profile', () => {
    expect(profileRamuFolder(installed, installed, {})).toBeNull()
    expect(profileRamuFolder(`${installed}/`, installed, {})).toBeNull()
  })
  it('stays inside any other profile, and in fake-agent or e2e runs', () => {
    expect(profileRamuFolder('/tmp/x/profile', installed, {})).toBe(join('/tmp/x/profile', 'Ramu'))
    expect(profileRamuFolder(installed, installed, { RAMU_FAKE_AGENT: '1' })).toBe(join(installed, 'Ramu'))
    expect(profileRamuFolder(installed, installed, { RAMU_E2E_HEADLESS: '1' })).toBe(join(installed, 'Ramu'))
  })
  it('gives way to an explicit RAMU_FOLDER', () => {
    expect(profileRamuFolder('/tmp/x/profile', installed, { RAMU_FOLDER: '/tmp/elsewhere' })).toBeNull()
  })
})
