import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type AgentSessionInfo } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
import { markReadOnly } from '../src/agent/readOnlyThreads'
import { openDb, type Db } from '../src/db'
import { MemoryService, registerMemoryTools } from '../src/memory/memory'
import { repositoryReach } from '../src/workspace/agentRepositories'
import { channelThreadKey, conversationThreadKey } from '../src/workspace/channelThreads'
import { ChatContextService } from '../src/workspace/chatContext'
import { Workspace } from '../src/workspace/workspace'

let db: Db, dir: string, ws: Workspace, memory: MemoryService
let api: string, web: string, client: string
/** Which identity each repository acts as; empty while there is only one. */
let owners: Record<string, string>
/** The identities the session's login may work for. */
let login: string[]
const person = { actor: 'user' as const }

const repository = (name: string) => ws.createProject(name, join(dir, name)).id
const thread = (id: string, projectId: string) =>
  db
    .prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, ?, ?, 'current', 'idle', 0)",
    )
    .run(id, projectId, id)
const state = (key: string, value: unknown) =>
  db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)').run(key, JSON.stringify(value))
const context = (...ids: string[]) =>
  new ChatContextService(db).set(
    'project',
    ids.map((id) => ({ kind: 'repository', id })),
    async (path) => path,
  )
const note = (projectId: string | null, title: string, content = `${title} in full`) =>
  memory.save({ projectId, kind: 'project', title, content }, person).memory

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-project-memory-'))
  db = openDb(':memory:')
  ws = new Workspace(db, join(dir, 'worktrees'))
  memory = new MemoryService(db, ws, { list: () => [] } as unknown as AgentService, () => {})
  api = repository('api')
  web = repository('web')
  client = repository('client-site')
  owners = {}
  login = ['work', 'client']
  memory.identityOf = (id) => (Object.keys(owners).length ? (owners[id ?? ''] ?? 'work') : null)
  thread('project', NO_PROJECT)
  thread('api-thread', api)
  state(conversationThreadKey('project'), { channelId: IN_APP_CHAT_ID, conversationId: 'c' })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const session = (taskId: string) =>
  ({ id: `s-${taskId}`, taskId, provider: 'codex', parentId: null, settings: {} }) as unknown as AgentSessionInfo
const reach = (taskId: string) =>
  repositoryReach(
    db,
    ws,
    {
      identityOf: (id) => {
        const identity = memory.identityOf(id)
        return identity ? { id: identity, name: identity } : null
      },
      loginAllowed: (id) => login.includes(owners[id] ?? 'work'),
    },
    session(taskId),
  )
function tools(taskId = 'project') {
  const handlers = new Map<string, (input: any) => any>()
  const server = { registerTool: (name: string, _: unknown, run: (input: any) => any) => handlers.set(name, run) }
  registerMemoryTools(server as never, memory, session(taskId), () => reach(taskId))
  return async (name: string, input: Record<string, unknown>) => {
    const out = await handlers.get(name)!({ limit: 8, format: 'full', tags: [], importance: 3, ...input })
    const text = out.content[0].text as string
    return out.isError ? { error: text } : JSON.parse(text)
  }
}
const titles = (found: { title: string }[]) => found.map(({ title }) => title).sort()

it('finds the notes of the repositories in a project’s Context, each with its repository, and of one it names', async () => {
  note(api, 'Deploy the api with make')
  note(web, 'Deploy the site by hand')
  note(null, 'Deploy only when asked')
  const call = tools()
  expect(titles(await call('memory_search', { query: 'deploy', tags: undefined }))).toEqual(['Deploy only when asked'])
  await context(api)
  const found = await call('memory_search', { query: 'deploy', tags: undefined })
  expect(titles(found)).toEqual(['Deploy only when asked', 'Deploy the api with make'])
  expect(found.find((hit: { scope: string }) => hit.scope === 'repository').repository).toBe('api')
  expect(titles(await call('memory_search', { query: 'deploy', tags: undefined, repositories: ['Web'] }))).toEqual([
    'Deploy only when asked',
    'Deploy the site by hand',
  ])
  expect((await call('memory_search', { query: 'x', repositories: ['nowhere'] })).error).toMatch(/named "nowhere".*api/)
})

it('saves to the one repository in Context, asks which among several, and takes a name or an alias', async () => {
  const call = tools()
  const fact = { kind: 'project', title: 'Tests need the database', content: 'Start it first' }
  expect((await call('memory_save', { ...fact, scope: 'repository' })).error).toMatch(/no repository of its own/)
  await context(api)
  const saved = await call('memory_save', { ...fact, scope: 'repository' })
  expect(saved.memory).toMatchObject({ scope: 'repository', repository: 'api' })
  await context(api, web)
  expect((await call('memory_save', { ...fact, title: 'Another fact', content: 'Else' })).error).toMatch(/api, web/)
  ws.setProjectRouting(web, ['shop'], '')
  const named = await call('memory_save', {
    ...fact,
    title: 'Colours are tokens',
    content: 'Never hex',
    repository: 'Shop',
  })
  expect(memory.get(named.memory.id).projectId).toBe(web)
})

