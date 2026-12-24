import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_INTELLIGENCE_PREFERENCES,
  type AgentEvent,
  type AgentSessionInfo,
  type UsageReading,
} from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { MemoryService } from '../src/memory/memory'
import type { AgentService } from '../src/agent'
import { crossedSwitchAt, learnedScope, LearningService, procedure } from '../src/memory/learning'
import { findSecret, redactSecrets } from '@ramu/shared/secrets'
import { threadLink } from '@ramu/shared/chat/chatReferences'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ToolRegistry } from '../src/agent/toolRegistry'
import type { ReadJob } from '../src/agent/readQueries'
import { traceOf } from '../src/memory/trace'

let db: Db, root: string, workspace: Workspace, memory: MemoryService, service: LearningService
let trace: AgentEvent[], analyze: ReturnType<typeof vi.fn<AgentService['analyze']>>
const rowsOfKinds = (_id: string, kinds: readonly AgentEvent['kind'][]) =>
  trace.map((event, index) => ({ seq: index + 1, event })).filter((row) => kinds.includes(row.event.kind))
/** The thread's events as the read workers would give them. */
const reads = {
  eventCount: () => trace.length,
  readPooled: (async (job: ReadJob) => {
    if (job.kind !== 'trace') throw new Error(`No ${job.kind} read here.`)
    return traceOf(trace.slice(job.start, job.end), job.start)
  }) as AgentService['readPooled'],
}
const session = {
  id: 's',
  taskId: 't',
  parentId: null,
  state: 'idle',
  provider: 'codex',
  settings: DEFAULT_AGENT_SETTINGS,
} as AgentSessionInfo
const proposal = {
  checkpoint: 'Fixed retries; the integration suite still needs to run.',
  memories: [
    {
      kind: 'feedback',
      title: 'Retry rate-limited calls',
      content: 'Use bounded backoff for rate-limited calls; verified against a simulated 429 response.',
      tags: [],
      importance: 3,
      reason: 'Verified tool result in the source turn',
    },
  ],
  skills: [
    {
      name: 'rate-limit-retry',
      description: 'Handle rate limits with bounded retries',
      content: 'Check the reset time. Bound retries. Verify with a simulated 429.',
      reason: 'A repeatable verified workflow',
    },
  ],
  archive: [],
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-learning-'))
  db = openDb(':memory:')
  workspace = new Workspace(db, join(root, 'worktrees'))
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES ('p','Project',1); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('t','p','Task','current','idle',1); INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('s','t','codex','/tmp','idle',1), ('other','t','codex','/tmp','stopped',1)",
  )
  trace = [
    { kind: 'user', text: 'Fix retries' },
    { kind: 'tool-use', toolUseId: 'test', name: 'shell', summary: 'run retry tests' },
    { kind: 'tool-result', toolUseId: 'test', isError: false, summary: '429 simulation passed' },
    { kind: 'text', text: 'Fixed retries; integration tests remain.' },
    { kind: 'result', isError: false, text: 'done', costUsd: null },
  ]
  analyze = vi.fn<AgentService['analyze']>(async () => ({
    message: JSON.stringify(proposal),
    provider: 'codex',
    model: 'test',
  }))
  workspace.setAppState('app-preferences', {
    intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'review' },
  })
  const agents = { get: () => session, events: () => trace, rowsOfKinds, analyze, ...reads }
  memory = new MemoryService(db, workspace, { analyze, list: () => [] }, () => {})
  service = new LearningService(db, workspace, agents, memory, join(root, 'skills'), () => {})
})
afterEach(async () => {
  await service.settle()
  db.close()
  rmSync(root, { recursive: true, force: true })
})

it('reads an idle thread with nothing to learn from only once until something new happens in it', () => {
  const failed: AgentEvent[] = [...trace.slice(0, 4), { kind: 'result', isError: true, text: 'failed', costUsd: null }]
  const events = vi.fn((_id: string, kinds: readonly AgentEvent['kind'][]) =>
    failed.map((event, index) => ({ seq: index + 1, event })).filter((row) => kinds.includes(row.event.kind)),
  )
  const checking = new LearningService(
    db,
    workspace,
    { get: () => session, events: () => failed, rowsOfKinds: events, analyze, ...reads },
    memory,
    join(root, 'skills'),
    () => {},
  )
  const add = (seq: number) =>
    db
      .prepare('INSERT INTO agent_events(session_id, seq, event) VALUES (?, ?, ?)')
      .run('s', seq, JSON.stringify({ kind: 'text' }))
  add(1)
  expect(checking.enqueue('s')).toBeNull()
  expect(checking.enqueue('s')).toBeNull()
  expect(events).toHaveBeenCalledTimes(1)
  add(2)
  checking.enqueue('s')
  expect(events).toHaveBeenCalledTimes(2)
})

it('skips a connectivity test with an incidental status check without spending a review', async () => {
  trace = [
    { kind: 'user', text: 'test' },
    { kind: 'tool-use', toolUseId: 'status', name: 'shell', summary: 'git status' },
    { kind: 'tool-result', toolUseId: 'status', isError: false, summary: 'Modified files exist' },
    { kind: 'result', isError: false, text: 'Ready', costUsd: null },
  ]
  await service.tick(true)
  expect(service.jobs()).toEqual([])
  expect(analyze).not.toHaveBeenCalled()
  expect(service.checkpoint('s')).toBeNull()
})

it('does not reuse earlier tool calls to review a later acknowledgement', async () => {
  trace.push(
    { kind: 'user', text: 'Thanks' },
    { kind: 'result', isError: false, text: 'You are welcome', costUsd: null },
  )
  await service.tick(true)
  expect(service.jobs()).toEqual([])
  expect(analyze).not.toHaveBeenCalled()
})

it('allows a real testing workflow with a short request and leaves checkpoints thread-local', async () => {
  trace[0] = { kind: 'user', text: 'test' }
  trace.splice(1, 0, { kind: 'tool-use', toolUseId: 'inspect', name: 'shell', summary: 'Inspect retry implementation' })
  await service.tick(true)
  service.apply(service.jobs()[0]!.id)
  expect(service.checkpoint('s')?.summary).toContain('integration suite')
  expect(service.checkpoint('other')).toBeNull()
})

