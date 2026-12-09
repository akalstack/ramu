import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SYSTEM_PROMPT_DYNAMIC_BOUNDARY,
  type ClaimOptions,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SpareProcess,
} from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentService, type QueryFn } from '../src/agent'
import { HELPER_PROMPT } from '../src/agent/guidance'
import { markHelper, markReadOnly } from '../src/agent/readOnlyThreads'
import { extensionsKey, projectExtensions } from '../src/agent/secretGuard'
import type { PrewarmFn } from '../src/agent/types'
import { openDb, type Db } from '../src/db'
import { EXTERNAL_MCP_SERVER } from '../src/connectors/mcp/sessionTools'
import { sessionMcpServers } from '../src/providers/discoveredMcp'
import { fakeCodex } from '../src/providers/fakeAgent'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'

// The host always has room here, so a spare is never refused for memory the test machine happens to lack.
vi.mock('../src/background/resources', async (original) => ({
  ...(await original<typeof import('../src/background/resources')>()),
  readHostMemory: async () => ({ totalBytes: 16 * 1024 ** 3, availableBytes: 8 * 1024 ** 3 }),
}))

/** Answers each message once, as Claude Code would. */
function run(prompt: AsyncIterable<SDKUserMessage>, cwd: string): Query {
  async function* turns(): AsyncGenerator<SDKMessage, void> {
    yield { type: 'system', subtype: 'init', session_id: 'provider-1', model: 'fake', cwd } as SDKMessage
    for await (const message of prompt) {
      const text = typeof message.message.content === 'string' ? message.message.content : ''
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: `echo:${text.slice(0, 40)}` }] },
      } as unknown as SDKMessage
      yield { type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 } as SDKMessage
    }
  }
  return Object.assign(turns(), { interrupt: async () => undefined, close: () => undefined }) as unknown as Query
}

const fakeQuery =
  (calls: Options[]): QueryFn =>
  ({ prompt, options }) => {
    calls.push(options)
    return run(prompt, options.cwd!)
  }

/** Parks fake spares; a claim runs the helper in it, after Ramu's server is added. */
function fakePrewarm(log: {
  parked: Options[]
  claims: ClaimOptions[]
  servers: unknown[]
  closed: number
  refuse?: boolean
}): PrewarmFn {
  return async (options) => {
    log.parked.push(options)
    const spare = {
      claimed: log.refuse
        ? Promise.reject(new Error('cwd_not_found'))
        : Promise.resolve({ cwd: '', sessionId: 's', sdkMcpSettled: true }),
      exited: new Promise<void>(() => {}),
      close: () => void log.closed++,
      claim: ({ prompt, options: claim }: { prompt: AsyncIterable<SDKUserMessage>; options: ClaimOptions }) => {
        log.claims.push(claim)
        return Object.assign(run(prompt, claim.cwd), {
          setMcpServers: async (servers: Record<string, unknown>) => {
            log.servers.push(servers)
            return { added: Object.keys(servers), removed: [], errors: {} }
          },
        })
      },
    }
    spare.claimed.catch(() => {})
    return spare as unknown as SpareProcess
  }
}

const until = async (cond: () => boolean, ms = 5000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let db: Db
let tmp: string
let cwd: string
let other: string
beforeEach(() => {
  db = openDb(':memory:')
  tmp = mkdtempSync(join(tmpdir(), 'ramu-helpers-'))
  cwd = realpathSync(tmp)
  other = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-helpers-other-')))
  // The repository declares a server of its own, which threads get and helpers do not.
  writeFileSync(join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { repo: { command: 'repo-server' } } }))
  // The person already allowed it, so no thread waits on that card here.
  db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(
    `project-extensions:v1:${extensionsKey(projectExtensions(cwd))}`,
    '1',
  )
  db.exec(
    `INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');`,
  )
  for (const id of ['main', 'h1', 'h2', 'h3'])
    db.exec(
      `INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('${id}', 'p', '${id}', 'current', 'idle', 0)`,
    )
  for (const id of ['h1', 'h2', 'h3']) {
    markHelper(db, id)
    markReadOnly(db, id)
  }
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
  rmSync(other, { recursive: true, force: true })
})

function service(calls: Options[], prefs: Partial<AppPreferences> = {}) {
  const svc = new AgentService(db, () => {}, fakeQuery(calls), fakeCodex)
  svc.preferences = () => ({ ...DEFAULT_APP_PREFERENCES, ...prefs })
  svc.toolConnection = () => ({
    url: 'http://127.0.0.1:9/mcp',
    token: 't',
    mcpConfigDirs: [cwd],
    externalUrl: 'http://127.0.0.1:9/mcp/external',
    sharingProjectId: 'p',
  })
  return svc
}
const scope = (folder = cwd) => ({ cwd: folder, additionalDirs: [], covers: [folder] })
const settings = { ...DEFAULT_AGENT_SETTINGS, model: 'sonnet', access: 'edits' as const }

