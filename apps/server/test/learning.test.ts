import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_INTELLIGENCE_PREFERENCES,
  type AgentEvent,
  type AgentSessionInfo,
} from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { MemoryService } from '../src/memory/memory'
import type { AgentService } from '../src/agent'
import { LearningService, procedure, SKILL_LEARNING_INSTRUCTIONS } from '../src/memory/learning'
import { findSecret, redactSecrets } from '@ramu/shared/secrets'
import { threadLink } from '@ramu/shared/chat/chatReferences'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ToolRegistry } from '../src/agent/toolRegistry'

let db: Db, root: string, workspace: Workspace, memory: MemoryService, service: LearningService
let trace: AgentEvent[]
const rowsOfKinds = (_id: string, kinds: readonly AgentEvent['kind'][], since = 0) =>
  trace
    .map((event, index) => ({ seq: index + 1, event }))
    .filter((row) => row.seq >= since && kinds.includes(row.event.kind))
const session = {
  id: 's',
  taskId: 't',
  parentId: null,
  state: 'idle',
  provider: 'codex',
  settings: DEFAULT_AGENT_SETTINGS,
} as AgentSessionInfo
const retrySkill = {
  name: 'rate-limit-retry',
  description: 'Use when calls to an API are rate limited',
  content: 'Check the reset time. Bound retries. Verify with a simulated 429.',
  reason: 'The retry tests passed this way.',
}
const mode = (learning: 'auto' | 'review' | 'off') =>
  workspace.setAppState('app-preferences', { intelligence: { ...DEFAULT_INTELLIGENCE_PREFERENCES, learning } })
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
  mode('auto')
  const agents = { get: () => session, rowsOfKinds }
  memory = new MemoryService(db, workspace, { analyze: vi.fn<AgentService['analyze']>(), list: () => [] }, () => {})
  service = new LearningService(db, workspace, agents, memory, join(root, 'skills'), () => {})
})
afterEach(async () => {
  await service.settle()
  db.close()
  rmSync(root, { recursive: true, force: true })
})

/** The agent reads a skill, as `skill_find` with its ID. */
const read = (id: string) =>
  trace.push(
    { kind: 'user', text: 'Retry again' },
    { kind: 'tool-use', toolUseId: 'read', name: 'mcp__ramu__skill_find', summary: 'skill', input: `{"id":"${id}"}` },
  )
const fix = (id: string, revision: number) => ({
  id,
  expectedRevision: revision,
  content: 'Check the reset header first. Bound retries. Verify with a simulated 429.',
  reason: 'The reset time is in a header here, not the body.',
})
const learn = () => {
  service.learnSkill('s', retrySkill)
  return service.skills()[0]!
}