it('can save durable learning without creating a checkpoint when there is no progress to preserve', async () => {
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({ ...proposal, checkpoint: '' }),
  })
  await service.tick(true)
  expect(analyze.mock.calls[0]![0]).toContain('Return an empty checkpoint')
  service.apply(service.jobs()[0]!.id)
  expect(service.checkpoint('s')).toBeNull()
  expect(memory.active('p')).toHaveLength(1)
})

it('stages durable learning, deduplicates a completed turn across restart and applies source-linked changes', async () => {
  const job = service.enqueue('s')!
  expect(service.enqueue('s')).toBeNull()
  await service.tick(true)
  expect(service.jobs().find((entry) => entry.id === job.id)?.status).toBe('pending')
  expect(memory.active('p')).toEqual([])
  expect(service.skills()).toEqual([])
  const restarted = new LearningService(
    db,
    workspace,
    { get: () => session, events: () => trace, rowsOfKinds, analyze, ...reads },
    memory,
    join(root, 'skills'),
    () => {},
  )
  expect(restarted.enqueue('s')).toBeNull()
  restarted.apply(job.id)
  expect(memory.active('p')[0]?.source).toMatchObject({ sessionId: 's', eventSeq: trace.length })
  expect(restarted.checkpoint('s')?.summary).toContain('still needs to run')
  const skill = restarted.skills()[0]!
  expect(readFileSync(join(root, 'skills', skill.id, 'SKILL.md'), 'utf8')).toContain('bounded retries')
  expect(() => restarted.apply(job.id)).toThrow('No pending')
  restarted.control(skill.id, 'pin')
  restarted.control(skill.id, 'archive')
  restarted.revert(skill.id, 1)
  expect(restarted.skills()[0]?.status).toBe('active')
  await restarted.settle()
})

it('coalesces unstarted turns into one review containing the earlier work', async () => {
  const first = service.enqueue('s')!
  trace.push(
    { kind: 'user', text: 'Also verify integration' },
    { kind: 'tool-use', toolUseId: 'integration', name: 'shell', summary: 'run integration tests' },
    { kind: 'result', isError: false, text: 'verified', costUsd: null },
  )
  const latest = service.enqueue('s')!
  expect(service.jobs()).toMatchObject([{ id: latest.id, seq: trace.length, status: 'queued' }])
  expect(service.jobs().some((job) => job.id === first.id)).toBe(false)
  expect(service.enqueue('s')).toBeNull()
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(analyze.mock.calls[0]![0]).toContain('Fix retries')
  expect(analyze.mock.calls[0]![0]).toContain('Also verify integration')
})

it('cleans up a queued backlog after restart while preserving pending proposals', async () => {
  await service.tick(true)
  const pending = service.jobs()[0]!
  const insert = db.prepare('INSERT INTO learning_jobs VALUES (?, ?, ?, ?)')
  for (const seq of [10, 20, 30]) {
    const job = { ...pending, id: `queued-${seq}`, seq, status: 'queued', proposal: null }
    insert.run(job.id, job.sessionId, seq, JSON.stringify(job))
  }
  const restarted = new LearningService(
    db,
    workspace,
    { get: () => session, events: () => trace, rowsOfKinds, analyze, ...reads },
    memory,
    join(root, 'skills'),
    () => {},
  )
  expect(restarted.jobs().filter((job) => job.status === 'queued')).toMatchObject([{ seq: 30 }])
  expect(restarted.jobs().find((job) => job.id === pending.id)?.status).toBe('pending')
  await restarted.settle()
})

it('refuses cancelled turns and honors the daily review budget even after a proposal is dismissed', async () => {
  trace[trace.length - 1] = { kind: 'result', isError: false, text: 'cancelled', costUsd: null }
  expect(service.enqueue('s')).toBeNull()
  trace[trace.length - 1] = { kind: 'result', isError: false, text: 'done', costUsd: null }
  workspace.setAppState('app-preferences', {
    intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'review', dailyReviews: 1 },
  })
  await service.tick(true)
  const pending = service.jobs().find((job) => job.status === 'pending')!
  service.dismiss(pending.id)
  trace.push(
    { kind: 'tool-use', toolUseId: 'test2', name: 'shell', summary: 'test' },
    { kind: 'result', isError: false, text: 'done', costUsd: null },
  )
  await service.tick(true)
  // Out of reviews: the new turn waits for tomorrow's, with no model call for a checkpoint meanwhile.
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(service.jobs()[0]).toMatchObject({ seq: trace.length, status: 'queued' })
})

it('rejects stale skill revisions atomically and protects pinned procedures from generated rewrites', async () => {
  await service.tick(true)
  service.apply(service.jobs().find((job) => job.status === 'pending')!.id)
  const skill = service.skills()[0]!
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      skills: [{ ...proposal.skills[0], id: skill.id, expectedRevision: skill.revision }],
    }),
  })
  trace.push(
    { kind: 'tool-use', toolUseId: 'test2', name: 'shell', summary: 'test' },
    { kind: 'result', isError: false, text: 'done', costUsd: null },
  )
  await service.tick(true)
  const job = service.jobs().find((job) => job.status === 'pending')!
  service.control(skill.id, 'pin')
  expect(() => service.apply(job.id)).toThrow(/Skill changed|pinned/)
  expect(service.skills()[0]).toMatchObject({ content: skill.content, pinned: true })
})