it('reads, changes and retires a note outside its Context only when the repository is named, and protected ones never', async () => {
  const call = tools()
  await context(api)
  const kept = note(web, 'Written by the person')
  const own = memory.save(
    { projectId: web, kind: 'project', title: 'Agent note', content: 'Old' },
    { actor: 'agent', provider: 'codex', sessionId: 's' },
  ).memory
  expect((await call('memory_read', { id: own.id })).error).toMatch(/another repository/)
  expect(await call('memory_read', { id: own.id, repository: 'web' })).toMatchObject({ repository: 'web' })
  const change = { id: own.id, content: 'New', reason: 'r', tags: undefined, importance: undefined }
  expect((await call('memory_update', change)).error).toMatch(/another repository/)
  expect((await call('memory_update', { ...change, repository: web })).content).toBe('New')
  expect((await call('memory_forget', { id: kept.id, repository: 'web', reason: 'r' })).error).toMatch(/protected/)
  expect(await call('memory_forget', { id: own.id, repository: 'web', reason: 'r' })).toEqual({ archived: own.id })
})

it('starts with a short index of its Context’s notes by name, and hints at one that fits the message', async () => {
  const text = 'Run make deploy from the release folder on Fridays'
  const pinned = memory.save({ projectId: api, kind: 'feedback', title: 'Deploying: use make', content: text }, person)
  const at = (taskId: string) => {
    const { own, usual } = reach(taskId)
    return memory.instructions(session(taskId), null, own ? [] : usual).index
  }
  expect(at('project')).not.toContain('Deploying')
  await context(api)
  expect(at('project')).toContain(`[${pinned.memory.id}] feedback, api: Deploying: use make`)
  expect(at('project')).not.toContain(text)
  // Past what the index holds, the message itself brings up the notes that fit it.
  for (let index = 0; index < 400; index++) note(api, `Fact ${index} about something long enough to fill the index`)
  db.prepare('UPDATE memories SET importance = 1, updated_at = 0 WHERE id = ?').run(pinned.memory.id)
  expect(at('project').length).toBeLessThan(9000)
  expect(memory.relevant(NO_PROJECT, 'Deploying with make now', reach('project').usual)).toContain('api: Deploying')
  expect(memory.relevant(NO_PROJECT, 'Deploying with make now')).not.toContain('Deploying')
})

it('keeps another identity’s notes out unless the person put its repository in Context, with a login of its own', async () => {
  owners = { [client]: 'client' }
  const secret = note(client, 'Client billing rules')
  memory.save({ projectId: 'identity:client', kind: 'reference', title: 'Client tickets', content: 'Board' }, person)
  await context(api)
  const call = tools()
  expect((await call('memory_search', { query: 'client', repositories: ['client-site'] })).error).toMatch(
    /another identity/,
  )
  expect((await call('memory_read', { id: secret.id, repository: 'client-site' })).error).toMatch(/another identity/)
  expect(await call('memory_search', { query: 'client', tags: undefined })).toEqual([])
  await context(api, client)
  expect(titles(await call('memory_search', { query: 'client', tags: undefined }))).toEqual([
    'Client billing rules',
    'Client tickets',
  ])
  // A note for a whole identity needs to know which of the two it is for.
  const fact = { kind: 'reference', scope: 'identity', title: 'Invoices', content: 'Where they are' }
  expect((await call('memory_save', fact)).error).toMatch(/api, client-site/)
  const saved = await call('memory_save', { ...fact, repository: 'client-site' })
  expect(memory.get(saved.memory.id).projectId).toBe('identity:client')
  login = ['work']
  expect(await call('memory_search', { query: 'client', tags: undefined })).toEqual([])
  expect((await call('memory_search', { query: 'client', repositories: ['client-site'] })).error).toMatch(/login/)
})

it('leaves a repository’s own thread as it was, and lets it name another of the same identity', async () => {
  owners = { [client]: 'client' }
  note(api, 'Api rule')
  note(web, 'Web rule')
  const call = tools('api-thread')
  expect(titles(await call('memory_search', { query: 'rule', tags: undefined }))).toEqual(['Api rule'])
  const saved = await call('memory_save', { kind: 'project', title: 'Ports', content: '4000' })
  expect(memory.get(saved.memory.id).projectId).toBe(api)
  expect(titles(await call('memory_search', { query: 'rule', tags: undefined, repositories: ['web'] }))).toEqual([
    'Web rule',
  ])
  expect((await call('memory_search', { query: 'rule', repositories: ['client-site'] })).error).toMatch(
    /another identity/,
  )
})

it('opens no repository to someone else’s request in a chat app', async () => {
  state(channelThreadKey('project'), { id: 'whatsapp' })
  expect(reach('project').named('api').id).toBe(api)
  markReadOnly(db, 'project')
  expect(() => reach('project').named('api')).toThrow(/someone else/)
})