describe('a new skill an agent learned', () => {
  it('is saved at once in Save automatically, with the turn it came from, and Undo removes it', () => {
    // Numbered past the count of its events, as in a chat whose old messages were cleared.
    db.exec(`INSERT INTO agent_events (session_id, seq, event) VALUES ('s', 40, '{"kind":"text","text":"x"}')`)
    expect(service.learnSkill('s', retrySkill)).toMatchObject({
      status: 'applied',
      name: 'rate-limit-retry',
      revision: 1,
    })
    const skill = service.skills()[0]!
    expect(skill).toMatchObject({ projectId: 'p', changedBy: 'learning', sourceSessionId: 's', sourceSeq: 40 })
    expect(readFileSync(join(root, 'skills', skill.id, 'SKILL.md'), 'utf8')).toContain('Bound retries')
    expect(service.catalog('p')).toEqual([expect.objectContaining({ name: 'rate-limit-retry', learned: true })])
    const job = service.jobs()[0]!
    expect(job).toMatchObject({ status: 'applied', changes: { skills: [{ before: null, after: 1 }] } })
    expect(service.undo(job.id)).toEqual({ kept: 0 })
    expect(service.skills()).toEqual([])
    expect(() => service.undo(job.id)).toThrow('nothing saved')
  })

  it('waits for the person in Ask me first, and is gone when they dismiss it', () => {
    mode('review')
    expect(service.learnSkill('s', retrySkill)).toEqual({ status: 'waiting', name: 'rate-limit-retry' })
    expect(service.skills()).toEqual([])
    service.apply(service.jobs()[0]!.id)
    expect(service.skills()).toHaveLength(1)
    expect(() => service.apply(service.jobs()[0]!.id)).toThrow('No pending')
    service.undo(service.jobs()[0]!.id)
    db.exec('DELETE FROM learning_jobs')
    service.learnSkill('s', retrySkill)
    service.dismiss(service.jobs()[0]!.id)
    expect(service.jobs()[0]?.status).toBe('dismissed')
    expect(service.skills()).toEqual([])
  })

  it('is refused when Skill learning is off, and agents are not told to save any', () => {
    expect(service.instructions()).toContain(SKILL_LEARNING_INSTRUCTIONS)
    expect(service.instructions(false)).not.toContain(SKILL_LEARNING_INSTRUCTIONS)
    mode('off')
    expect(service.instructions()).not.toContain('skill_update')
    expect(service.instructions()).toContain('session_search')
    expect(() => service.learnSkill('s', retrySkill)).toThrow('Skill learning is off')
    expect(service.jobs()).toEqual([])
  })

  it('is one per task, and never a second one for what a skill already covers', () => {
    const skill = learn()
    const other = { ...retrySkill, name: 'release-app', description: 'Use when cutting a release of the app' }
    expect(() => service.learnSkill('s', other)).toThrow('already saved a new skill')
    expect(() => service.learnSkill('other', retrySkill)).toThrow(`${skill.id}, active) already covers this. Read it`)
    service.control(skill.id, 'pin')
    expect(() => service.learnSkill('other', retrySkill)).toThrow('tell the person')
    expect(service.learnSkill('other', other).status).toBe('applied')
    // A thread that goes on for days may learn another later.
    const first = service.jobs().find((job) => job.sessionId === 's')!
    db.prepare("UPDATE learning_jobs SET data = json_set(data, '$.createdAt', 1) WHERE id = ?").run(first.id)
    const later = { ...retrySkill, name: 'triage-crash', description: 'Use when reading a crash report from a device' }
    expect(service.learnSkill('s', later).status).toBe('applied')
  })

  it('leaves one that brings a script for the person in every mode, and refuses a fact or a credential', () => {
    const files = [{ path: 'scripts/retry.sh', content: '#!/bin/sh\nsleep "$1"\n' }]
    expect(service.learnSkill('s', { ...retrySkill, files }).status).toBe('waiting')
    expect(service.skills()).toEqual([])
    const fact = { ...retrySkill, content: 'The staging host is staging.example.com' }
    expect(() => service.learnSkill('other', fact)).toThrow('memory_save')
    const secret = {
      ...retrySkill,
      name: 'deploy',
      description: 'Use when deploying',
      content: 'Export the key. Then use ghp_' + 'a1B2c3D4e5'.repeat(4),
    }
    expect(() => service.learnSkill('other', secret)).toThrow(/credential/)
    expect(service.jobs()).toHaveLength(1)
  })

  it('stays with the identity of a work thread', () => {
    service.identityOf = () => 'work'
    expect(learn().projectId).toBe('identity:work')
  })

  it('stays saved when its folder cannot be written now', () => {
    writeFileSync(join(root, 'skills'), 'Not a directory')
    expect(service.learnSkill('s', retrySkill).status).toBe('applied')
    expect(service.jobs()[0]).toMatchObject({ status: 'applied', error: expect.stringContaining('ENOTDIR') })
  })
})

