import { client, methods, type SessionNotification } from '@agentclientprotocol/sdk'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { AgentEvent } from '@ramu/shared/types'
import { describe, expect, it } from 'vitest'
import { ramuAcpAgent } from '../src/cli/acp'
import { printArgs } from '../src/cli/main'
import { ramuMcpServer } from '../src/cli/mcp'
import { print, type PrintOptions } from '../src/cli/print'
import type { RunHost, ThreadInfo } from '../src/cli/turn'

type Script = (emit: (event: AgentEvent) => void, set: (info: Partial<ThreadInfo>) => void) => void

/** The service as the clients see it: each message sent runs the next script against one thread. */
function fakeHost(...scripts: Script[]) {
  const calls: { method: string; args: unknown[] }[] = []
  const listeners = new Set<(channel: string, payload: unknown) => void>()
  const history: AgentEvent[] = []
  const answers: ((allow: boolean) => void)[] = []
  let info: ThreadInfo = { threadId: 't1', title: 'Fix it', project: 'api', state: 'not started' }
  let session: string | null = null
  const run = () =>
    queueMicrotask(() =>
      scripts.shift()?.(
        (event) => {
          history.push(event)
          for (const listener of listeners) listener('agent:event', { sessionId: 's1', event })
        },
        (next) => (info = { ...info, ...next }),
      ),
    )
  const host: RunHost = {
    subscribe: (receive) => {
      listeners.add(receive)
      return () => listeners.delete(receive)
    },
    call: async <T>(method: string, args: unknown[] = []) => {
      calls.push({ method, args })
      const request = args[0] as { session?: string; allow?: boolean }
      let value: unknown
      if (method === 'terminalThreads.start' || method === 'terminalThreads.continue') {
        session = request.session ?? session
        info = { ...info, state: 'running', sessionId: 's1', access: 'edits' }
        value = { taskId: 't1', title: 'Fix it', threadId: 't1', sessionId: 's1' }
        run()
      } else if (method === 'terminalThreads.get') value = info
      else if (method === 'terminalThreads.session') value = session === args[0] ? 't1' : null
      else if (method === 'terminalThreads.latest') value = null
      else if (method === 'terminalThreads.answer') answers.shift()?.(Boolean(request.allow))
      else if (method === 'agent.events') value = history
      else if (method === 'agent.interrupt') info = { ...info, state: 'interrupted' }
      return value as T
    },
  }
  const called = (method: string) => calls.filter((call) => call.method === method).map((call) => call.args[0])
  return { host, called, onAnswer: (answer: (allow: boolean) => void) => answers.push(answer) }
}

const done = (emit: Parameters<Script>[0], set: Parameters<Script>[1]) => {
  emit({ kind: 'result', isError: false, text: '', costUsd: 0.5 })
  set({ state: 'completed' })
}
const reply: Script = (emit, set) => {
  emit({ kind: 'text', text: 'Fixed', messageId: 'm1' })
  emit({ kind: 'text', text: 'Fixed the test.', messageId: 'm1' })
  done(emit, set)
}
const asks: Extract<AgentEvent, { kind: 'permission-request' }> = {
  kind: 'permission-request',
  requestId: 'r1',
  toolName: 'Bash',
  title: 'Run rm -rf build',
  detail: 'rm -rf build',
}

const options: PrintOptions = { prompt: 'Fix the test', format: 'text', cwd: '/' }

async function printed(host: RunHost, extra: Partial<PrintOptions> = {}) {
  const out: string[] = []
  const said: string[] = []
  const code = await print(
    host,
    { ...options, ...extra },
    { write: (line) => out.push(line), say: (line) => said.push(line) },
  )
  return { code, out, said }
}

describe('ramu -p', () => {
  it('prints only the answer, starting in this folder without full access', async () => {
    const fake = fakeHost(reply)
    expect(await printed(fake.host)).toMatchObject({ code: 0, out: ['Fixed the test.'], said: [] })
    expect(fake.called('terminalThreads.start')).toEqual([
      expect.objectContaining({ access: 'edits', checkout: 'current', directories: expect.any(Array) }),
    ])
  })

  it('refuses what needs approval, and says so in the JSON result', async () => {
    const fake = fakeHost((emit, set) => {
      fake.onAnswer(() => {
        emit({ kind: 'request-resolved', requestId: 'r1', outcome: 'denied' })
        reply(emit, set)
      })
      set({ state: 'needs-input' })
      emit(asks)
    })
    const { code, out } = await printed(fake.host, { format: 'json' })
    expect(code).toBe(0)
    expect(JSON.parse(out[0]!)).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'Fixed the test.',
      session_id: 't1',
      total_cost_usd: 0.5,
      permission_denials: [{ tool_name: 'Bash', title: 'Run rm -rf build' }],
    })
    expect(fake.called('terminalThreads.answer')).toEqual([expect.objectContaining({ allow: false })])
  })

  it('streams one assistant line per reply between the tool calls', async () => {
    const fake = fakeHost((emit, set) => {
      emit({ kind: 'text', text: 'Looking', messageId: 'm0' })
      emit({ kind: 'tool-use', toolUseId: 'u1', name: 'Read', summary: 'a.ts' })
      emit({ kind: 'tool-result', toolUseId: 'u1', isError: false, summary: 'read' })
      reply(emit, set)
    })
    const { out } = await printed(fake.host, { format: 'stream-json' })
    expect(out.map((line) => JSON.parse(line).type)).toEqual([
      'system',
      'assistant',
      'assistant',
      'user',
      'assistant',
      'result',
    ])
  })

  it('leaves a question for the person and exits 3', async () => {
    const fake = fakeHost((emit, set) => {
      emit({
        kind: 'question',
        requestId: 'q1',
        questions: [{ question: 'Which database?', header: 'DB', multiSelect: false, options: [] }],
      })
      set({ state: 'needs-input' })
    })
    const { code, said } = await printed(fake.host)
    expect(code).toBe(3)
    expect(said.join('\n')).toMatch(/ramu -p -r t1[\s\S]*Which database\?/)
  })

  it('fails when there is no thread to continue', async () => {
    const { code, said } = await printed(fakeHost().host, { continue: true })
    expect(code).toBe(1)
    expect(said[0]).toMatch(/nothing to continue/)
  })

  it('is a mode that may follow its options, and never a word of another command', () => {
    expect(printArgs(['--model', 'opus', '-p', 'hi'])).toEqual(['--model', 'opus', 'hi'])
    expect(printArgs(['thread', 'start', '-p'])).toBeNull()
    expect(printArgs(['--', '-p'])).toBeNull()
  })
})

