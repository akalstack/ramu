import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The disk is read as roomy, so what reclaim frees does not depend on how full the machine running the tests is.
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  statfs: async () => ({ bavail: 400_000_000, bsize: 4096, blocks: 500_000_000 }),
}))
import type { AgentEvent } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT } from '@ramu/shared/types'
import { SCRATCHPAD_REPO, scratchpadRepoId } from '@ramu/shared/workspace/scratchpad'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import { createCanUseTool, inScratchpad } from '../src/agent/permissions'
import { scratchpadCapHooks } from '../src/agent/scratchpadTools'
import { sessionGuidance } from '../src/agent/guidance'
import type { PendingRequest } from '../src/agent/types'
import { StorageService, type StorageHost, type StorageScratchpadThread } from '../src/background/storage'
import { openDb } from '../src/db'
import { registerScratchpadHandlers } from '../src/ipc/handlers/scratchpad'
import type { HandlerContext } from '../src/ipc/types'
import { KeyedLock } from '../src/ipc/keyedLock'
import { Scratchpads } from '../src/workspace/scratchpad'
import { resolveFileLink } from '../src/workspace/fileLinks'
import { Workspace } from '../src/workspace/workspace'

const MB = 1024 * 1024
let dir: string
beforeEach(() => {
  // Resolved, as the scratchpad's own paths are.
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-scratchpad-')))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('a thread’s scratchpad folder', () => {
  it('is made on first use, only for the host’s user, and a listing never makes it', async () => {
    const pads = new Scratchpads(join(dir, 'scratch'), () => 500)
    const listing = await pads.list('t1')
    expect(listing).toMatchObject({ exists: false, files: [], count: 0, bytes: 0, capBytes: 500 * MB, full: false })
    expect(existsSync(pads.pathOf('t1'))).toBe(false)

    const path = pads.ensure('t1')
    expect(path).toBe(join(dir, 'scratch', 't1'))
    expect(statSync(path).mode & 0o777).toBe(0o700)
    expect(statSync(join(dir, 'scratch')).mode & 0o777).toBe(0o700)
    // An odd id stays a single folder under the root.
    expect(pads.pathOf('../x/y')).toBe(join(dir, 'scratch', '_-x-y'))
  })

  it('lists files newest first with size and time, and says when it is at its cap', async () => {
    let cap = 1
    const pads = new Scratchpads(join(dir, 'scratch'), () => cap)
    const path = pads.ensure('t1')
    mkdirSync(join(path, 'logs'))
    writeFileSync(join(path, 'merge.mjs'), 'console.log(1)')
    writeFileSync(join(path, 'logs', 'run.log'), Buffer.alloc(MB))
    utimesSync(join(path, 'merge.mjs'), new Date(1000), new Date(1000))
    const listing = await pads.list('t1')
    expect(listing.files.map((file) => file.path)).toEqual(['logs/run.log', 'merge.mjs'])
    expect(listing.files[1]).toMatchObject({ bytes: 14, modifiedAt: 1000 })
    expect(listing).toMatchObject({ exists: true, count: 2, bytes: MB + 14, full: true })
    expect(await pads.fullMessage('t1')).toMatch(/scratchpad .* is full: it holds 1 MB of its 1 MB cap/)
    cap = 0
    expect(await pads.list('t1')).toMatchObject({ capBytes: 0, full: false })
    expect(await pads.fullMessage('t1')).toBeNull()
  })

  it('deletes a file, clears everything but keeps the folder, and refuses paths outside it', async () => {
    const pads = new Scratchpads(join(dir, 'scratch'), () => 500)
    const path = pads.ensure('t1')
    writeFileSync(join(path, 'a.txt'), 'a')
    writeFileSync(join(path, 'b.txt'), 'b')
    writeFileSync(join(dir, 'outside.txt'), 'keep')
    await pads.deleteEntry('t1', 'a.txt')
    expect(existsSync(join(path, 'a.txt'))).toBe(false)
    await expect(pads.deleteEntry('t1', '../../outside.txt')).rejects.toThrow()
    await expect(pads.deleteEntry('t1', '')).rejects.toThrow(/Clear scratchpad/)
    await pads.clear('t1')
    expect(existsSync(join(path, 'b.txt'))).toBe(false)
    expect(existsSync(path)).toBe(true)
    expect(existsSync(join(dir, 'outside.txt'))).toBe(true)
    await pads.remove('t1')
    expect(existsSync(path)).toBe(false)
  })

  it('moves a file into the working folder without overwriting or leaving it', async () => {
    const pads = new Scratchpads(join(dir, 'scratch'), () => 500)
    const path = pads.ensure('t1')
    const project = join(dir, 'project')
    mkdirSync(project)
    writeFileSync(join(path, 'merge.mjs'), 'merge')
    writeFileSync(join(project, 'taken.mjs'), 'mine')
    await expect(pads.moveTo('t1', 'merge.mjs', project, 'taken.mjs')).rejects.toThrow(/already exists/)
    await expect(pads.moveTo('t1', 'merge.mjs', project, '../escape.mjs')).rejects.toThrow()
    expect(await pads.moveTo('t1', 'merge.mjs', project, 'scripts/merge.mjs')).toBe('scripts/merge.mjs')
    expect(existsSync(join(project, 'scripts', 'merge.mjs'))).toBe(true)
    expect(existsSync(join(path, 'merge.mjs'))).toBe(false)
  })
})