describe('correcting a learned skill', () => {
  it('applies at once in Save automatically, and Undo takes it back', () => {
    const skill = learn()
    expect(readFileSync(join(root, 'skills', skill.id, 'SKILL.md'), 'utf8')).toContain('skill_update and fix: true')
    read(skill.id)
    expect(service.improveInUse('other', fix(skill.id, 1))).toMatchObject({ status: 'applied', revision: 2 })
    const job = service.jobs()[0]!
    expect(job).toMatchObject({ status: 'applied', projectId: 'p', sessionId: 'other' })
    expect(service.skills()[0]?.content).toContain('reset header')
    service.undo(job.id)
    expect(service.skills()[0]?.content).not.toContain('reset header')
  })

  it('needs the skill read in this thread, which the correcting call itself is not', () => {
    const skill = learn()
    trace.push({
      kind: 'tool-use',
      toolUseId: 'fix',
      name: 'mcp__ramu__skill_update',
      summary: 'skill_update',
      input: `{"id":"${skill.id}","fix":true}`,
    })
    expect(() => service.improveInUse('other', fix(skill.id, 1))).toThrow('Read this skill with skill_find')
    // The thread that wrote it knows it already.
    expect(service.improveInUse('s', fix(skill.id, 1)).status).toBe('applied')
  })

  it('waits in Ask me first, one per skill at a time, and is refused once the skill changed', () => {
    const skill = learn()
    mode('review')
    read(skill.id)
    expect(service.improveInUse('s', fix(skill.id, 1)).status).toBe('waiting')
    expect(service.skills()[0]?.content).not.toContain('reset header')
    expect(() => service.improveInUse('s', fix(skill.id, 1))).toThrow('already waiting')
    service.control(skill.id, 'pin')
    expect(() => service.apply(service.jobs()[0]!.id)).toThrow('changed or was pinned')
    expect(service.skills()[0]).toMatchObject({ content: skill.content, pinned: true })
  })

  it('leaves one that writes a script for the person, even in Save automatically', () => {
    const skill = learn()
    const files = [{ path: 'scripts/retry.sh', content: '#!/bin/sh\nsleep "$1"\n' }]
    expect(service.improveInUse('s', { ...fix(skill.id, 1), files }).status).toBe('waiting')
    expect(service.skills()[0]?.bundle).toBeUndefined()
    service.apply(service.jobs()[0]!.id)
    expect(service.skills()[0]?.bundle?.executable).toEqual(['scripts/retry.sh'])
    expect(readFileSync(join(root, 'skills', skill.id, 'scripts/retry.sh'), 'utf8')).toContain('sleep')
  })

  it('refuses a stale revision, a secret, learning off, and pinned, own and installed skills', () => {
    const skill = learn()
    read(skill.id)
    expect(() => service.improveInUse('s', fix(skill.id, 2))).toThrow('skill changed')
    const secret = { ...fix(skill.id, 1), content: 'Use ghp_' + 'a1B2c3D4e5'.repeat(4) }
    expect(() => service.improveInUse('s', secret)).toThrow(/credential/)
    service.write({ ...skill, id: 'own', name: 'own', changedBy: 'user', sourceSessionId: '' })
    service.write({
      ...skill,
      id: 'installed',
      name: 'installed',
      installation: {
        source: 'a/b',
        skill: 'x',
        cliVersion: '1',
        markdown: '---\nname: x\ndescription: y\n---\nz',
        files: {},
      },
    })
    for (const id of ['own', 'installed'])
      expect(() => service.improveInUse('s', fix(id, 1))).toThrow('Only skills Ramu learned')
    service.control(skill.id, 'pin')
    expect(() => service.improveInUse('s', fix(skill.id, 2))).toThrow('pinned')
    mode('off')
    expect(() => service.improveInUse('s', fix(skill.id, 2))).toThrow('Skill learning is off')
  })

  it('stops after three in a thread, also when several come in one step', () => {
    const skill = learn()
    for (const revision of [1, 2, 3]) service.improveInUse('s', fix(skill.id, revision))
    expect(() => service.improveInUse('s', fix(skill.id, 4))).toThrow('Enough skill changes for now')
    // A thread that goes on for days may correct again: only the last day counts.
    db.exec("UPDATE learning_jobs SET data = json_set(data, '$.createdAt', 1)")
    expect(service.improveInUse('s', fix(skill.id, 4)).status).toBe('applied')
  })

  it('knows a call that loads a learned skill, unless Skill learning is off', () => {
    const skill = learn()
    const call = (summary: string): AgentEvent => ({ kind: 'tool-use', toolUseId: 'c', name: 'Skill', summary })
    expect(service.loadsLearned(call(`ramu-${skill.name}`))).toBe(true)
    expect(service.loadsLearned(call('ramu-something-else'))).toBe(false)
    mode('off')
    expect(service.loadsLearned(call(`ramu-${skill.name}`))).toBeNull()
  })
})

it('counts a skill the turn that ended used, and archives only learned skills left unused', () => {
  const skill = learn()
  const event = (seq: number, value: AgentEvent) =>
    db.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('s', ?, ?)").run(seq, JSON.stringify(value))
  trace.push(
    { kind: 'user', text: 'Retry again' },
    { kind: 'tool-use', toolUseId: 'read', name: 'shell', summary: 'cat ramu-rate-limit-retry/SKILL.md' },
  )
  trace.forEach((entry, at) => event(at + 1, entry))
  service.countUse('s')
  expect(service.skills()[0]).toMatchObject({ useCount: 1, revision: skill.revision })
  trace.push({ kind: 'user', text: 'Thanks' })
  event(trace.length, trace.at(-1)!)
  service.countUse('s')
  expect(service.skills()[0]?.useCount).toBe(1)
  service.tick()
  expect(service.skills()[0]?.status).toBe('active')
  service.write({ ...service.skills()[0]!, updatedAt: 1, lastUsedAt: 1 })
  mode('off')
  service.tick()
  expect(service.skills()[0]?.status).toBe('active')
  mode('auto')
  service.tick()
  expect(service.skills()[0]?.status).toBe('archived')
})

