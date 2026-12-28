import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type AgentEvent, type AgentSessionInfo } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
import { registerBackgroundTerminalTools } from '../src/agent/backgroundTerminalTools'
import { Delegation } from '../src/background/delegation'
import { ThreadService } from '../src/background/threads'
import { openDb, type Db } from '../src/db'
import { ExternalSkills } from '../src/memory/externalSkills'
import { LearningService } from '../src/memory/learning'
import type { MemoryService } from '../src/memory/memory'
import { SessionSearch } from '../src/memory/sessionSearch'
import { repositoryReach } from '../src/workspace/agentRepositories'
import { conversationThreadKey } from '../src/workspace/channelThreads'
import { ChatContextService } from '../src/workspace/chatContext'
import type { TerminalService } from '../src/workspace/pty'
import { ProjectWork } from '../src/workspace/projectWork'
import { Workspace } from '../src/workspace/workspace'

let db: Db, dir: string, ws: Workspace
let api: string, web: string, client: string
/** Repositories that belong to another client; the session's login is the person's own. */
let clients: string[]
let sessions: Map<string, AgentSessionInfo>

const addThread = (id: string, projectId: string, state = 'idle', access: 'full' | 'auto' | 'edits' = 'full') => {
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, ?, ?, 'current', 'idle', 0)",
  ).run(id, projectId, `The ${id} thread`)
  const info = {
    id: `s-${id}`,
    taskId: id,
    provider: 'claude-code',
    cwd: join(dir, id),
    state,
    parentId: null,
    providerSessionId: null,
    covers: [],
    settings: { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'sonnet', access },
  } as unknown as AgentSessionInfo
  db.prepare(
    'INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, ?, ?, ?, 1)',
  ).run(info.id, id, info.provider, info.cwd, state)
  sessions.set(info.id, info)
  return info
}
const context = (...ids: string[]) =>
  new ChatContextService(db).set(
    'project',
    ids.map((id) => ({ kind: 'repository', id })),
    async (path) => path,
  )
const reach = (sessionId: string) =>
  repositoryReach(
    db,
    ws,
    {
      identityOf: (id) => {
        if (!clients.length) return null
        return id && clients.includes(id) ? { id: 'client', name: 'Client' } : { id: 'own', name: 'Personal' }
      },
      loginAllowed: (id) => !clients.includes(id),
    },
    sessions.get(sessionId)!,
  )

type Handler = (input: any, extra: { signal: AbortSignal }) => Promise<any>
/** Registers tools as an agent's connection does and calls them by name; a refusal comes back as `error`. */
const calls = (register: (server: never) => void) => {
  const handlers = new Map<string, Handler>()
  register({ registerTool: (name: string, _: unknown, run: Handler) => handlers.set(name, run) } as never)
  return async (name: string, input: Record<string, unknown>) => {
    try {
      const out = await handlers.get(name)!(input, { signal: new AbortController().signal })
      const text = out.content[0].text as string
      return out.isError ? { error: text } : JSON.parse(text)
    } catch (error) {
      return { error: (error as Error).message }
    }
  }
}

beforeEach(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-project-tools-')))
  db = openDb(':memory:')
  ws = new Workspace(db, join(dir, 'worktrees'))
  sessions = new Map()
  clients = []
  const repository = async (name: string) => {
    const cwd = join(dir, 'code', name)
    mkdirSync(cwd, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd })
    writeFileSync(join(cwd, 'a.txt'), 'a')
    execFileSync('git', ['add', '.'], { cwd })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], { cwd })
    return (await ws.addProjectFromFolder(cwd)).project.id
  }
  api = await repository('api')
  web = await repository('web')
  client = await repository('client-site')
  addThread('project', NO_PROJECT, 'running')
  addThread('api-thread', api)
  addThread('web-thread', web)
  addThread('client-thread', client)
  db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(
    conversationThreadKey('project'),
    JSON.stringify({ channelId: IN_APP_CHAT_ID, conversationId: 'c' }),
  )
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