it('rolls back all skill mutations if a later operation conflicts', async () => {
  await service.tick(true)
  service.apply(service.jobs()[0]!.id)
  const existing = service.skills()[0]!
  // A new skill, then a rewrite of the existing one that takes the new skill's name.
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      memories: [],
      skills: [
        { ...proposal.skills[0], name: 'retry-budget', description: 'Cap total retry time per request' },
        { ...proposal.skills[0], id: existing.id, expectedRevision: existing.revision, name: 'retry-budget' },
      ],
    }),
  })
  trace.push(
    { kind: 'tool-use', toolUseId: 'test2', name: 'shell', summary: 'test' },
    { kind: 'result', isError: false, text: 'done', costUsd: null },
  )
  await service.tick(true)
  const job = service.jobs().find((job) => job.status === 'pending')!
  expect(() => service.apply(job.id)).toThrow(/already exists/)
  expect(service.skills()).toEqual([existing])
  expect(db.prepare('SELECT COUNT(*) AS count FROM skill_revisions').get()).toEqual({ count: 1 })
})

it('keeps at most one new skill from a review, alongside updates to existing ones', async () => {
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      skills: [proposal.skills[0], { ...proposal.skills[0], name: 'second-new-skill' }],
    }),
  })
  await service.tick(true)
  service.apply(service.jobs()[0]!.id)
  expect(service.skills().map((skill) => skill.name)).toEqual(['rate-limit-retry'])
})

it('keeps the person’s preferences for every project and anything else with the project unless the review says otherwise', () => {
  expect(learnedScope({ kind: 'user' }, 'p')).toBeNull()
  expect(learnedScope({ kind: 'feedback' }, 'p')).toBe('p')
  expect(learnedScope({ kind: 'feedback', scope: 'global' }, 'p')).toBeNull()
  expect(learnedScope({ kind: 'user', scope: 'project' }, 'p')).toBe('p')
  expect(learnedScope({ kind: 'project' }, null)).toBeNull()
})

it('takes a new skill only when it reads as several steps, not a single fact', () => {
  expect(procedure('The staging host is staging.example.com')).toBe(false)
  expect(procedure('1. Build the app\n2. Upload the bundle')).toBe(true)
  expect(procedure('- Tag the commit\n- Push the tag')).toBe(true)
  expect(procedure('Build the app. Then upload the bundle.')).toBe(true)
})

it('saves stated preferences everywhere, rewrites and splits notes it was shown, and leaves yours alone', async () => {
  const bundle = memory.save(
    {
      projectId: 'p',
      kind: 'project',
      title: 'Sandbox and screenshots',
      content: `${'Tests run outside the sandbox socket. '.repeat(12)}${'Screenshots use the simulator. '.repeat(12)}`,
    },
    { actor: 'agent' },
  ).memory
  const stale = memory.save(
    { projectId: 'p', kind: 'project', title: 'Release day', content: 'Releases go out on Fridays' },
    { actor: 'agent' },
  ).memory
  const yours = memory.save(
    { projectId: 'p', kind: 'feedback', title: 'Your rule', content: 'Commit CI fixes to main' },
    { actor: 'user' },
  ).memory
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      memories: [
        {
          kind: 'user',
          title: 'Replies: keep them brief',
          content: 'The person asked for brief replies.',
          reason: 'they said so',
        },
        {
          kind: 'feedback',
          scope: 'global',
          title: 'When work is done: push and release',
          content: 'Push and release once the work is finished.',
          reason: 'the person said so',
        },
        {
          id: stale.id,
          kind: 'project',
          title: 'Release day',
          content: 'Releases go out on Thursdays',
          reason: 'moved',
        },
        { id: yours.id, kind: 'feedback', title: 'Your rule', content: 'Rewritten by a model', reason: 'x' },
      ],
      split: [
        {
          id: bundle.id,
          notes: [
            { title: 'Running tests: outside the sandbox socket', content: 'Tests run outside the sandbox socket.' },
            { title: 'Taking screenshots: use the simulator', content: 'Screenshots use the simulator.' },
          ],
          reason: 'two facts',
        },
      ],
      skills: [],
    }),
  })
  await service.tick(true)
  const job = service.jobs()[0]!
  expect(job.status).toBe('pending')
  // The review sees each note's kind and scope, and which ones are yours.
  expect(analyze.mock.calls[0]![0]).toContain(`"id":"${yours.id}","kind":"feedback","scope":"project"`)
  expect(analyze.mock.calls[0]![0]).toContain('"protected":true')
  service.apply(job.id)
  const global = memory.active(null)
  expect(global.map((m) => [m.title, m.kind]).sort()).toEqual([
    ['Replies: keep them brief', 'user'],
    ['When work is done: push and release', 'feedback'],
  ])
  expect(memory.get(stale.id).content).toBe('Releases go out on Thursdays')
  expect(memory.get(yours.id).content).toBe('Commit CI fixes to main')
  expect(memory.get(bundle.id).title).toBe('Running tests: outside the sandbox socket')
  const screenshots = memory.active('p').find((m) => m.title === 'Taking screenshots: use the simulator')
  expect(screenshots).toMatchObject({ projectId: 'p', kind: 'project' })
  // Undo puts the split note and the rewritten one back as they were.
  expect(service.undo(job.id)).toEqual({ kept: 0 })
  expect(memory.get(bundle.id).title).toBe('Sandbox and screenshots')
  expect(memory.get(screenshots!.id).status).toBe('archived')
  expect(memory.get(stale.id).content).toBe('Releases go out on Fridays')
  expect(memory.active(null)).toEqual([])
})

it('drops a new skill that is a single fact', async () => {
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      skills: [{ ...proposal.skills[0], content: 'The staging host is staging.example.com' }],
    }),
  })
  await service.tick(true)
  service.apply(service.jobs()[0]!.id)
  expect(service.skills()).toEqual([])
})

it('marks a skill Ramu learned from a thread in the catalog', async () => {
  await service.tick(true)
  service.apply(service.jobs()[0]!.id)
  expect(service.catalog('p')).toEqual([expect.objectContaining({ name: 'rate-limit-retry', learned: true })])
})

it('keeps an applied job committed if its Markdown export fails, preventing duplicate writes', async () => {
  workspace.setAppState('app-preferences', { intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'auto' } })
  writeFileSync(join(root, 'skills'), 'Not a directory')
  await service.tick(true)
  expect(memory.active('p')).toHaveLength(1)
  const job = service.jobs()[0]!
  expect(job).toMatchObject({ status: 'applied', error: expect.stringContaining('ENOTDIR') })
  expect(service.enqueue('s')).toBeNull()
  expect(() => service.apply(job.id)).toThrow('No pending')
})

