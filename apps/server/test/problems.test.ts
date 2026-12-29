import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { problemBrief } from '@ramu/shared/problems'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { ProblemLog, type ProblemReaders } from '../src/background/problems'
import { registerProblemTools } from '../src/background/problemTools'
import { ToolRegistry } from '../src/agent/toolRegistry'

const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
const client = { kind: 'desktop' as const, version: '1.2.3' }
const folders: string[] = []
const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function setup(readers: Partial<ProblemReaders> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-problems-'))
  folders.push(root)
  const logPath = join(root, 'background.log')
  writeFileSync(logPath, Array.from({ length: 700 }, (_, i) => `line ${i}`).join('\n') + `\nauth with ${TOKEN}\n`)
  let now = 1_000
  const options = {
    dir: join(root, 'problems'),
    logPath,
    versions: () => ({ server: '9.9.9', serverBuild: 'build', platform: 'darwin', arch: 'arm64' }),
    threadTitle: (taskId: string) => (taskId === 'thread-1' ? 'Fix login' : undefined),
    now: () => now,
    readers: {
      resources: () => ({ room: { limit: 3, why: 'memory' } }),
      disk: () => ({ ramu: '2 GB' }),
      thread: (taskId: string) => ({ taskId, state: 'running', lastTurn: [{ text: `token ${TOKEN}` }] }),
      runningThreads: () => [{ threadId: 'thread-1' }],
      queuedCommands: () => ({ waiting: [] }),
      ...readers,
    },
  }
  return { log: new ProblemLog(options), options, root, tick: (ms: number) => (now += ms) }
}