describe('ramu mcp serve', () => {
  const connect = async (host: RunHost) => {
    const server = ramuMcpServer(host, { limit: 'edits', cwd: '/' })
    const [near, far] = InMemoryTransport.createLinkedPair()
    const agent = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(far), agent.connect(near)])
    return async (name: string, args: Record<string, unknown> = {}) => {
      const result = await agent.callTool({ name, arguments: args })
      const [content] = result.content as { text: string }[]
      return { isError: result.isError ?? false, text: content!.text }
    }
  }

  it('starts a thread and reads its reply, never above the access the person gave the server', async () => {
    const fake = fakeHost(reply)
    const call = await connect(fake.host)
    expect(await call('start_thread', { prompt: 'Fix', access: 'full' })).toMatchObject({ isError: true })
    expect(fake.called('terminalThreads.start')).toEqual([])
    expect(JSON.parse((await call('start_thread', { prompt: 'Fix' })).text)).toMatchObject({ threadId: 't1' })
    expect(fake.called('terminalThreads.start')).toEqual([expect.objectContaining({ access: 'edits' })])
    await call('send_message', { threadId: 't1', message: 'Also lint' })
    expect(JSON.parse((await call('get_thread', { threadId: 't1' })).text)).toMatchObject({ threadId: 't1' })
  })
})

describe('ramu acp', () => {
  const drive = async (
    host: RunHost,
    permit: 'allow' | 'reject',
    work: (
      agent: Parameters<Parameters<ReturnType<typeof client>['connectWith']>[1]>[0],
      updates: SessionNotification['update'][],
    ) => Promise<void>,
  ) => {
    const updates: SessionNotification['update'][] = []
    await client({ name: 'editor' })
      .onRequest(methods.client.session.requestPermission, () => ({
        outcome: { outcome: 'selected', optionId: permit },
      }))
      .onNotification(methods.client.session.update, ({ params }) => void updates.push(params.update))
      .connectWith(ramuAcpAgent(host, { access: 'edits', checkMs: 5 }), (agent) => work(agent, updates))
  }
  const ask = (text: string) => [{ type: 'text' as const, text }]

  it('runs a prompt with streaming, asks the editor for approval, and continues the same thread', async () => {
    const fake = fakeHost((emit, set) => {
      fake.onAnswer((allow) => {
        expect(allow).toBe(true)
        emit({ kind: 'request-resolved', requestId: 'r1', outcome: 'allowed' })
        reply(emit, set)
      })
      set({ state: 'needs-input' })
      emit(asks)
    }, reply)
    await drive(fake.host, 'allow', async (agent, updates) => {
      await agent.request(methods.agent.initialize, { protocolVersion: 1 })
      const { sessionId } = await agent.request(methods.agent.session.new, { cwd: '/', mcpServers: [] })
      expect(await agent.request(methods.agent.session.prompt, { sessionId, prompt: ask('Fix') })).toEqual({
        stopReason: 'end_turn',
      })
      const said = updates.flatMap((update) =>
        update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text' ? [update.content.text] : [],
      )
      expect(said.join('')).toBe('Fixed the test.')
      await agent.request(methods.agent.session.prompt, { sessionId, prompt: ask('Also lint') })
      expect(fake.called('terminalThreads.continue')).toEqual([
        expect.objectContaining({ threadId: 't1', text: 'Also lint', limit: 'edits' }),
      ])
      updates.length = 0
      await agent.request(methods.agent.session.load, { sessionId, cwd: '/', mcpServers: [] })
      expect(updates.some((update) => update.sessionUpdate === 'agent_message_chunk')).toBe(true)
    })
  })

  it('stops the thread when the editor cancels', async () => {
    let working = () => {}
    const started = new Promise<void>((resolve) => (working = resolve))
    const fake = fakeHost(() => working())
    await drive(fake.host, 'reject', async (agent) => {
      await agent.request(methods.agent.initialize, { protocolVersion: 1 })
      const { sessionId } = await agent.request(methods.agent.session.new, { cwd: '/', mcpServers: [] })
      const turn = agent.request(methods.agent.session.prompt, { sessionId, prompt: ask('Fix') })
      await started
      await agent.notify(methods.agent.session.cancel, { sessionId })
      expect(await turn).toEqual({ stopReason: 'cancelled' })
      expect(fake.called('agent.interrupt')).toEqual(['s1'])
    })
  })
})