it('recalls original visible evidence by sequence without transferring provider reasoning', async () => {
  trace.splice(1, 0, { kind: 'thinking', text: 'Hidden provider reasoning' })
  const handlers = new Map<string, (args: unknown) => unknown>()
  service.register(
    {
      registerTool: (name: string, _config: unknown, handler: (args: unknown) => unknown) =>
        handlers.set(name, handler),
    } as never,
    's',
  )
  const result = await handlers.get('session_recall')!({ startSeq: 1, limit: 10 })
  expect(JSON.stringify(result)).toContain('Fix retries')
  expect(JSON.stringify(result)).toContain('Provider reasoning is not included')
  expect(JSON.stringify(result)).not.toContain('Hidden provider reasoning')
})

it('recalls only the kinds asked for, the last few events, and cuts long text', async () => {
  trace.push({ kind: 'text', text: 'y'.repeat(500) })
  const handlers = new Map<string, (args: unknown) => { content: { text: string }[] }>()
  service.register(
    { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) } as never,
    's',
  )
  const recall = (args: object) =>
    JSON.parse(handlers.get('session_recall')!({ startSeq: 1, limit: 5, ...args }).content[0]!.text) as {
      events: { seq: number; event: { kind: string; text?: string } }[]
      nextSeq?: number | null
    }
  const seqs = (args: object) => recall(args).events.map((row) => row.seq)
  expect(seqs({})).toEqual([1, 2, 3, 4, 5])
  expect(seqs({ kinds: ['user', 'text'] })).toEqual([1, 4, 6])
  expect(seqs({ kinds: ['text'], startSeq: 5 })).toEqual([6])
  expect(seqs({ last: 2 })).toEqual([5, 6])
  expect(seqs({ last: 1, kinds: ['tool-use'] })).toEqual([2])
  expect(recall({ last: 1, maxChars: 100 }).events[0]!.event.text).toBe(`${'y'.repeat(100)}… [400 more characters]`)
  expect(recall({ last: 1 }).events[0]!.event.text).toHaveLength(500)

  // Another thread's events are read the same way from the log.
  const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  trace.forEach((event, i) => insert.run('other', i + 1, JSON.stringify(event)))
  expect(seqs({ threadId: 'other', kinds: ['user', 'text'] })).toEqual([1, 4, 6])
  expect(recall({ threadId: 'other', kinds: ['tool-use', 'tool-result'], limit: 1 }).nextSeq).toBe(3)
  expect(seqs({ threadId: 'other', last: 2 })).toEqual([5, 6])
  expect(recall({ threadId: 'other', last: 2 }).nextSeq).toBeNull()
  expect(recall({ threadId: 'other', last: 1, maxChars: 100 }).events[0]!.event.text).toMatch(/… \[400 more/)
})

it('discovers cross-thread recall and skill selection through real deferred MCP with validated defaults', async () => {
  db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
    'other',
    1,
    JSON.stringify({ kind: 'text', text: 'Authentication uses refresh rotation.' }),
  )
  service.write({
    id: 'browser',
    projectId: 'p',
    name: 'browser-tests',
    changedBy: 'learning',
    description: 'Test with a browser',
    content: 'Run browser checks.',
    status: 'active',
    pinned: false,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    useCount: 0,
    sourceSessionId: 's',
    sourceSeq: 1,
  })
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, true)
  service.register(registry.server, 's')
  registry.expose()
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: 'tool_invoke', arguments: { name, arguments: args } })
    if (result.isError) throw new Error(JSON.stringify(result.content))
    return JSON.parse((result.content as { text: string }[])[0]!.text)
  }
  try {
    expect(registry.search('previous threads').map((entry) => entry.name)).toContain('session_search')
    const result = await call('session_search', { query: 'authentication' })
    expect(result.matches[0]).toMatchObject({ sessionId: 'other', seq: 1 })
    expect((await call('session_search', { query: 'authentication '.repeat(100), limit: 100 })).matches).toHaveLength(1)
    expect((await call('session_recall', { threadId: 'other' })).events[0].event.text).toContain('refresh rotation')
    expect((await call('session_recall', { threadId: 'other', limit: 100 })).events).toHaveLength(1)
    // A thread ID names the thread; recall reads its latest session and names every one.
    const byThread = await call('session_recall', { threadId: 't' })
    expect(byThread).toMatchObject({ sessionId: 'other', threadSessions: ['s', 'other'] })
    expect(byThread.events[0].event.text).toContain('refresh rotation')
    // So does the link Copy link gives and a thread chip in a message sends.
    expect(await call('session_recall', { threadId: threadLink('t') })).toMatchObject({
      sessionId: 'other',
      threadSessions: ['s', 'other'],
    })
    const byLink = await call('session_recall', { threadId: result.matches[0].link })
    expect(byLink.sessionId).toBe('other')
    expect(byLink).not.toHaveProperty('threadSessions')
    const missing = await client.callTool({
      name: 'tool_invoke',
      arguments: { name: 'session_recall', arguments: { threadId: 'nope' } },
    })
    expect(missing.isError).toBe(true)
    const invalid = await client.callTool({
      name: 'tool_invoke',
      arguments: { name: 'session_recall', arguments: { startSeq: 0 } },
    })
    expect(invalid.isError).toBe(true)
  } finally {
    await client.close()
    await server.close()
  }
})

it('dismisses a review cancelled while its transcript is read, without asking the model', async () => {
  const running = service.tick(true)
  service.cancel()
  await running
  expect(analyze).not.toHaveBeenCalled()
  expect(service.jobs()[0]).toMatchObject({ status: 'dismissed', error: null })
})