describe('ProblemLog', () => {
  it('keeps a report with its diagnostics and finds it again after a restart', async () => {
    const { log, options } = setup()
    log.noteError(new Error(`failed with ${TOKEN}`))
    const entry = await log.report({
      note: `Stuck after ${TOKEN}`,
      category: 'stuck-thread',
      threadId: 'thread-1',
      screenshot: { data: Buffer.from('picture').toString('base64'), type: 'image/png' },
      client,
    })
    expect(entry).toMatchObject({
      category: 'stuck-thread',
      status: 'open',
      threadTitle: 'Fix login',
      screenshot: true,
    })
    expect(entry.note).not.toContain(TOKEN)

    const again = new ProblemLog(options)
    expect(again.list().map((item) => item.id)).toEqual([entry.id])
    const problem = again.read(entry.id)
    const d = problem.diagnostics
    expect(d.versions).toMatchObject({ server: '9.9.9', client })
    expect(d.log).toHaveLength(500)
    expect(d.log.at(-1)).toContain('auth with')
    expect(d.errors).toHaveLength(1)
    expect(d.thread).toMatchObject({ taskId: 'thread-1', state: 'running' })
    expect(d.resources).toEqual({ room: { limit: 3, why: 'memory' } })
    expect(JSON.stringify(problem)).not.toContain(TOKEN)
    expect(again.screenshot(entry.id)).toEqual({ data: Buffer.from('picture').toString('base64'), type: 'image/png' })
  })

  it('keeps the rest of the diagnostics when one reader fails', async () => {
    const { log } = setup({
      disk: () => {
        throw new Error('disk measurement failed')
      },
    })
    const entry = await log.report({ note: 'Disk grew', category: 'disk', client })
    const d = log.read(entry.id).diagnostics
    expect(d.disk).toEqual({ error: 'disk measurement failed' })
    expect(d.resources).toBeDefined()
    expect(d.thread).toBeUndefined()
  })

  it('keeps the reporting phone’s outbox, so a message that never went out can be traced from the host', async () => {
    const { log } = setup()
    const outbox = [
      { id: 'a', chatId: 'host:t1', kind: 'message' as const, state: 'refused', mode: 'queue', visible: true },
      { id: 'b', chatId: 'host:t1', kind: 'message' as const, state: 'waiting', mode: 'queue', visible: false },
    ]
    const entry = await log.report({ note: 'Messages stuck', category: 'stuck-thread', client, outbox })
    const problem = log.read(entry.id)
    expect(problem.diagnostics.outbox).toEqual(outbox)
    expect(problemBrief(problem)).toContain('## Phone outbox')
  })

  it('keeps how long the reporting phone’s screens took to open', async () => {
    const { log } = setup()
    const openings = [{ screen: 'chat/[id]/index', at: 1, slide: 60, settled: 410, shown: 280, held: 31, items: 4750 }]
    const entry = await log.report({ note: 'Opening is slow', category: 'other', client, openings })
    const problem = log.read(entry.id)
    expect(problem.diagnostics.openings).toEqual(openings)
    expect(problemBrief(problem)).toContain('## Phone screen openings')
  })

  it('counts a repeated crash on one entry, and a crash after its fix as a new one', () => {
    const { log, tick } = setup()
    const stack = 'TypeError: x is undefined\n    at open (/app/dist/main.js:10:2)'
    const first = log.crash('renderer', 'TypeError: x is undefined', stack, client)
    tick(5_000)
    const second = log.crash('renderer', 'TypeError: x is undefined', stack.replace(':10:2', ':11:4'), client)
    expect(second.id).toBe(first.id)
    expect(second).toMatchObject({ count: 2, lastAt: 6_000, at: 1_000, category: 'crash' })
    expect(log.list()).toHaveLength(1)

    log.setStatus(first.id, 'fixed', 'abc1234')
    expect(log.list()[0]).toMatchObject({ status: 'fixed', fixedIn: 'abc1234', fixedAt: 6_000 })
    const regression = log.crash('renderer', 'TypeError: x is undefined', stack, client)
    expect(regression.id).not.toBe(first.id)
    expect(log.list()).toHaveLength(2)
    expect(log.read(regression.id).diagnostics.stack).toContain('at open')
  })

  it('records the service’s own crash without throwing', () => {
    const { log } = setup()
    log.serviceCrash(new RangeError(`too deep with ${TOKEN}`))
    log.serviceCrash('not an error')
    const [entry] = log.list().filter((item) => item.note.includes('RangeError'))
    expect(entry).toMatchObject({ source: 'server', category: 'crash' })
    expect(JSON.stringify(log.read(entry!.id))).not.toContain(TOKEN)
  })

  it('reopens a fixed problem without its fix', () => {
    const { log } = setup()
    const entry = log.crash('phone', 'Error: x', '    at a (b.js:1:1)')
    log.setStatus(entry.id, 'fixed', 'https://example.com/commit/1')
    expect(log.setStatus(entry.id, 'open')).not.toHaveProperty('fixedIn')
  })

  it('keeps at most 300 entries, dropping fixed ones and their files first', () => {
    const { log, options, tick } = setup()
    const fixed = log.crash('phone', 'Error: fixed', '    at fixed (a.js:1:1)')
    log.setStatus(fixed.id, 'fixed')
    for (let i = 0; i < 300; i++) {
      tick(1)
      log.crash('phone', `Error: ${'x'.repeat(i + 1)}`, `    at f${'x'.repeat(i + 1)} (a.js:1:1)`)
    }
    expect(log.list()).toHaveLength(300)
    expect(log.list().some((item) => item.id === fixed.id)).toBe(false)
    expect(readdirSync(options.dir).some((name) => name.startsWith(fixed.id))).toBe(false)
  })

  describe('clearing', () => {
    const screenshot = { data: Buffer.from('picture').toString('base64'), type: 'image/png' as const }
    const three = async () => {
      const made = setup()
      const ids: string[] = []
      for (const note of ['one', 'two', 'three']) {
        made.tick(1)
        ids.push((await made.log.report({ note, category: 'other', screenshot, client })).id)
      }
      return { ...made, ids, files: () => readdirSync(made.options.dir).filter((name) => name !== 'index.jsonl') }
    }

    it('removes one with its diagnostics and screenshot, for good', async () => {
      const { log, options, ids, files } = await three()
      expect(log.remove([ids[1]!]).map((entry) => entry.note)).toEqual(['three', 'one'])
      expect(files()).toHaveLength(4)
      expect(files().some((name) => name.startsWith(ids[1]!))).toBe(false)
      expect(new ProblemLog(options).list().map((entry) => entry.id)).toEqual([ids[2], ids[0]])
      expect(() => log.read(ids[1]!)).toThrow('no problem')
    })

    it('keeps what was added since the person looked, and minds nothing already gone', async () => {
      const { log, ids, files } = await three()
      log.setStatus(ids[0]!, 'fixed')
      expect(log.remove([ids[0]!]).every((entry) => entry.status === 'open')).toBe(true)
      expect(log.remove(ids.slice(0, 2)).map((entry) => entry.id)).toEqual([ids[2]])
      expect(log.remove(ids)).toEqual([])
      expect(files()).toEqual([])
    })

    it('adds a removed crash as a new problem when it happens again', () => {
      const { log } = setup()
      const first = log.crash('server', 'Error: broke', 'Error: broke\n at run (a.js:1:1)')
      log.crash('server', 'Error: broke', 'Error: broke\n at run (a.js:1:1)')
      log.remove([first.id])
      const again = log.crash('server', 'Error: broke', 'Error: broke\n at run (a.js:1:1)')
      expect(again.id).not.toBe(first.id)
      expect(again.count).toBe(1)
    })

    it('is refused to a view-only device', () => {
      expect(viewerMayInvoke('problems.remove')).toBe(false)
    })
  })

  it('refuses an id that is not one of its entries', () => {
    const { log } = setup()
    expect(() => log.read('../../etc/passwd')).toThrow(/no problem/)
  })
})