it('searches the threads of the repositories in Context, or of one it names, and recalls only those', async () => {
  const event = (session: string, text: string) =>
    db
      .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)')
      .run(session, JSON.stringify({ kind: 'text', text } satisfies AgentEvent))
  event('s-api-thread', 'The login uses tokens')
  event('s-web-thread', 'The login page has a form')
  event('s-client-thread', 'The login of the client')
  const search = new SessionSearch(db)
  search.reach = reach
  const found = (input: { scope?: 'repository' | 'all'; repository?: string } = {}) =>
    search
      .search('s-project', 'login', input.scope ?? 'repository', 10, 0, input.repository)
      .matches.map(({ taskId }) => taskId)
      .sort()
  expect(found()).toEqual([])
  await context(api)
  expect(found()).toEqual(['api-thread'])
  expect(search.recall('s-project', 's-api-thread', 'repository', 1, 5).events).toHaveLength(1)
  expect(() => search.recall('s-project', 's-web-thread', 'repository', 1, 5)).toThrow('scope')
  expect(found({ repository: 'web' })).toEqual(['web-thread'])
  // Found by naming its repository, so its link can be read without naming it again.
  expect(search.recall('s-project', 's-web-thread', 'repository', 1, 5).events).toHaveLength(1)
  clients = [client]
  expect(() => found({ repository: 'client-site' })).toThrow('another identity')
  expect(() => search.recall('s-project', 's-client-thread', 'repository', 1, 5)).toThrow('scope')
  // A thread of one repository still reads only its own.
  expect(search.search('s-api-thread', 'login', 'repository', 10, 0).matches).toEqual([])
})

it('finds and writes the skills of the repositories in Context, or of one it names', async () => {
  const learning = new LearningService(db, ws, {} as AgentService, {} as MemoryService, join(dir, 'managed'), () => {})
  const skills = new ExternalSkills(learning, ws)
  skills.reach = reach
  const asked: string[][] = []
  let answers: string[] = []
  const agents = {
    get: (id: string) => sessions.get(id),
    askQuestion: async (_: string, input: { questions: { options: { label: string }[] }[] }) => {
      asked.push(input.questions[0]!.options.map(({ label }) => label))
      return { answers: { choice: answers.shift() } }
    },
  } as unknown as AgentService
  const write = (name: string, projectId: string | null) =>
    skills.create({ name, description: 'Use when releasing', content: 'Steps', projectId })
  write('everywhere', null)
  write('api-release', api)
  const shop = write('web-release', web)
  const call = calls((server) => skills.register(server, agents, 's-project'))
  const names = async (input = {}) => (await call('skill_find', input)).skills.map((s: { name: string }) => s.name)
  expect(await names()).toEqual(['everywhere'])
  await context(api)
  expect((await names()).sort()).toEqual(['api-release', 'everywhere'])
  expect((await names({ repository: 'web' })).sort()).toEqual(['everywhere', 'web-release'])
  expect((await call('skill_find', { id: shop.id })).error).toMatch(/Name that repository/)
  expect(await call('skill_find', { id: shop.id, repository: 'web' })).toMatchObject({ repository: 'web' })

  const text = { description: 'Use when checking a release', content: 'Look.' }
  answers = ['Only api', 'Add']
  expect(await call('skill_create', { name: 'check-api', ...text })).toMatchObject({ repositoryId: api })
  expect(asked[0]).toEqual(['Only api', 'All repositories', 'Cancel'])
  answers = ['Add']
  expect(await call('skill_create', { name: 'check-web', ...text, repository: 'web' })).toMatchObject({
    repositoryId: web,
  })
  await context(api, web)
  expect((await call('skill_create', { name: 'check', ...text, scope: 'repository' })).error).toMatch(/api, web/)
})

it('runs a background command in the repository it names, asking with its name and folder', async () => {
  const launched: [string, string][] = []
  const terminals = {
    launchBackground: (_task: string, _repo: null, cwd: string, command: string) => {
      launched.push([cwd, command])
      return { id: 'x', cwd }
    },
  } as unknown as TerminalService
  const folder = join(dir, 'code', 'web')
  const folderOf = (name: string) => ({ name: reach('s-project').named(name).name, cwd: folder })
  const start = (access: 'full' | 'auto', approve = async (_detail: string) => true) => {
    const source = { ...sessions.get('s-project')!, settings: { ...sessions.get('s-project')!.settings, access } }
    return calls((server) =>
      registerBackgroundTerminalTools(
        server,
        terminals,
        source,
        () => source,
        approve,
        undefined,
        (cwd) => (cwd === folder ? ['pnpm dev'] : []),
        undefined,
        folderOf,
      ),
    )
  }
  await start('full')('background_terminal_launch', { command: 'pnpm dev' })
  await start('full')('background_terminal_launch', { command: 'pnpm dev', repository: 'web' })
  expect(launched).toEqual([
    [join(dir, 'project'), 'pnpm dev'],
    [folder, 'pnpm dev'],
  ])
  const approve = vi.fn(async (_detail: string) => false)
  const call = start('auto', approve)
  // The repository's own command runs in Auto there, as in a thread of it; anything else asks, and says where.
  await call('background_terminal_launch', { command: 'pnpm dev', repository: 'web' })
  expect(approve).not.toHaveBeenCalled()
  expect((await call('background_terminal_launch', { command: 'pnpm dev' })).error).toMatch(/declined/)
  await call('background_terminal_launch', { command: 'make', repository: 'web' })
  expect(approve.mock.calls[1]![0]).toContain(`in web (${folder})`)
  expect((await call('background_terminal_launch', { command: 'make', repository: 'nowhere' })).error).toMatch(/named/)
})