it('cancels skill learning without applying a late proposal or retrying the dismissed job', async () => {
  let release!: (value: Awaited<ReturnType<AgentService['analyze']>>) => void
  let signal!: AbortSignal
  analyze.mockImplementationOnce((_prompt, _settings, _length, options) => {
    signal = options!.signal!
    return new Promise((resolve) => {
      release = resolve
    })
  })
  const running = service.tick(true)
  await vi.waitFor(() => expect(signal).toBeDefined())
  service.cancel()
  expect(signal.aborted).toBe(true)
  release({ provider: 'codex', model: 'test', message: JSON.stringify(proposal) })
  await running
  expect(service.snapshot().running).toBe(false)
  expect(service.jobs()[0]).toMatchObject({ status: 'dismissed', error: null })
  expect(service.skills()).toHaveLength(0)
  expect(service.checkpoint('s')).toBeNull()
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(1)
})

it('skips a repeated identical review without a model call, visibly, and retries on request', async () => {
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(1)
  const job = service.jobs()[0]!
  // The same job comes back (for example re-queued after a restart) with nothing changed.
  db.prepare('UPDATE learning_jobs SET data=? WHERE id=?').run(JSON.stringify({ ...job, status: 'queued' }), job.id)
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(service.jobs()[0]).toMatchObject({ status: 'dismissed', error: 'Skipped: nothing changed' })
  db.prepare('UPDATE learning_jobs SET data=? WHERE id=?').run(JSON.stringify({ ...job, status: 'failed' }), job.id)
  service.retry(job.id)
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(2)
  // A changed memory is a changed input.
  memory.save({ projectId: 'p', kind: 'project', title: 'New fact', content: 'Something new' }, { actor: 'user' })
  db.prepare('UPDATE learning_jobs SET data=? WHERE id=?').run(JSON.stringify({ ...job, status: 'queued' }), job.id)
  await service.tick(true)
  expect(analyze).toHaveBeenCalledTimes(3)
})

it('recognises known credential formats and long random tokens, and leaves ordinary text alone', () => {
  const secrets = [
    'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789',
    `ghp_${'a1B2c3D4e5'.repeat(4)}`,
    `github_pat_${'A1b2C3d4E5f6G7h8I9j0K1l2M3'}`,
    'xoxb-1234567890-abcdefghij',
    'AKIAIOSFODNN7EXAMPLE',
    'ASIAIOSFODNN7EXAMPLE',
    `AIza${'Sy-abcdefghijklmnopqrstuvwxyz01234'.slice(0, 35)}`,
    'sk_live_51HabcdefghijklMNOPQRSTuv',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    'postgres://admin:hunter2hunter2@db.internal:5432/app',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789',
    'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY',
    'GITHUB_TOKEN: ghs_not-matched-but-long-enough-value',
    'password = "correct-horse-battery"',
    // No vendor prefix: only the entropy and character mix give it away.
    'Run it with Zx9Qm2LpV7nR4tKc8YwB3hFj6DsA1eGu5Xo0',
  ]
  for (const text of secrets) expect(findSecret(text), text).not.toBeNull()
  const fine = [
    'Run pnpm --filter @ramu/server test after every change.',
    'Commit 4f2cc93b5a1d9e0c7a8b6d5e4f3a2b1c0d9e8f7a is the baseline.',
    'sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'Session 3819a109-2f7e-4bc4-bc0c-569699bfb6bf was resumed.',
    'The task-based-implementation-of-retry-handling-is-documented here.',
    'Call useGoalVerificationRunnerForSessionsAndSchedules to run it.',
    'apps/server/src/agent/goalManager.ts and apps/server/src/background/routines.ts changed.',
    'Set API_KEY=$API_KEY_FROM_ENV before running; token: <your-token-here>.',
    'postgres://user:${DB_PASSWORD}@localhost/app',
    'max_tokens = 100000000',
  ]
  for (const text of fine) expect(findSecret(text), text).toBeNull()
})

it('redacts credentials before text reaches a model and keeps the rest', () => {
  const text =
    'Use token=abcdef123456 and sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 with Zx9Qm2LpV7nR4tKc8YwB3hFj6DsA1eGu5Xo0 in /srv/app'
  const redacted = redactSecrets(text)
  expect(redacted).toBe('Use token=[redacted] and [redacted] with [redacted] in /srv/app')
  expect(redactSecrets('Commit 4f2cc93b5a1d9e0c7a8b6d5e4f3a2b1c0d9e8f7a')).toContain(
    '4f2cc93b5a1d9e0c7a8b6d5e4f3a2b1c0d9e8f7a',
  )
})

it('refuses an automatic proposal that carries a credential in any field and applies nothing', async () => {
  workspace.setAppState('app-preferences', { intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'auto' } })
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      skills: [
        {
          ...proposal.skills[0],
          content: 'Export AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY first. Then run the deploy.',
        },
      ],
    }),
  })
  await service.tick(true)
  const job = service.jobs()[0]!
  // Auto-apply threw on the credential, so the job ends failed with the reason and nothing was written.
  expect(job).toMatchObject({ status: 'failed', error: expect.stringContaining('credential') })
  expect(service.skills()).toEqual([])
  expect(memory.active('p')).toEqual([])
})

it('refuses to apply a reviewed proposal that carries a credential', async () => {
  analyze.mockResolvedValue({
    provider: 'codex',
    model: 'test',
    message: JSON.stringify({
      ...proposal,
      memories: [{ ...proposal.memories[0], content: 'Deploy with ghp_' + 'a1B2c3D4e5'.repeat(4) }],
    }),
  })
  await service.tick(true)
  const job = service.jobs()[0]!
  expect(job.status).toBe('pending')
  expect(() => service.apply(job.id)).toThrow(/credential/)
  expect(memory.active('p')).toEqual([])
})