it('still takes back the notes a review saved before reviews were gone, and leaves one changed since', () => {
  const note = (title: string) =>
    memory.save({ projectId: 'p', kind: 'project', title, content: `${title} text` }, { actor: 'agent' }).memory
  const [kept, gone] = [note('Release day'), note('Sandbox tests')]
  const job = {
    id: 'review',
    sessionId: 's',
    projectId: 'p',
    seq: 5,
    status: 'applied',
    createdAt: 1,
    error: null,
    proposal: JSON.stringify({ memories: [], skills: [], archive: [] }),
    changes: {
      memories: [kept, gone].map(({ id, title, updatedAt }) => ({ id, title, action: 'added', updatedAt })),
      skills: [],
    },
  }
  db.prepare('INSERT INTO learning_jobs VALUES (?, ?, ?, ?)').run('review', 's', 5, JSON.stringify(job))
  memory.save({ ...kept, content: 'Corrected by the person' }, { actor: 'user' }, kept.id)
  expect(service.undo('review')).toEqual({ kept: 1 })
  expect(memory.active('p').map((entry) => entry.title)).toEqual(['Release day'])
})

it('leaves what was learned in a cleared conversation without a place in it, still to undo', () => {
  learn()
  const job = service.jobs()[0]!
  service.conversationCut('s')
  expect(service.jobs()[0]!.seq).toBeLessThan(0)
  service.undo(job.id)
  expect(service.jobs()[0]?.status).toBe('undone')
})

it('takes a new skill only when it reads as several steps, not a single fact', () => {
  expect(procedure('The staging host is staging.example.com')).toBe(false)
  expect(procedure('1. Build the app\n2. Upload the bundle')).toBe(true)
  expect(procedure('- Tag the commit\n- Push the tag')).toBe(true)
  expect(procedure('Build the app. Then upload the bundle.')).toBe(true)
})

/** Saves the made-up conversation as the thread's own, which recall reads from the log. */
const saveTrace = (sessionId: string) => {
  const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  trace.forEach((event, i) => insert.run(sessionId, i + 1, JSON.stringify(event)))
}

it('recalls original visible evidence by sequence without transferring provider reasoning', async () => {
  trace.splice(1, 0, { kind: 'thinking', text: 'Hidden provider reasoning' })
  saveTrace('s')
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
  saveTrace('s')
  const handlers = new Map<string, (args: unknown) => Promise<{ content: { text: string }[] }>>()
  service.register(
    { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) } as never,
    's',
  )
  const recall = async (args: object) =>
    JSON.parse((await handlers.get('session_recall')!({ startSeq: 1, limit: 5, ...args })).content[0]!.text) as {
      events: { seq: number; event: { kind: string; text?: string } }[]
      nextSeq?: number | null
    }
  const seqs = async (args: object) => (await recall(args)).events.map((row) => row.seq)
  expect(await seqs({})).toEqual([1, 2, 3, 4, 5])
  expect(await seqs({ kinds: ['user', 'text'] })).toEqual([1, 4, 6])
  expect(await seqs({ kinds: ['text'], startSeq: 5 })).toEqual([6])
  expect(await seqs({ last: 2 })).toEqual([5, 6])
  expect(await seqs({ last: 1, kinds: ['tool-use'] })).toEqual([2])
  expect((await recall({ last: 1, maxChars: 100 })).events[0]!.event.text).toBe(
    `${'y'.repeat(100)}… [400 more characters]`,
  )
  expect((await recall({ last: 1 })).events[0]!.event.text).toHaveLength(500)

  // Another thread's events are read the same way from the log.
  saveTrace('other')
  expect(await seqs({ threadId: 'other', kinds: ['user', 'text'] })).toEqual([1, 4, 6])
  expect((await recall({ threadId: 'other', kinds: ['tool-use', 'tool-result'], limit: 1 })).nextSeq).toBe(3)
  expect(await seqs({ threadId: 'other', last: 2 })).toEqual([5, 6])
  expect((await recall({ threadId: 'other', last: 2 })).nextSeq).toBeNull()
  expect((await recall({ threadId: 'other', last: 1, maxChars: 100 })).events[0]!.event.text).toMatch(/… \[400 more/)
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