it('sends a helper to the repository it names, and keeps two writers out of one checkout', async () => {
  const agents = {
    get: (id: string) => sessions.get(id),
    list: (taskId: string) => [...sessions.values()].filter((session) => session.taskId === taskId),
    waitingSettings: () => null,
    context: () => null,
    eventsOfKinds: () => [],
  } as unknown as AgentService
  const threads = new ThreadService(
    db,
    ws,
    agents,
    async () => ({ defaultCheckoutMode: 'current', worktreeUnavailable: null }),
    () => {},
  )
  const start = vi.spyOn(threads, 'start').mockRejectedValue(new Error('started'))
  vi.spyOn(threads, 'localModel').mockResolvedValue({ ...DEFAULT_AGENT_SETTINGS, provider: 'codex', model: 'gpt-5.5' })
  vi.spyOn(threads, 'checkAllowed').mockReturnValue(undefined as never)
  const delegation = new Delegation({ db, agents, workspace: ws, threads, reach: (session) => reach(session.id) })
  const own = await delegation.delegate('s-project', { task: 'Look at the form', repository: 'web' })
  expect((own.subagent as { prompt: string }).prompt).toContain(join('code', 'web'))
  expect((own.subagent as { prompt: string }).prompt).toContain('AGENTS.md or CLAUDE.md first')

  const helper = async (input: object) => {
    await delegation
      .delegate('s-project', { task: 'Change the form', model: 'gpt-5.5', repository: 'web', ...input })
      .catch((error: Error) => expect(error.message).toBe('started'))
    return start.mock.lastCall![0][0]!
  }
  expect(await helper({ writes: true })).toMatchObject({ projectId: web, mode: 'current' })
  sessions.get('s-web-thread')!.state = 'running'
  expect(await helper({ writes: true })).toMatchObject({ projectId: web, mode: 'worktree' })
  expect(await helper({})).toMatchObject({ projectId: web, mode: 'current', readOnly: true })
  await expect(
    delegation.delegate('s-project', { task: 'Change the form', repository: 'web', writes: true }),
  ).rejects.toThrow(/The web-thread thread.*worktree true/)
})

const projectWork = (answer = true) => {
  const lines: Extract<AgentEvent, { kind: 'project-context' }>[] = []
  const widened: string[] = []
  const asked: string[] = []
  const service = new ChatContextService(db)
  const work = new ProjectWork({
    db,
    workspace: ws,
    session: (id) => {
      const found = sessions.get(id)
      if (!found) throw new Error(`Unknown session ${id}`)
      return found
    },
    context: service,
    reach: (session) => reach(session.id),
    record: (_, event) => lines.push(event),
    alsoWrites: (_, root) => widened.push(root),
    ask: async (_, question) => {
      asked.push(question)
      return answer
    },
  })
  return { work, lines, widened, asked, service }
}
const use = (name: string, input: object): AgentEvent => ({
  kind: 'tool-use',
  toolUseId: `${name}-${JSON.stringify(input)}`,
  name,
  summary: '',
  input: JSON.stringify(input),
})
const inContext = (service: ChatContextService) => service.view('project').map(({ name }) => name)

it('adds a repository it changes to Context once, never one it only reads or the person took out', async () => {
  const { work, lines, widened, service } = projectWork()
  const file = (name: string) => join(dir, 'code', name, 'a.txt')
  work.observe('s-project', use('Read', { file_path: file('api') }))
  work.observe('s-project', use('Bash', { command: `cat ${file('api')}` }))
  expect(inContext(service)).toEqual([])
  work.observe('s-project', use('Edit', { file_path: file('api') }))
  work.observe('s-project', use('Edit', { file_path: file('api') }))
  expect(inContext(service)).toEqual(['api'])
  expect(lines).toEqual([{ kind: 'project-context', repositories: [{ id: api, name: 'api' }] }])
  expect(widened).toEqual([join(dir, 'code', 'api')])
  // Undo is the person taking it out: the next change there leaves it out.
  await service.set('project', [], async (path) => path)
  work.observe('s-project', { kind: 'state', state: 'idle' } as AgentEvent)
  work.observe('s-project', use('Bash', { command: `cd ${join(dir, 'code', 'api')} && make build` }))
  expect(widened).toHaveLength(2)
  expect(inContext(service)).toEqual([])
  // Until the person puts it back.
  await context(api)
  await service.set('project', [], async (path) => path)
  await context(api)
  expect(inContext(service)).toEqual(['api'])
  // A thread of a repository is no project, and a repository of another client waits for the person.
  work.observe('s-api-thread', use('Edit', { file_path: file('web') }))
  clients = [client]
  work.observe('s-project', use('Edit', { file_path: file('client-site') }))
  expect(inContext(service)).toEqual(['api'])
  expect(lines).toHaveLength(1)
})

