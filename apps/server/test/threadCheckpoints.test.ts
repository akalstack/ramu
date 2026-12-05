import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSessionInfo, type AgentSettings } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { ThreadService } from '../src/background/threads'
import { ThreadCheckpoints, type CheckpointLinks } from '../src/background/threadCheckpoints'

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim()

/** One Ramu host: its own profile, clone of the shared remote, agents and checkpoint service. */
interface Host {
  name: string
  ws: Workspace
  sessions: Map<string, AgentSessionInfo>
  prompts: Map<string, string>
  stopped: string[]
  continued: { taskId: string; host: string; hostId: string; continuedAs: string }[]
  checkpoints: ThreadCheckpoints
  online: boolean
  projectId: string
}

let root: string
let bare: string
let laptop: Host
let server: Host

async function host(name: string, peers: () => Host[]): Promise<Host> {
  const db = openDb(':memory:')
  const ws = new Workspace(db, join(root, `${name}-worktrees`))
  mkdirSync(join(root, name))
  const clone = join(root, name, 'api')
  run(root, 'clone', '-q', bare, clone)
  const { project } = await ws.addProjectFromFolder(clone)
  const sessions = new Map<string, AgentSessionInfo>()
  const prompts = new Map<string, string>()
  const stopped: string[] = []
  const continued: Host['continued'] = []
  let started = 0
  const agents = {
    all: () => [...sessions.values()],
    stop: (id: string) => {
      stopped.push(id)
      sessions.set(id, { ...sessions.get(id)!, state: 'stopped' })
    },
    continuationPrompt: (id: string) => `Conversation of ${id}: add dueDate to the API`,
    recordContinued: (taskId: string, event: { hostId: string; host: string; taskId: string }) =>
      continued.push({ taskId, host: event.host, hostId: event.hostId, continuedAs: event.taskId }),
  } as unknown as AgentService
  const invoke = async (method: string, args: unknown[]) => {
    if (method === 'tasks.create') return ws.createTask(args[0] as Parameters<Workspace['createTask']>[0])
    if (method === 'tasks.setup') return ws.setupTask(args[0] as string)
    if (method === 'tasks.rename') return ws.renameTask(args[0] as string, args[1] as string)
    if (method === 'settings.app.get') return { defaultAutoFallback: true, defaultAccess: 'auto' }
    if (method === 'settings.models.get')
      return { sets: [{ id: 's', steps: [{ id: 'b', provider: 'codex', model: 'gpt-5.5' }] }], defaultSetId: 's' }
    if (method === 'agent.start') {
      const [taskId, prompt, settings] = args as [string, string, AgentSettings]
      const info = {
        id: `${name}-${++started}`,
        taskId,
        state: 'running',
        parentId: null,
        settings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
      } as unknown as AgentSessionInfo
      sessions.set(info.id, info)
      prompts.set(info.id, prompt)
      return info
    }
    throw new Error(`Unexpected ${method}`)
  }
  const threads = new ThreadService(db, ws, agents, invoke, () => {})
  const self: Host = {
    name,
    ws,
    sessions,
    prompts,
    stopped,
    continued,
    online: true,
    projectId: project.id,
    checkpoints: undefined as unknown as ThreadCheckpoints,
  }
  // Each host tells the others over its host link; a host whose lid is closed neither sends nor answers.
  const links: CheckpointLinks = {
    list: () =>
      peers()
        .filter((peer) => peer !== self)
        .map((peer) => ({ id: peer.name, name: peer.name, address: '', deviceId: name, expiresAt: null, addedAt: 0 })),
    invoke: async (id, method, args) => {
      const peer = peers().find((entry) => entry.name === id)!
      if (!self.online || !peer.online) throw new Error('offline')
      if (method !== 'hostThreads.checkpoint') throw new Error(`Unexpected ${method}`)
      return await peer.checkpoints.receive({ id: name }, args[0])
    },
  }
  self.checkpoints = new ThreadCheckpoints(
    db,
    ws,
    agents,
    threads,
    links,
    { hostId: `${name}-id`, name: () => name },
    () => {},
  )
  return self
}

/** A thread on a host, in its own worktree, with a running agent. */
async function thread(on: Host) {
  const task = await on.ws.createTask({ projectId: on.projectId, title: 'Add dueDate', mode: 'worktree' })
  await on.ws.setupTask(task.id)
  const session = { id: `${on.name}-thread`, taskId: task.id, state: 'running', parentId: null } as AgentSessionInfo
  on.sessions.set(session.id, session)
  return { taskId: task.id, session, cwd: on.ws.listBindings(task.id)[0]!.cwd }
}

/** A turn's state changes as the agent service reports them, waiting for the checkpoint each one sets off. */
const turn = async (on: Host, session: AgentSessionInfo, state: AgentSessionInfo['state']) => {
  on.sessions.set(session.id, { ...on.sessions.get(session.id)!, state })
  await on.checkpoints.observe(on.sessions.get(session.id)!, state)
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'ramu-checkpoints-'))
  bare = join(root, 'remote.git')
  run(root, 'init', '-q', '--bare', '-b', 'main', bare)
  const seed = join(root, 'seed')
  run(root, 'clone', '-q', bare, seed)
  writeFileSync(join(seed, 'schema.ts'), 'export const fields = []\n')
  run(seed, 'add', '.')
  run(seed, 'commit', '-q', '-m', 'init')
  run(seed, 'push', '-q', 'origin', 'main')
  const hosts: Host[] = []
  laptop = await host('laptop', () => hosts)
  server = await host('server', () => hosts)
  hosts.push(laptop, server)
})