describe('writing in the scratchpad', () => {
  it('needs no card in any access mode, but a link out of it does not count', async () => {
    const pads = new Scratchpads(join(dir, 'scratch'), () => 500)
    const scratchpad = pads.ensure('t1')
    mkdirSync(join(dir, 'elsewhere'))
    symlinkSync(join(dir, 'elsewhere'), join(scratchpad, 'out'))
    expect(inScratchpad(scratchpad, join(scratchpad, 'new', 'merge.mjs'))).toBe(true)
    expect(inScratchpad(scratchpad, join(scratchpad, 'out', 'x.txt'))).toBe(false)
    expect(inScratchpad(scratchpad, 'relative.txt')).toBe(false)

    for (const access of ['auto', 'edits'] as const) {
      const pending = new Map<string, PendingRequest>()
      const events: AgentEvent[] = []
      const canUseTool = createCanUseTool({
        settings: { ...DEFAULT_AGENT_SETTINGS, access },
        pending,
        record: (event) => events.push(event),
        setState: () => {},
        scratchpad,
      })
      const options = { signal: new AbortController().signal, toolUseID: 'w', requestId: 'w' }
      const input = { file_path: join(scratchpad, 'merge.mjs'), content: 'x' }
      expect(await canUseTool('Write', input, options)).toEqual({ behavior: 'allow', updatedInput: input })
      // Outside it, the access mode decides as before: a card waits for the person.
      void canUseTool('Write', { file_path: join(dir, 'elsewhere', 'x'), content: 'x' }, options)
      await Promise.resolve()
      expect(pending.size).toBe(1)
      expect(events.some((event) => event.kind === 'permission-request')).toBe(true)
    }
  })

  it('refuses file writes at the cap and tells the agent once until there is room', async () => {
    const scratchpad = new Scratchpads(join(dir, 'scratch'), () => 500).ensure('t1')
    let message: string | null = 'The scratchpad is full.'
    let now = 0
    const hooks = scratchpadCapHooks(
      scratchpad,
      async () => message,
      () => now,
    )
    const pre = hooks.PreToolUse![0]!.hooks[0]!
    const post = hooks.PostToolUse![0]!.hooks[0]!
    const signal = { signal: new AbortController().signal }
    const write = (path: string) =>
      pre({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path } } as never, 'id', signal)
    const ran = () => post({ hook_event_name: 'PostToolUse', tool_name: 'Bash' } as never, 'id', signal)
    expect(await write(join(scratchpad, 'big.log'))).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'The scratchpad is full.' },
    })
    // A write elsewhere is not the scratchpad's to refuse.
    expect(await write(join(dir, 'project', 'a.ts'))).toEqual({})
    expect(await ran()).toMatchObject({ hookSpecificOutput: { additionalContext: 'The scratchpad is full.' } })
    expect(await ran()).toEqual({})
    message = null
    now += 60_000
    expect(await ran()).toEqual({})
    message = 'Full again.'
    now += 60_000
    expect(await ran()).toMatchObject({ hookSpecificOutput: { additionalContext: 'Full again.' } })
    // A write that fills it is measured right away, so the next one is refused without waiting out the last check.
    message = null
    expect(await ran()).toEqual({})
    expect(await write(join(scratchpad, 'a.md'))).toEqual({})
    message = 'Filled by that write.'
    const wrote = (path: string) =>
      post(
        { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: path } } as never,
        'id',
        signal,
      )
    expect(await wrote(join(scratchpad, 'dump.bin'))).toMatchObject({
      hookSpecificOutput: { additionalContext: 'Filled by that write.' },
    })
    expect(await write(join(scratchpad, 'more.md'))).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'Filled by that write.' },
    })
  })

  it('is named in the session guidance with what goes there', () => {
    const text = sessionGuidance({
      questions: 'async',
      advisor: false,
      goal: null,
      memory: undefined,
      toolSearch: false,
      learning: undefined,
      scratchpad: '/home/me/.ramu/scratch/t1',
    })
    expect(text).toContain('Scratchpad: /home/me/.ramu/scratch/t1')
    expect(text).toContain('not in the working folder; keep the working folder for real deliverables')
    expect(
      sessionGuidance({
        questions: 'async',
        advisor: false,
        goal: null,
        memory: undefined,
        toolSearch: false,
        learning: undefined,
      }),
    ).not.toContain('Scratchpad:')
  })
})

