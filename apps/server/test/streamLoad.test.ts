import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { createInterface } from 'node:readline'
import { Session } from 'node:inspector/promises'
import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { build } from 'vite'
import type { Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { ReadPool } from '../src/agent/readPool'
import { spawnProvider, type ProviderChild } from '../src/agent/spawnWorker'
import { openDb } from '../src/db'
import { eventMessages, writeEvent } from '../src/remote/eventStream'
import { serveSockets, type EventSink } from '../src/remote/socket'
import { STREAMING_KINDS } from '@ramu/shared/pushChannels'

// Provider CLIs streaming into the host while clients watch and call, each CLI and the clients in processes of their
// own, as on a real host. Every CLI is a child writing Claude Code's stream-json (token deltas, replies, tool calls and
// their output, some of it large) on a schedule, and records how long each write to its stdout waited for the host to
// read it. Reports the host's loop delay, each CLI's events/s and stdout stalls, the time from a CLI writing a tool's
// output to a client receiving it, and call round trips. Opt in with
// `RAMU_STREAM_LOAD=1 pnpm --filter @ramu/server exec vitest run test/streamLoad.test.ts`; STREAM_AGENTS, STREAM_STEPS,
// STREAM_PHONES, STREAM_TOKENS_PER_S, STREAM_HUGE (bytes of the largest tool output) and STREAM_SUBAGENTS=1 (each
// CLI's replies and tools shared with four background sub-agents) change the load.
const AGENTS = Number(process.env.STREAM_AGENTS ?? 10)
const STEPS = Number(process.env.STREAM_STEPS ?? 40)
const PHONES = Number(process.env.STREAM_PHONES ?? 2)
const TOKENS_PER_S = Number(process.env.STREAM_TOKENS_PER_S ?? 400)
const HUGE = Number(process.env.STREAM_HUGE ?? 1_000_000)

/** A provider CLI: one turn of STEPS replies, each streamed token by token, then a tool call and its output. */
const CLI = String.raw`
const steps = +process.env.STEPS, tokensPerS = +process.env.TOKENS_PER_S, huge = +process.env.HUGE, agent = process.env.AGENT
const now = () => performance.timeOrigin + performance.now()
const stalls = []
let events = 0, waitedForDrain = 0
const out = (message) => {
  events++
  const started = performance.now()
  const ok = process.stdout.write(JSON.stringify(message) + '\n', () => stalls.push(performance.now() - started))
  if (ok) return
  // A CLI that writes synchronously (Codex, Claude Code on Linux) stops here until the host reads.
  return new Promise((resolve) => process.stdout.once('drain', () => { waitedForDrain += performance.now() - started; resolve() }))
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const line = (i) => 'src/module' + (i % 97) + '/file.ts:' + i + ':  expect(result).toEqual(expected) // passed in 3 ms\n'
const output = (size, i) => {
  let text = '@stamp ' + now() + '\n'
  for (let n = 0; text.length < size; n++) text += line(i * 1000 + n)
  return text
}
const started = performance.now()
let due = started
const pace = async (ms) => {
  due += ms
  const wait = due - performance.now()
  if (wait > 1) await sleep(wait)
}
;(async () => {
  const session = 'bench-' + agent
  // With SUBAGENTS, four background sub-agents start first and write every other reply and tool call.
  const helpers = process.env.SUBAGENTS === '1' ? 4 : 0
  for (let n = 0; n < helpers; n++) {
    const call = 'call_' + agent + '_' + n
    await out({ type: 'assistant', parent_tool_use_id: null, session_id: session, uuid: call + 'a', message: { id: call, model: 'bench', content: [{ type: 'tool_use', id: call, name: 'Agent', input: { description: 'Review package ' + n, prompt: 'Look through package ' + n, subagent_type: 'Explore', run_in_background: true } }] } })
    await out({ type: 'system', subtype: 'task_started', session_id: session, uuid: call + 't', task_id: 'task_' + agent + '_' + n, tool_use_id: call, description: 'Review package ' + n, subagent_type: 'Explore', task_type: 'local_agent', is_backgrounded: true, prompt: 'Look through package ' + n + '. '.repeat(400) })
  }
  for (let step = 0; step < steps; step++) {
    const id = 'msg_' + agent + '_' + step
    const parent = helpers && step % 2 ? 'call_' + agent + '_' + ((step >> 1) % helpers) : null
    if (parent) await out({ type: 'system', subtype: 'task_progress', session_id: session, uuid: id + 'p', task_id: 'task_' + agent + '_' + ((step >> 1) % helpers), summary: 'Reading module ' + step, usage: { total_tokens: step * 100, tool_uses: step, duration_ms: step * 1000 } })
    await out({ type: 'stream_event', parent_tool_use_id: parent, session_id: session, uuid: id + 's', event: { type: 'message_start', message: { id } } })
    await out({ type: 'stream_event', parent_tool_use_id: parent, session_id: session, uuid: id + 'b', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
    let text = ''
    for (let token = 0; token < 120; token++) {
      const piece = token % 30 === 29 ? '.\n\n' : (token % 7 ? 'word ' : 'the ')
      text += piece
      await out({ type: 'stream_event', parent_tool_use_id: parent, session_id: session, uuid: id + 'd' + token, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } } })
      await pace(1000 / tokensPerS)
    }
    await out({ type: 'stream_event', parent_tool_use_id: parent, session_id: session, uuid: id + 'e', event: { type: 'message_stop' } })
    const tool = 'toolu_' + agent + '_' + step
    await out({ type: 'assistant', parent_tool_use_id: parent, session_id: session, uuid: id + 'a', message: { id, model: 'bench', content: [{ type: 'text', text }, { type: 'tool_use', id: tool, name: 'Bash', input: { command: 'pnpm test --filter module' + step } }] } })
    await pace(20)
    const size = step % 20 === 19 ? huge : step % 4 === 3 ? 60000 : 4000
    await out({ type: 'user', parent_tool_use_id: parent, session_id: session, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tool, content: output(size, step) }] } })
  }
  await out({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.01, usage: { input_tokens: 1000, output_tokens: 500 } })
  stalls.sort((a, b) => a - b)
  const at = (p) => stalls[Math.min(stalls.length - 1, Math.floor(stalls.length * p))] ?? 0
  const elapsed = performance.now() - started
  await out({ type: 'bench_stats', agent, events, elapsed, behind: performance.now() - due, waitedForDrain, p50: at(0.5), p99: at(0.99), max: stalls.at(-1) ?? 0 })
})()
`

/** A client in its own process: the desktop takes every event, a phone one thread in full and the rest in brief. */
const CLIENT = String.raw`
const WebSocket = require(process.env.WS)
const ws = new WebSocket(process.env.URL, { headers: { authorization: 'Bearer bench' } })
const now = () => performance.timeOrigin + performance.now()
const latency = [], calls = { ping: [], changes: [] }
const sent = new Map()
let frames = 0, bytes = 0, next = 1
ws.on('message', (data) => {
  const text = data.toString()
  frames++
  bytes += text.length
  const at = text.indexOf('@stamp ')
  if (at >= 0) latency.push(now() - Number(text.slice(at + 7, text.indexOf('\\', at))))
  if (text.startsWith('{"t":"result"') || text.startsWith('{"t":"error"')) {
    const id = Number(/"id":(\d+)/.exec(text)?.[1])
    const call = sent.get(id)
    if (call) { sent.delete(id); calls[call.method].push(performance.now() - call.at) }
  }
})
ws.on('open', () => {
  if (process.env.ROLE === 'phone')
    ws.send(JSON.stringify({ t: 'subscribe', id: next++, channels: ['agent:event'], keys: { 'agent:event': [process.env.SESSION] }, skip: { 'agent:event': JSON.parse(process.env.SKIP) } }))
  setInterval(() => {
    for (const method of ['ping', 'changes']) {
      const id = next++
      sent.set(id, { method, at: performance.now() })
      ws.send(JSON.stringify({ t: 'invoke', id, method, args: [] }))
    }
  }, 100)
})
const pct = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0 }
const summary = (list) => ({ n: list.length, p50: pct(list, 0.5), p99: pct(list, 0.99), max: list.length ? Math.max(...list) : 0 })
process.stdin.on('data', () => {
  process.stdout.write(JSON.stringify({ role: process.env.ROLE, frames, bytes, latency: summary(latency), ping: summary(calls.ping), changes: summary(calls.changes) }) + '\n', () => process.exit(0))
})
`

type CliStats = {
  agent: string
  events: number
  elapsed: number
  behind: number
  waitedForDrain: number
  p50: number
  p99: number
  max: number
}
type ClientStats = {
  role: string
  frames: number
  bytes: number
  latency: Summary
  ping: Summary
  changes: Summary
}
type Summary = { n: number; p50: number; p99: number; max: number }

async function load(): Promise<void> {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-stream-load-')))
  process.env.RAMU_USER_DATA = tmp
  const built = join(tmp, 'worker')
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      ssr: resolve(__dirname, '../src/agent/readWorker.ts'),
      target: 'node24',
      outDir: built,
      rollupOptions: { output: { format: 'es', entryFileNames: 'worker.mjs' } },
    },
    ssr: { noExternal: [/^@ramu\//] },
  })
  const path = join(tmp, 'ramu.db')
  const db = openDb(path)
  db.exec(
    `INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${tmp}');`,
  )
  for (let i = 0; i < AGENTS; i++)
    db.prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'p', 'T', 'current', 'idle', 0)",
    ).run(`t${i}`)

  // Commits as the batch writer makes them, timed: a checkpoint runs inside the commit that fills the log.
  const commits: number[] = []
  const exec = db.exec.bind(db)
  db.exec = (sql) => {
    const started = performance.now()
    exec(sql)
    if (streaming && sql === 'COMMIT') commits.push(performance.now() - started)
  }
  const clis: CliStats[] = []
  const children = new Set<ProviderChild>()
  let streaming = false
  const benchQuery: QueryFn = ({ prompt, options }) => {
    async function* run(): AsyncGenerator<SDKMessage, void> {
      yield { type: 'system', subtype: 'init', session_id: 'bench', model: 'bench', cwd: options.cwd } as never
      for await (const message of prompt as AsyncIterable<SDKUserMessage>) {
        const text = typeof message.message.content === 'string' ? message.message.content : ''
        if (!text.startsWith('stream ')) {
          yield { type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 } as never
          continue
        }
        // Started as `claudeSpawn` starts Claude Code for the SDK.
        const child = spawnProvider(process.execPath, ['-e', CLI], {
          stderr: false,
          env: {
            ...process.env,
            AGENT: text.slice(7),
            STEPS: String(STEPS),
            TOKENS_PER_S: String(TOKENS_PER_S),
            HUGE: String(HUGE),
            SUBAGENTS: process.env.STREAM_SUBAGENTS ?? '',
          },
        })
        children.add(child)
        // As the Claude Agent SDK reads its CLI: a line at a time, parsed on the host's thread.
        for await (const line of createInterface({ input: child.stdout })) {
          const parsed = JSON.parse(line) as SDKMessage | (CliStats & { type: 'bench_stats' })
          if (parsed.type === 'bench_stats') clis.push(parsed as CliStats)
          else yield parsed as SDKMessage
        }
        children.delete(child)
      }
    }
    return Object.assign(run(), {
      interrupt: async () => undefined,
      mcpServerStatus: async () => [],
      backgroundTasks: async () => true,
      getContextUsage: async () => ({ totalTokens: 12_000, maxTokens: 200_000, percentage: 0 }),
      stopTask: async () => undefined,
    }) as unknown as Query
  }

  // The host's fan-out as `index.ts` sends it, with the reads its per-event observers make.
  const sinks = new Set<EventSink>()
  let dropped = 0
  const fellBehind: string[] = []
  const svc: AgentService = new AgentService(
    db,
    (sessionId, event, seq, revision) => {
      const { message, later } = eventMessages('agent:event', { sessionId, event, seq, revision })
      for (const sink of sinks) {
        if (sink.writableLength > 8 * 1024 * 1024) {
          dropped++
          sink.destroy()
          sinks.delete(sink)
        } else writeEvent(sink, message, later)
      }
      queueMicrotask(() => {
        try {
          svc.get(sessionId)
          if (event.kind === 'state') svc.getGoal(sessionId)
        } catch {}
      })
    },
    benchQuery,
  )
  const reads = new ReadPool(path, { script: join(built, 'worker.mjs') })
  svc.useReadPool(reads)

  const ids: string[] = []
  for (let i = 0; i < AGENTS; i++)
    ids.push(svc.start(`t${i}`, { cwd: tmp, additionalDirs: [], covers: [tmp] }, 'hello', DEFAULT_AGENT_SETTINGS).id)
  while (ids.some((id) => svc.get(id).state !== 'idle')) await new Promise((r) => setTimeout(r, 20))

  const server = createServer((_req, res) => res.writeHead(404).end())
  const sockets = serveSockets(
    server,
    {
      accept: async () => ({ id: 'bench', name: 'Bench', role: 'owner' }) as never,
      invoke: async (_device, request) => {
        if (request.method === 'ping') return { ok: true, value: null }
        if (!streaming) return { ok: true, value: null }
        // A phone opening the first thread reads its latest page, as `agent.changes` does.
        const { read } = await svc.readAside({
          kind: 'changes',
          sessionId: ids[0]!,
          cursor: 0,
          knownLastSeq: 0,
          paged: true,
          snapshotAfter: 0,
          later: true,
        })
        return { ok: true, value: read.events.length }
      },
      epoch: 'bench',
      attach: (sink) => sinks.add(sink),
      detach: (sink) => sinks.delete(sink),
    },
    { log: (message) => void (message.includes(' fell ') && fellBehind.push(message)) },
  )
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/socket?catchup=1`
  const ws = createRequire(import.meta.url).resolve('ws')
  const clients = [{ role: 'desktop' }, ...Array.from({ length: PHONES }, () => ({ role: 'phone' }))].map(({ role }) =>
    spawn(process.execPath, ['-e', CLIENT], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, WS: ws, URL: url, ROLE: role, SESSION: ids[0]!, SKIP: JSON.stringify(STREAMING_KINDS) },
    }),
  )
  await new Promise((r) => setTimeout(r, 500))

  // STREAM_PROFILE=<file> saves a CPU profile of the host's thread while the CLIs stream.
  const profiler = process.env.STREAM_PROFILE ? new Session() : null
  profiler?.connect()
  await profiler?.post('Profiler.enable')
  await profiler?.post('Profiler.start')
  const delay = monitorEventLoopDelay({ resolution: 1 })
  delay.enable()
  const elu = performance.eventLoopUtilization()
  const cpu = process.threadCpuUsage()
  const started = performance.now()
  streaming = true
  for (let i = 0; i < AGENTS; i++) void svc.submit(ids[i]!, `stream ${i}`, 'queue')
  while (clis.length < AGENTS) await new Promise((r) => setTimeout(r, 50))
  while (ids.some((id) => svc.get(id).state !== 'idle')) await new Promise((r) => setTimeout(r, 20))
  const elapsed = performance.now() - started
  const busy = performance.eventLoopUtilization(elu).utilization
  const used = process.threadCpuUsage(cpu)
  delay.disable()
  streaming = false
  if (profiler)
    writeFileSync(process.env.STREAM_PROFILE!, JSON.stringify((await profiler.post('Profiler.stop')).profile))
  // Late frames still on their way reach the clients before they report.
  await new Promise((r) => setTimeout(r, 1000))
  const reports = await Promise.all(
    clients.map(
      (client) =>
        new Promise<ClientStats>((done) => {
          client.stdout!.once('data', (data: Buffer) => done(JSON.parse(data.toString()) as ClientStats))
          client.stdin!.write('stop\n')
        }),
    ),
  )
  const { events, writes } = db
    .prepare(
      'SELECT COUNT(*) AS events, (SELECT SUM(rev) FROM (SELECT MAX(rev) AS rev FROM agent_events GROUP BY session_id)) AS writes FROM agent_events',
    )
    .get() as { events: number; writes: number }
  svc.stopAll()
  await reads.close()
  sockets.close()
  server.closeAllConnections()
  server.close()
  for (const child of children) child.kill()
  db.close()
  rmSync(tmp, { recursive: true, force: true })

  const ms = (n: number) => n.toFixed(1)
  const ns = (n: number) => (n / 1e6).toFixed(1)
  const sum = (list: CliStats[], key: keyof CliStats) => list.reduce((total, cli) => total + Number(cli[key]), 0)
  const worst = (key: keyof CliStats) => Math.max(...clis.map((cli) => Number(cli[key])))
  console.log(
    [
      `${AGENTS} CLIs x ${STEPS} steps at ${TOKENS_PER_S} tokens/s, 1 desktop + ${PHONES} phones, ${elapsed.toFixed(0)} ms, ${events} rows written ${writes} times`,
      `host thread CPU ${((used.user + used.system) / 1000).toFixed(0)} ms`,
      `host loop delay p50 ${ns(delay.percentile(50))} p99 ${ns(delay.percentile(99))} max ${ns(delay.max)} ms, utilization ${(busy * 100).toFixed(0)}%`,
      `clients cut off for falling 8 MB behind: ${dropped}; sent to catch up: ${fellBehind.length} (${fellBehind.map((m) => /fell (\d+) KB/.exec(m)?.[1]).join(', ')} KB)`,
      `commits ${commits.length}, over 5 ms ${commits.filter((t) => t > 5).length}, max ${ms(Math.max(0, ...commits))} ms`,
      `CLI events/s each ${((sum(clis, 'events') / sum(clis, 'elapsed')) * 1000).toFixed(0)}, behind schedule worst ${ms(worst('behind'))} ms, ` +
        `stdout write wait p50 ${ms(sum(clis, 'p50') / clis.length)} p99 worst ${ms(worst('p99'))} max ${ms(worst('max'))} ms, drain waits worst ${ms(worst('waitedForDrain'))} ms`,
      ...reports.map(
        (r) =>
          `${r.role}: ${r.frames} frames ${(r.bytes / 1e6).toFixed(1)} MB; tool output CLI->client p50 ${ms(r.latency.p50)} p99 ${ms(r.latency.p99)} max ${ms(r.latency.max)} ms (${r.latency.n}); ` +
          `ping p50 ${ms(r.ping.p50)} p99 ${ms(r.ping.p99)} max ${ms(r.ping.max)}; changes p50 ${ms(r.changes.p50)} p99 ${ms(r.changes.p99)} max ${ms(r.changes.max)} ms`,
      ),
    ].join('\n'),
  )
}

it.skipIf(!process.env.RAMU_STREAM_LOAD)('provider CLIs streaming while clients watch and call', load, 600_000)