describe('continuing a thread from its checkpoint on another host', () => {
  it('continues on the server from the last checkpoint when the laptop closes mid-run, and the laptop stands down', async () => {
    const { taskId, session, cwd } = await thread(laptop)
    const ref = `refs/ramu/${taskId}`

    // A turn that commits one change and leaves another uncommitted, with a new file.
    await turn(laptop, session, 'running')
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['dueDate']\n")
    run(cwd, 'commit', '-q', '-am', 'Add dueDate')
    writeFileSync(join(cwd, 'migration.ts'), 'export const up = 1\n')
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['dueDate', 'eta']\n")
    await turn(laptop, session, 'idle')

    // The checkpoint is a private ref, not a branch: nothing runs CI on it or offers a pull request.
    const pushed = run(root, 'ls-remote', bare)
    expect(pushed).toContain(ref)
    expect(run(root, 'ls-remote', '--heads', bare).split('\n')).toHaveLength(1)
    // The laptop's own staging area is untouched by the checkpoint.
    expect(run(cwd, 'diff', '--cached', '--name-only')).toBe('')
    expect(server.checkpoints.list()).toEqual([
      expect.objectContaining({ taskId, hostId: 'laptop-id', hostName: 'laptop', projectName: 'api', running: false }),
    ])

    // The next turn starts, edits, and the lid closes before it ends.
    await turn(laptop, session, 'running')
    expect(server.checkpoints.list()[0]!.running).toBe(true)
    writeFileSync(join(cwd, 'lost.ts'), 'export const lost = true\n')
    laptop.online = false

    const started = await server.checkpoints.continueHere(taskId)
    const [binding] = server.ws.listBindings(started.taskId)
    // The server's worktree is the checkpoint: the commit, and the uncommitted changes still uncommitted.
    expect(run(binding!.cwd, 'log', '-1', '--format=%s')).toBe('Add dueDate')
    expect(readFileSync(join(binding!.cwd, 'schema.ts'), 'utf8')).toContain("'eta'")
    expect(readFileSync(join(binding!.cwd, 'migration.ts'), 'utf8')).toContain('up = 1')
    expect(run(binding!.cwd, 'status', '--porcelain')).toContain('schema.ts')
    expect(existsSync(join(binding!.cwd, 'lost.ts'))).toBe(false)
    // Its brief carries the conversation and says what was lost.
    const brief = [...server.prompts.values()][0]!
    expect(brief).toContain('add dueDate to the API')
    expect(brief).toContain('continues here from laptop, which is offline')
    expect(brief).toMatch(/lost/)
    expect(server.checkpoints.list()[0]!.continuedAs).toBe(started.taskId)
    // Asking again returns the same thread rather than a second one.
    expect((await server.checkpoints.continueHere(taskId)).taskId).toBe(started.taskId)
    const claimed = run(root, 'ls-remote', bare, ref)

    // The laptop wakes mid-turn: its thread stops before it pushes again and links to the server's thread.
    laptop.online = true
    await laptop.checkpoints.tick()
    expect(laptop.stopped).toEqual([session.id])
    expect(laptop.continued).toEqual([{ taskId, host: 'server', hostId: 'server-id', continuedAs: started.taskId }])
    await turn(laptop, laptop.sessions.get(session.id)!, 'idle')
    expect(await laptop.checkpoints.checkpoint(taskId)).toBe('moved')
    expect(run(root, 'ls-remote', bare, ref)).toBe(claimed)
  })

  it('stands down at its next checkpoint when it never noticed the move while running', async () => {
    const { taskId, session, cwd } = await thread(laptop)
    await turn(laptop, session, 'running')
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['dueDate']\n")
    await turn(laptop, session, 'idle')
    // The next turn had started before the lid closed, so nothing checks the ref until that turn ends.
    await turn(laptop, session, 'running')
    laptop.online = false
    await server.checkpoints.continueHere(taskId)
    const claimed = run(root, 'ls-remote', bare, `refs/ramu/${taskId}`)
    laptop.online = true
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['late']\n")
    await turn(laptop, session, 'needs-input')
    expect(run(root, 'ls-remote', bare, `refs/ramu/${taskId}`)).toBe(claimed)
    expect(laptop.continued.map((entry) => entry.host)).toEqual(['server'])
  })

  it('pushes nothing for a turn that changed no files', async () => {
    const { taskId, session } = await thread(laptop)
    await turn(laptop, session, 'running')
    await turn(laptop, session, 'idle')
    expect(run(root, 'ls-remote', bare)).not.toContain(taskId)
    expect(server.checkpoints.list()).toEqual([])
  })

  it('keeps pushing its own ref after losing track of it, since no other host claimed it', async () => {
    const { taskId, session, cwd } = await thread(laptop)
    await turn(laptop, session, 'running')
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['dueDate']\n")
    await turn(laptop, session, 'idle')
    const first = run(root, 'ls-remote', bare, `refs/ramu/${taskId}`)
    laptop.ws.setAppState(`thread-checkpoint:${taskId}`, null)
    await turn(laptop, session, 'running')
    writeFileSync(join(cwd, 'schema.ts'), "export const fields = ['eta']\n")
    await turn(laptop, session, 'idle')
    expect(run(root, 'ls-remote', bare, `refs/ramu/${taskId}`)).not.toBe(first)
    expect(laptop.continued).toEqual([])
    expect(laptop.stopped).toEqual([])
  })
})