describe('the scratchpad in a workspace', () => {
  it('sits beside the worktrees, opens in file views and links, and goes with its deleted thread', async () => {
    const ws = new Workspace(openDb(':memory:'), join(dir, 'worktrees'))
    const task = await ws.createTask({ projectId: NO_PROJECT, title: 'Merge', mode: 'current' })
    const path = ws.scratchpads.ensure(task.id)
    expect(path).toBe(join(dir, 'scratch', task.id))
    expect(ws.managedFolders()).toContain(join(dir, 'scratch'))
    // Not one of the thread's folders, so the Explorer's tree, search and Source Control leave it out.
    expect(ws.fileBindings(task.id).map((binding) => binding.repoId)).not.toContain(SCRATCHPAD_REPO)
    expect(ws.getBinding(task.id, SCRATCHPAD_REPO).cwd).toBe(path)
    expect(ws.scratchpadBinding('project:whatever')).toBeNull()
    // File tabs belong to the checkout, which other threads may share: there a tab names the thread.
    expect(ws.getBinding(`project:${NO_PROJECT}`, scratchpadRepoId(task.id)).cwd).toBe(path)
    expect(ws.scratchpadBinding('project:another', scratchpadRepoId(task.id))).toBeNull()
    const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Other', mode: 'current' })
    expect(ws.scratchpadBinding(other.id, scratchpadRepoId(task.id))).toBeNull()
    expect(() => ws.getBinding(other.id, scratchpadRepoId(task.id))).toThrow('Only a thread has a scratchpad.')
    writeFileSync(join(path, 'report.md'), '# Report')
    expect(await resolveFileLink(ws, task.id, join(path, 'report.md'))).toEqual({
      repoId: scratchpadRepoId(task.id),
      path: 'report.md',
    })
    await ws.deleteTask(task.id, false)
    expect(existsSync(path)).toBe(false)
  })

  it('lists, deletes, clears and promotes through the Explorer’s calls, never while a command runs from it', async () => {
    const ws = new Workspace(openDb(':memory:'), join(dir, 'worktrees'))
    const task = await ws.createTask({ projectId: NO_PROJECT, title: 'Merge', mode: 'current' })
    const path = ws.scratchpads.ensure(task.id)
    writeFileSync(join(path, 'merge.mjs'), 'merge')
    writeFileSync(join(path, 'notes.md'), 'notes')
    let commands: BackgroundTerminalInfo[] = []
    const context = {
      workspace: ws,
      lock: new KeyedLock(),
      terminals: { listBackground: () => commands },
      cwdOf: (taskId: string, repoId: string) => ws.getBinding(taskId, repoId).cwd,
    } as unknown as HandlerContext
    const calls = registerScratchpadHandlers(context)
    const run = (name: string, ...args: unknown[]) => (calls[name]!.run as (...a: unknown[]) => unknown)(...args)

    const listing = (await run('scratchpad.list', task.id)) as { count: number; files: { path: string }[] }
    expect(listing.count).toBe(2)
    expect(listing.files.map((file) => file.path).sort()).toEqual(['merge.mjs', 'notes.md'])
    await expect(async () => run('scratchpad.list', 'project:p')).rejects.toThrow(/Only a thread/)

    commands = [
      {
        id: 'c1',
        taskId: task.id,
        repoId: null,
        cwd: ws.agentScope(task.id).cwd,
        command: `node ${path}/merge.mjs`,
        state: 'running',
        startedAt: 0,
        endedAt: null,
        exitCode: null,
        cursor: 0,
        capabilities: { inspect: true, stop: true, forceStop: true, input: false },
      },
    ]
    await expect(async () => run('scratchpad.clear', task.id)).rejects.toThrow(/still runs from the scratchpad/)
    await expect(async () => run('scratchpad.delete', task.id, 'merge.mjs')).rejects.toThrow(/Stop it first/)
    await run('scratchpad.delete', task.id, 'notes.md')
    expect(existsSync(join(path, 'notes.md'))).toBe(false)

    commands = [{ ...commands[0]!, state: 'exited' }]
    expect(await run('scratchpad.moveToProject', task.id, 'merge.mjs', 'general', 'scripts/merge.mjs')).toBe(
      'scripts/merge.mjs',
    )
    expect(existsSync(join(ws.agentScope(task.id).cwd, 'scripts', 'merge.mjs'))).toBe(true)
    writeFileSync(join(path, 'left.txt'), 'x')
    await run('scratchpad.clear', task.id)
    expect((await run('scratchpad.list', task.id)) as { count: number }).toMatchObject({ count: 0, exists: true })
  })
})