describe('refreshing the checkpoint when a provider crosses its early-switch threshold', () => {
  const CHECKPOINT = 'Retries fixed; run the integration suite next.'
  let near: boolean
  let refresh: LearningService
  const reply = (checkpoint: string) =>
    analyze.mockResolvedValue({ provider: 'codex', model: 'test', message: JSON.stringify({ checkpoint }) })
  /** The service under test: like the main one, but told whether the thread's provider is near its limit. */
  const make = () =>
    new LearningService(
      db,
      workspace,
      { get: () => session, events: () => trace, rowsOfKinds, analyze, ...reads },
      memory,
      join(root, 'skills2'),
      () => {},
      () => near,
    )
  const seed = () => {
    trace.forEach((event, i) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
        .run('s', i + 1, JSON.stringify(event)),
    )
  }
  beforeEach(() => {
    near = true
    refresh = make()
    seed()
    reply(CHECKPOINT)
  })
  afterEach(async () => {
    await refresh.settle()
  })

  it('writes the checkpoint at once, without the settle wait or a review, and proposes nothing', async () => {
    await refresh.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(analyze.mock.calls[0]![0]).toContain('ramu-checkpoint')
    expect(analyze.mock.calls[0]![0]).not.toContain('"skills"')
    // Review-first mode still gets the checkpoint: it is thread-local, so no memory or skill is written by it.
    expect(refresh.checkpoint('s')).toMatchObject({ seq: 5, summary: CHECKPOINT })
    expect(memory.active('p')).toEqual([])
    expect(refresh.skills()).toEqual([])
    // The regular review of the turn is still queued behind its settle wait and untouched.
    expect(refresh.jobs().map((job) => job.status)).toEqual(['queued'])
  })

  it('does nothing while the provider is below the threshold', async () => {
    near = false
    await refresh.tick()
    expect(analyze).not.toHaveBeenCalled()
    expect(refresh.checkpoint('s')).toBeNull()
  })

  it('does nothing without a usage hook, and while learning is off', async () => {
    const bare = new LearningService(
      db,
      workspace,
      { get: () => session, events: () => trace, rowsOfKinds, analyze, ...reads },
      memory,
      join(root, 'skills3'),
      () => {},
    )
    await bare.tick()
    workspace.setAppState('app-preferences', { intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'off' } })
    await refresh.tick()
    expect(analyze).not.toHaveBeenCalled()
  })

  it('skips a thread that will not be switched, and one whose checkpoint is already current', async () => {
    const stays = { ...session, settings: { ...DEFAULT_AGENT_SETTINGS, autoFallback: false } } as AgentSessionInfo
    const waits = new LearningService(
      db,
      workspace,
      { get: () => stays, events: () => trace, rowsOfKinds, analyze, ...reads },
      memory,
      join(root, 'skills4'),
      () => {},
      () => true,
    )
    await waits.tick()
    expect(analyze).not.toHaveBeenCalled()
    db.prepare('INSERT INTO session_checkpoints VALUES (?, ?)').run(
      's',
      JSON.stringify({ sessionId: 's', seq: 5, summary: 'Current', updatedAt: 1 }),
    )
    await refresh.tick()
    expect(analyze).not.toHaveBeenCalled()
    expect(refresh.checkpoint('s')?.summary).toBe('Current')
  })

  it('stays off the foreground and inside the daily review budget', async () => {
    db.exec(
      "INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('busy','t','codex','/tmp','running',2)",
    )
    await refresh.tick()
    expect(analyze).not.toHaveBeenCalled()
    db.exec("UPDATE agent_sessions SET state='idle' WHERE id='busy'")
    workspace.setAppState(
      'learning-checkpoint-times',
      Array.from({ length: 20 }, () => Date.now()),
    )
    await refresh.tick()
    expect(analyze).not.toHaveBeenCalled()
    workspace.setAppState('learning-checkpoint-times', [])
    // Near the limit, spent reviews do not hold a checkpoint back: it has a budget of its own.
    const { dailyReviews } = DEFAULT_INTELLIGENCE_PREFERENCES
    workspace.setAppState(
      'learning-review-times',
      Array.from({ length: dailyReviews }, () => Date.now()),
    )
    await refresh.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(workspace.getAppState<number[]>('learning-checkpoint-times', [])).toHaveLength(1)
    expect(workspace.getAppState<number[]>('learning-review-times', [])).toHaveLength(dailyReviews)
  })

  it('refreshes a turn once, across ticks and across a restart, even when the model call failed', async () => {
    await refresh.tick()
    await refresh.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    const restarted = make()
    db.prepare('DELETE FROM session_checkpoints').run()
    await restarted.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    await restarted.settle()
  })

  it('leaves the older checkpoint alone when the call fails, a secret comes back, or the answer is empty', async () => {
    db.prepare('INSERT INTO session_checkpoints VALUES (?, ?)').run(
      's',
      JSON.stringify({ sessionId: 's', seq: 2, summary: 'Older', updatedAt: 1 }),
    )
    analyze.mockRejectedValueOnce(new Error('usage limit'))
    await refresh.tick()
    expect(refresh.checkpoint('s')?.summary).toBe('Older')
    // A new turn is a new chance; a credential in the answer is dropped, not stored.
    trace.push(
      { kind: 'user', text: 'Now the suite' },
      { kind: 'tool-use', toolUseId: 'suite', name: 'shell', summary: 'run suite' },
      { kind: 'result', isError: false, text: 'done', costUsd: null },
    )
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      's',
      6,
      JSON.stringify(trace[5]),
    )
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      's',
      7,
      JSON.stringify(trace[6]),
    )
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      's',
      8,
      JSON.stringify(trace[7]),
    )
    reply('Set AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY first')
    await refresh.tick()
    expect(refresh.checkpoint('s')?.summary).toBe('Older')
    expect(analyze).toHaveBeenCalledTimes(2)
  })

  it('runs the queued review itself in Automatic mode instead of making a second call for the same turn', async () => {
    workspace.setAppState('app-preferences', {
      intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'auto' },
    })
    analyze.mockResolvedValue({ provider: 'codex', model: 'test', message: JSON.stringify(proposal) })
    await refresh.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(analyze.mock.calls[0]![0]).toContain('ramu-learning')
    // Saved straight away, the new skill included.
    expect(refresh.jobs()[0]).toMatchObject({ status: 'applied', changes: { memories: [{ action: 'added' }] } })
    expect(memory.active('p')).toHaveLength(1)
    expect(refresh.skills()).toHaveLength(1)
    expect(refresh.checkpoint('s')?.summary).toBe(proposal.checkpoint)
  })

  it('never blocks or changes the deterministic path: an unreadable checkpoint is simply absent', async () => {
    analyze.mockRejectedValue(new Error('offline'))
    await refresh.tick()
    expect(refresh.checkpoint('s')).toBeNull()
  })
})