describe('helper launch', () => {
  it("connects only Ramu's own server and opens with the same fixed prompt every time", async () => {
    const calls: Options[] = []
    const svc = service(calls)
    // The person's rules differ between helpers; they come after the fixed opening.
    svc.rulesInstructions = (session) => (session.taskId === 'h2' ? 'Always answer in French.' : undefined)
    const thread = svc.start('main', scope(), 'Build it', settings)
    await until(() => svc.get(thread.id).state === 'idle')
    const first = svc.start('h1', scope(), 'Review it', settings)
    await until(() => svc.get(first.id).state === 'idle')
    const second = svc.start('h2', scope(), 'Review it again', settings)
    await until(() => svc.get(second.id).state === 'idle')
    const [main, one, two] = calls
    // A thread keeps every server and the full preset prompt.
    expect(Object.keys(main!.mcpServers!)).toEqual(expect.arrayContaining(['ramu', 'repo', EXTERNAL_MCP_SERVER]))
    expect(main!.systemPrompt).toMatchObject({ type: 'preset', preset: 'claude_code' })
    for (const helper of [one!, two!]) {
      expect(Object.keys(helper.mcpServers!)).toEqual(['ramu'])
      expect(helper.strictMcpConfig).toBe(true)
      expect(helper.plugins).toBeUndefined()
    }
    expect(one!.systemPrompt).toEqual([HELPER_PROMPT, SYSTEM_PROMPT_DYNAMIC_BOUNDARY, expect.any(String)])
    const prompts = [one!.systemPrompt, two!.systemPrompt] as string[][]
    expect(prompts[0]![0]).toBe(prompts[1]![0])
    expect(prompts[1]!.at(-1)).toContain('Always answer in French.')
    expect(prompts[0]!.join('')).not.toContain('French')
    svc.stopAll()
  })

  it('gives a helper on another runtime no repository, shared or connector servers', () => {
    const connection = { url: 'http://127.0.0.1:9/mcp', token: 't', mcpConfigDirs: [cwd] }
    expect(sessionMcpServers(scope(), connection, 'codex').map((server) => server.name)).toContain('repo')
    expect(sessionMcpServers(scope(), { ...connection, helper: true }, 'codex')).toEqual([])
  })
})

describe('warm helper', () => {
  const log = () => ({ parked: [] as Options[], claims: [] as ClaimOptions[], servers: [] as unknown[], closed: 0 })

  it('hands the parked process to the next matching helper, once, and parks another', async () => {
    const calls: Options[] = []
    const svc = service(calls)
    const spares = log()
    svc.prewarm = fakePrewarm(spares)
    const first = svc.start('h1', scope(), 'Review it', settings)
    await until(() => svc.get(first.id).state === 'idle' && spares.parked.length === 1)
    // The spare starts with the fixed prompt only, no server and no session's folder.
    expect(spares.parked[0]!.systemPrompt).toEqual([HELPER_PROMPT, SYSTEM_PROMPT_DYNAMIC_BOUNDARY])
    expect(spares.parked[0]!.mcpServers).toBeUndefined()
    expect(spares.parked[0]!.cwd).toBeUndefined()

    const second = svc.start('h2', scope(), 'Second look', settings)
    await until(() => svc.get(second.id).state === 'idle')
    // It ran in the spare: no cold start, the helper's folder and model claimed, Ramu's server added before the request.
    expect(calls).toHaveLength(1)
    expect(spares.claims).toEqual([expect.objectContaining({ cwd, model: 'sonnet', permissionMode: 'acceptEdits' })])
    expect(spares.servers).toEqual([{ ramu: expect.objectContaining({ url: 'http://127.0.0.1:9/mcp' }) }])
    expect(svc.events(second.id).some((event) => event.kind === 'text' && event.text.includes('Second look'))).toBe(
      true,
    )
    // Another is parked for the next helper.
    await until(() => spares.parked.length === 2)

    // A helper in another folder never takes it, and starts cold.
    const elsewhere = svc.start('h3', scope(other), 'Look here', settings)
    await until(() => svc.get(elsewhere.id).state === 'idle')
    expect(calls).toHaveLength(2)
    expect(spares.claims).toHaveLength(1)
    svc.stopAll()
    expect(spares.closed).toBeGreaterThan(0)
  })

  it('starts cold when the spare refuses the claim', async () => {
    const calls: Options[] = []
    const svc = service(calls)
    const spares = { ...log(), refuse: true }
    svc.prewarm = fakePrewarm(spares)
    const first = svc.start('h1', scope(), 'Review it', settings)
    await until(() => svc.get(first.id).state === 'idle' && spares.parked.length === 1)
    const second = svc.start('h2', scope(), 'Second look', settings)
    await until(() => svc.get(second.id).state === 'idle' && calls.length === 2)
    expect(spares.claims).toHaveLength(1)
    expect(svc.events(second.id).some((event) => event.kind === 'text' && event.text.includes('Second look'))).toBe(
      true,
    )
    svc.stopAll()
  })

  it('parks nothing for threads, or with the setting off', async () => {
    const calls: Options[] = []
    const spares = log()
    const svc = service(calls, { warmHelpers: false })
    svc.prewarm = fakePrewarm(spares)
    const helper = svc.start('h1', scope(), 'Review it', settings)
    await until(() => svc.get(helper.id).state === 'idle')
    svc.preferences = () => DEFAULT_APP_PREFERENCES
    const thread = svc.start('main', scope(), 'Build it', settings)
    await until(() => svc.get(thread.id).state === 'idle')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(spares.parked).toEqual([])
    svc.stopAll()
  })
})