describe('scratchpads in storage', () => {
  const host = (threads: Map<string, StorageScratchpadThread>, removed: string[], inUse = new Set<string>()) => {
    const value: StorageHost = {
      userData: join(dir, 'data'),
      worktreesRoot: join(dir, 'worktrees'),
      trashRoot: join(dir, 'trash'),
      otherCaches: () => [],
      threads: () => [],
      releaseWorktrees: async () => true,
      emptyTrash: async () => {},
      limits: () => ({ worktreeDays: 1, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }),
      attachmentsInUse: async () => new Set(),
      scratchpadRoot: join(dir, 'scratch'),
      scratchpadThreads: () => threads,
      worktreeClaim: async () => 'mine',
      scratchpadClaim: (name) => (threads.has(name) ? 'unknown' : 'mine'),
      scratchpadInUse: (taskId) => inUse.has(taskId),
      removeScratchpad: async (taskId) => {
        removed.push(taskId)
        rmSync(join(dir, 'scratch', taskId), { recursive: true, force: true })
      },
    }
    return value
  }
  const thread = (state: StorageScratchpadThread['state'], over: Partial<StorageScratchpadThread> = {}) => ({
    title: state,
    projectId: 'p',
    projectName: 'Shop',
    state,
    busy: false,
    held: false,
    lastActiveAt: 0,
    ...over,
  })

  it('counts them with Ramu’s caches and frees those of archived and deleted threads by themselves', async () => {
    mkdirSync(join(dir, 'data'), { recursive: true })
    const pads = new Scratchpads(join(dir, 'scratch'), () => 500)
    for (const id of ['open', 'archived', 'busy', 'gone', 'running']) {
      writeFileSync(join(pads.ensure(id), 'log.txt'), Buffer.alloc(64 * 1024))
    }
    const threads = new Map([
      ['open', thread('active')],
      ['archived', thread('archived')],
      ['busy', thread('archived', { busy: true })],
      ['running', thread('archived')],
    ])
    const removed: string[] = []
    const storage = new StorageService(host(threads, removed, new Set(['running'])))
    await storage.measure()
    const snapshot = await storage.snapshot()
    expect(snapshot.scratchpadBytes).toBeGreaterThanOrEqual(5 * 64 * 1024)
    expect(snapshot.totals.caches).toBe(snapshot.scratchpadBytes)
    const items = new Map(snapshot.items.map((item) => [item.id, item]))
    expect(items.get('scratchpad:open')).toMatchObject({ category: 'caches', thread: 'active', removable: false })
    expect(items.get('scratchpad:gone')).toMatchObject({ thread: 'none', removable: true })
    expect(items.get('scratchpad:busy')).toMatchObject({ busy: true, removable: false })

    await storage.reclaim()
    // A command still running from one keeps it until it ends.
    expect(removed.sort()).toEqual(['archived', 'gone'])
    expect(existsSync(pads.pathOf('open'))).toBe(true)
    expect(existsSync(pads.pathOf('running'))).toBe(true)
  })
})