it('counts a project writing in a repository as at work there, for threads and for other projects', async () => {
  const { work } = projectWork()
  addThread('second', NO_PROJECT, 'running')
  const threads = new ThreadService(
    db,
    ws,
    { list: () => [], eventsOfKinds: () => [] } as unknown as AgentService,
    async () => ({ defaultCheckoutMode: 'current', worktreeUnavailable: null }),
    () => {},
  )
  threads.projectWork = work
  const plan = () =>
    threads.plan([{ prompt: 'Change it', project: 'web' }], { projectId: NO_PROJECT }, DEFAULT_AGENT_SETTINGS)
  expect((await plan())[0]).toMatchObject({ mode: 'current' })
  work.observe('s-project', use('Write', { file_path: join(dir, 'code', 'web', 'new.txt') }))
  const [planned] = await plan()
  expect(planned).toMatchObject({ mode: 'worktree' })
  expect(planned!.checkoutNote).toContain('The project thread')
  expect(threads.workingInCheckout(web, 'project')).toBeNull()
  expect(threads.workingInCheckout(web, 'second')).toBe('The project thread')
  expect(work.writesAt('s-second', join(dir, 'code', 'web'))).toBe(true)
  work.observe('s-project', { kind: 'state', state: 'idle' } as AgentEvent)
  expect((await plan())[0]).toMatchObject({ mode: 'current' })
})

it('takes a name that fits several repositories as the one in Context', async () => {
  const twin = join(dir, 'other', 'api')
  mkdirSync(twin, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: twin })
  const second = (await ws.addProjectFromFolder(twin)).project.id
  await context(second)
  const threads = new ThreadService(
    db,
    ws,
    { list: () => [], eventsOfKinds: () => [] } as unknown as AgentService,
    async () => ({ defaultCheckoutMode: 'current', worktreeUnavailable: null }),
    () => {},
  )
  const from = { id: 'project', projectId: NO_PROJECT }
  const [planned] = await threads.plan([{ prompt: 'Fix', project: 'api' }], from, DEFAULT_AGENT_SETTINGS)
  expect(planned!.projectId).toBe(second)
})

it('asks before a project starts work for another client, and not without Context', async () => {
  clients = [client]
  const site = [{ id: client, name: 'client-site' }]
  const yes = projectWork(true)
  await yes.work.cross('s-project', site)
  expect(yes.asked).toEqual([])
  await context(api)
  await yes.work.cross('s-project', [...site, { id: web, name: 'web' }])
  expect(yes.asked).toEqual([expect.stringContaining('client-site belongs to Client')])
  yes.work.started('s-project', site)
  expect(inContext(yes.service)).toEqual(['api', 'client-site'])
  // In Context now, so it is not asked again.
  await yes.work.cross('s-project', site)
  expect(yes.asked).toHaveLength(1)
  await context(api)
  await expect(projectWork(false).work.cross('s-project', site)).rejects.toThrow(/Do not retry/)
})

it('offers an earlier project the repositories its threads used, once, and adds nothing by itself', () => {
  const { work, lines, service } = projectWork()
  const link = db.prepare(
    'INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, 1, 1)',
  )
  link.run('1', 'g', 'project', 'api-thread')
  link.run('2', 'g', 'project', 'web-thread')
  const idle = { kind: 'state', state: 'idle' } as AgentEvent
  work.observe('s-project', idle)
  work.observe('s-project', idle)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ suggested: true })
  expect(lines[0]!.repositories.map(({ name }) => name).sort()).toEqual(['api', 'web'])
  expect(inContext(service)).toEqual([])
})

it('may change a repository in its Context or one the person names, and never another identity’s', async () => {
  const { work } = projectWork()
  const root = (name: string) => ({ name, root: join(dir, 'code', name) })
  expect(work.placeFor('s-project', api, false)).toBeNull()
  expect(work.placeFor('s-project', api, true)).toEqual(root('api'))
  await context(api)
  expect(work.placeFor('s-project', api, false)).toEqual(root('api'))
  expect(work.placeFor('s-project', NO_PROJECT, false)).toBeNull()
  // Naming a client's repository does not open it to a project that works for someone else.
  clients = [client]
  expect(work.placeFor('s-project', client, true)).toBeNull()
  // A thread of a repository keeps its own rule.
  expect(work.placeFor('s-api-thread', api, true)).toBeUndefined()
})