describe('problem tools', () => {
  async function tools() {
    const { log, tick } = setup()
    const server = new McpServer({ name: 'ramu', version: 'test' })
    const registry = new ToolRegistry(server, true)
    registerProblemTools(registry.server, log)
    registry.expose()
    const mcp = new Client({ name: 'test', version: '1' })
    const [left, right] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(left), mcp.connect(right)])
    cleanup.push(async () => {
      await mcp.close()
      await server.close()
    })
    const call = async (name: string, args = {}) => {
      const reply = await mcp.callTool({ name: 'tool_invoke', arguments: { name, arguments: args } })
      const text = (reply.content as { text: string }[])[0]?.text ?? ''
      return { error: reply.isError === true, text, json: () => JSON.parse(text) as Record<string, unknown> }
    }
    return { log, call, tick }
  }

  it('lists open problems newest first and reads one in full', async () => {
    const { log, call, tick } = await tools()
    const older = await log.report({ note: 'Prompt in Full access', category: 'unexpected-prompt', client })
    tick(1000)
    const newer = await log.report({ note: 'Limit said 2', category: 'wrong-limit', threadId: 'thread-1', client })
    tick(1000)
    const fixed = await log.report({ note: 'Old', category: 'other', client })
    log.setStatus(fixed.id, 'fixed', 'abc')

    const listed = (await call('problems_list')).json().problems as { id: string; thread?: string }[]
    expect(listed.map((entry) => entry.id)).toEqual([newer.id, older.id])
    expect(listed[0]!.thread).toBe('Fix login')
    const all = (await call('problems_list', { status: 'all', category: 'other' })).json().problems as unknown[]
    expect(all).toHaveLength(1)

    const read = (await call('problem_read', { id: newer.id })).json()
    expect(read).toMatchObject({ id: newer.id, note: 'Limit said 2' })
    expect(read.brief).toContain('# Ramu problem: Wrong limit')
    expect((read.diagnostics as { resources: unknown }).resources).toEqual({ room: { limit: 3, why: 'memory' } })
  })

  it('says when a problem does not exist', async () => {
    const { call } = await tools()
    const read = await call('problem_read', { id: '00000000-0000-4000-8000-000000000000' })
    expect(read.error).toBe(true)
    expect(read.text).toContain('problems_list')
  })
})