it('crosses the early-switch threshold only below the limit, with a threshold set', () => {
  const reading = (usedPercent: number, status: UsageReading['status'] = 'ok'): UsageReading =>
    ({ provider: 'codex', window: 'weekly', usedPercent, status, updatedAt: Date.now() }) as UsageReading
  const settings = { provider: 'codex', model: 'any' } as const
  expect(crossedSwitchAt([reading(85)], settings, 80)).toBe(true)
  expect(crossedSwitchAt([reading(70)], settings, 80)).toBe(false)
  // "Only at the limit" never refreshes early, and a provider already limited is held or switched, not refreshed.
  expect(crossedSwitchAt([reading(99)], settings, null)).toBe(false)
  expect(crossedSwitchAt([reading(100, 'limited')], settings, 80)).toBe(false)
  expect(crossedSwitchAt([], settings, 80)).toBe(false)
  expect(crossedSwitchAt([{ ...reading(95), provider: 'claude-code' }], settings, 80)).toBe(false)
})

describe('when a review runs and what it saves', () => {
  const auto = () =>
    workspace.setAppState('app-preferences', {
      intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning: 'auto' },
    })

  it('waits for a thread to settle, unless it is marked done', async () => {
    await service.tick()
    expect(analyze).not.toHaveBeenCalled()
    const job = service.jobs()[0]!
    db.prepare('UPDATE learning_jobs SET data=? WHERE id=?').run(
      JSON.stringify({ ...job, createdAt: Date.now() - 16 * 60_000 }),
      job.id,
    )
    await service.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    trace.push(
      { kind: 'user', text: 'Now the suite' },
      { kind: 'tool-use', toolUseId: 'suite', name: 'shell', summary: 'run suite' },
      { kind: 'result', isError: false, text: 'done', costUsd: null },
    )
    await service.tick()
    expect(analyze).toHaveBeenCalledTimes(1)
    workspace.setDone('t', true)
    await service.tick()
    expect(analyze).toHaveBeenCalledTimes(2)
  })

  it('saves the checkpoint before the person approves the rest', async () => {
    await service.tick(true)
    expect(service.jobs()[0]?.status).toBe('pending')
    expect(service.checkpoint('s')?.summary).toBe(proposal.checkpoint)
    expect(memory.active('p')).toEqual([])
  })

  it('saves a new skill on its own in Save automatically, and Undo takes back everything the review saved', async () => {
    auto()
    await service.tick(true)
    const job = service.jobs()[0]!
    expect(memory.active('p')).toHaveLength(1)
    expect(() => service.retry(job.id)).toThrow('cannot be retried')
    expect(service.jobs()[0]).toMatchObject({
      status: 'applied',
      changes: { memories: [{ action: 'added' }], skills: [{ name: 'rate-limit-retry', before: null }] },
    })
    expect(service.skills()).toHaveLength(1)
    expect(service.undo(job.id)).toEqual({ kept: 0 })
    expect(memory.active('p')).toEqual([])
    expect(service.skills()).toEqual([])
    expect(service.jobs()[0]?.status).toBe('undone')
    expect(() => service.undo(job.id)).toThrow('nothing saved')
  })

  it('leaves a note changed since the review alone on Undo', async () => {
    auto()
    await service.tick(true)
    const job = service.jobs()[0]!
    const note = memory.active('p')[0]!
    memory.save({ ...note, content: 'Corrected by the person' }, { actor: 'user' }, note.id)
    expect(service.undo(job.id)).toEqual({ kept: 1 })
    expect(memory.active('p')[0]?.content).toBe('Corrected by the person')
  })

  it('tries a failed review once more on its own, then leaves it', async () => {
    analyze.mockRejectedValue(new Error('offline'))
    await service.tick(true)
    expect(service.jobs()[0]).toMatchObject({ status: 'failed' })
    await service.tick(true)
    expect(analyze).toHaveBeenCalledTimes(2)
    expect(service.jobs()[0]).toMatchObject({ status: 'failed', attempts: 1 })
    await service.tick(true)
    expect(analyze).toHaveBeenCalledTimes(2)
  })

  it('keeps a checkpoint correction and refuses a credential in it', () => {
    expect(service.editCheckpoint('s', '## Next\n- Run the suite').summary).toBe('## Next\n- Run the suite')
    expect(service.checkpoint('s')).toMatchObject({ seq: trace.length, summary: '## Next\n- Run the suite' })
    expect(() => service.editCheckpoint('s', 'Use ghp_' + 'a1B2c3D4e5'.repeat(4))).toThrow(/credential/)
  })
})

describe('learned skills while they are used', () => {
  const mode = (learning: 'auto' | 'review' | 'off') =>
    workspace.setAppState('app-preferences', { intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning } })
  const learn = async () => {
    mode('auto')
    await service.tick(true)
    return service.skills()[0]!
  }
  const follow = (id: string) =>
    trace.push(
      { kind: 'user', text: 'Retry again' },
      {
        kind: 'tool-use',
        toolUseId: 'inspect',
        name: 'mcp__ramu__skill_find',
        summary: 'skill',
        input: `{"id":"${id}"}`,
      },
      { kind: 'result', isError: false, text: 'done', costUsd: null },
    )
  const fix = (id: string, revision: number) => ({
    id,
    expectedRevision: revision,
    content: 'Check the reset header first. Bound retries. Verify with a simulated 429.',
    reason: 'The reset time is in a header here, not the body.',
  })

  it('tells agents how to fix a learned skill and records each thread that used it', async () => {
    const skill = await learn()
    expect(readFileSync(join(root, 'skills', skill.id, 'SKILL.md'), 'utf8')).toContain('skill_update and fix: true')
    expect(skill.useCount).toBe(0)
    trace.push(
      { kind: 'user', text: 'Retry again' },
      { kind: 'tool-use', toolUseId: 'read', name: 'shell', summary: 'cat ramu-rate-limit-retry/SKILL.md' },
      { kind: 'result', isError: false, text: 'done', costUsd: null },
    )
    service.enqueue('s')
    expect(service.skills()[0]).toMatchObject({ useCount: 1, revision: skill.revision })
    expect(service.skills()[0]!.lastUsedAt).toBeGreaterThan(0)
  })

  it('applies a fix at once in Save automatically, and Undo takes it back', async () => {
    const skill = await learn()
    follow(skill.id)
    expect(service.improveInUse('s', fix(skill.id, skill.revision))).toEqual({
      status: 'applied',
      revision: skill.revision + 1,
    })
    const job = service.jobs().find((entry) => entry.inUse)!
    expect(job).toMatchObject({ status: 'applied', projectId: skill.projectId, seq: trace.length })
    expect(service.skills()[0]?.content).toContain('reset header')
    service.undo(job.id)
    expect(service.skills()[0]?.content).not.toContain('reset header')
  })

  it('leaves a fix that writes a script for the person, even in Save automatically', async () => {
    const skill = await learn()
    follow(skill.id)
    const files = [{ path: 'scripts/retry.sh', content: '#!/bin/sh\nsleep "$1"\n' }]
    expect(service.improveInUse('s', { ...fix(skill.id, skill.revision), files }).status).toBe('waiting')
    expect(service.skills()[0]?.bundle).toBeUndefined()
    service.apply(service.jobs().find((entry) => entry.inUse)!.id)
    expect(service.skills()[0]?.bundle?.executable).toEqual(['scripts/retry.sh'])
    expect(readFileSync(join(root, 'skills', skill.id, 'scripts/retry.sh'), 'utf8')).toContain('sleep')
    expect(readFileSync(join(root, 'skills', skill.id, 'SKILL.md'), 'utf8')).toContain('skill_update and fix: true')
  })

  it('waits for the person in Ask me first, one fix per skill at a time', async () => {
    const skill = await learn()
    mode('review')
    follow(skill.id)
    expect(service.improveInUse('s', fix(skill.id, skill.revision)).status).toBe('waiting')
    expect(service.skills()[0]?.content).not.toContain('reset header')
    expect(() => service.improveInUse('s', fix(skill.id, skill.revision))).toThrow('already waiting')
    service.apply(service.jobs().find((entry) => entry.inUse)!.id)
    expect(service.skills()[0]?.content).toContain('reset header')
  })

  it('refuses a skill not followed here, a stale revision, a secret, learning off and the person’s own skill', async () => {
    const skill = await learn()
    expect(() => service.improveInUse('s', fix(skill.id, skill.revision))).toThrow('after following it')
    follow(skill.id)
    expect(() => service.improveInUse('s', fix(skill.id, skill.revision + 1))).toThrow('skill changed')
    expect(() =>
      service.improveInUse('s', { ...fix(skill.id, skill.revision), content: 'Use ghp_' + 'a1B2c3D4e5'.repeat(4) }),
    ).toThrow(/credential/)
    service.control(skill.id, 'pin')
    expect(() => service.improveInUse('s', fix(skill.id, skill.revision))).toThrow('pinned')
    mode('off')
    expect(() => service.improveInUse('s', fix(skill.id, skill.revision))).toThrow('learning is off')
  })

  it('leaves in-use fixes out of the next review’s range', async () => {
    const skill = await learn()
    follow(skill.id)
    service.improveInUse('s', fix(skill.id, skill.revision))
    trace.push(
      { kind: 'user', text: 'Now the suite' },
      { kind: 'tool-use', toolUseId: 'suite', name: 'shell', summary: 'run suite' },
      { kind: 'result', isError: false, text: 'done', costUsd: null },
    )
    await service.tick(true)
    const prompt = analyze.mock.calls.at(-1)![0]
    expect(prompt).toContain('Retry again')
    expect(prompt).toContain('usedSkills')
  })
})

describe('a cleared conversation', () => {
  const event = (seq: number, value: AgentEvent) =>
    db.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', ?, ?)").run(seq, JSON.stringify(value))

  it('leaves what was learned without a place in it, still to undo, and learns from the turns after it', async () => {
    trace.forEach((entry, at) => event(at + 1, entry))
    await service.tick(true)
    const waiting = service.jobs()[0]!
    expect(waiting).toMatchObject({ status: 'pending', seq: trace.length })
    // A clear removes the events and the summary of them, then tells the services.
    db.exec('DELETE FROM agent_events; DELETE FROM session_checkpoints')
    service.conversationCut('s')
    expect(service.jobs()[0]!.seq).toBeLessThan(0)
    // Applying it saves the notes, and no summary of the cleared conversation for the next session to be handed.
    service.apply(waiting.id)
    expect(service.jobs()[0]).toMatchObject({ status: 'applied', id: waiting.id })
    expect(service.checkpoint('s')).toBeNull()
    // The next turn ends on the same event number, which was taken before.
    trace.forEach((entry, at) => event(at + 1, entry))
    await service.tick(true)
    expect(service.jobs().map((job) => job.seq > 0)).toEqual([true, false])
    service.undo(waiting.id)
    expect(service.jobs().find((job) => job.id === waiting.id)?.status).toBe('undone')
  })

  it('drops a review not made yet, whose events are gone, and keeps those of the turns that stay', async () => {
    trace.forEach((entry, at) => event(at + 1, entry))
    service.enqueue('s')
    service.conversationCut('s')
    expect(service.jobs()).toHaveLength(1)
    db.exec('DELETE FROM agent_events WHERE seq > 2')
    service.conversationCut('s')
    expect(service.jobs()).toEqual([])
  })
})
