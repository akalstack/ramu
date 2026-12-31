import { permissionKey } from '../agent/permissionApprovals'
// Test-only stand-in for the Claude Agent SDK, enabled with RAMU_FAKE_AGENT=1. It exercises the
// same event, permission and transcript paths as the real adapter without spending model usage.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { elicitationRequest, elicitationContent } from '../agent/elicitation'
import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { QueryFn } from '../agent'
import type { McpConnection, AgentElicitation, ElicitationAction } from '@ramu/shared/types'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

/** Runs the PreToolUse hooks for a Bash call the way Claude does under bypass: true when one asks for the person. */
async function hookAsks(options: Options, input: Record<string, unknown>): Promise<boolean> {
  for (const matcher of options.hooks?.PreToolUse ?? [])
    if (!matcher.matcher || new RegExp(`^(?:${matcher.matcher})$`).test('Bash'))
      for (const hook of matcher.hooks) {
        const output = await hook(
          { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: input } as never,
          'fake-tool',
          { signal: options.abortController?.signal ?? new AbortController().signal },
        )
        const decision = (output as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput
          ?.permissionDecision
        if (decision === 'ask') return true
      }
  return false
}

async function fakeTools(text: string, connection?: McpConnection): Promise<void> {
  if (
    !connection ||
    (!text.includes('[skill install]') &&
      !text.includes('[routine tool]') &&
      !text.includes('<review-comments>') &&
      !text.includes('[questions') &&
      !text.includes('[advisor') &&
      !text.includes('[goal tool]') &&
      !text.includes('[interactive tool]') &&
      !text.includes('<tool-call>'))
  )
    return
  const client = new Client({ name: 'ramu-smoke', version: '1' })
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(connection.url), {
        requestInit: { headers: { Authorization: `Bearer ${connection.token}` } },
      }),
    )
    const exposed = new Set((await client.listTools()).tools.map((tool) => tool.name))
    const call = async (request: Parameters<Client['callTool']>[0]) => {
      if (exposed.has(request.name)) return client.callTool(request)
      const found = await client.callTool({ name: 'tool_search', arguments: { query: request.name, limit: 5 } })
      const block = found.content as { type: string; text?: string }[]
      if (!block.some((item) => item.text?.includes(request.name)))
        throw new Error(`Ramu tool not discovered: ${request.name}`)
      return client.callTool({
        name: 'tool_invoke',
        arguments: { name: request.name, arguments: request.arguments ?? {} },
      })
    }
    if (text.includes('[skill install]')) {
      const source = /<skill-source>(.*?)<\/skill-source>/.exec(text)?.[1]
      if (!source) throw new Error('Skill fixture needs a source')
      const reply = await call({ name: 'skill_install', arguments: { source, scope: 'repository' } })
      if (reply.isError) throw new Error(JSON.stringify(reply.content))
    }
    if (text.includes('[goal tool]')) {
      const continuation = text.startsWith('Ramu goal continuation:')
      const reply = await call(
        continuation
          ? {
              name: 'update_goal',
              arguments: text.includes('[goal blocked]')
                ? {
                    status: 'blocked',
                    reason: 'The migration check needs the staging database URL, which this host does not have.',
                  }
                : {
                    status: 'completed',
                    reason: 'The smoke fixture verified goal tools, persistence and automatic continuation.',
                  },
            }
          : {
              name: 'set_goal',
              arguments: {
                // The continuation repeats the objective, so a blocked fixture's marker carries to it.
                objective: text.includes('[goal blocked]')
                  ? 'Run the migration check [goal tool] [goal blocked]'
                  : 'Verify the goal smoke fixture [goal tool]',
                continuationReason: 'The smoke fixture checks automatic continuation, so it needs a second turn.',
              },
            },
      )
      if (reply.isError) throw new Error(JSON.stringify(reply.content))
    }
    if (text.includes('[questions')) {
      const reply = await call({
        name: 'ask_user',
        arguments: {
          grouping: text.includes('[questions independent]') ? 'independent' : 'together',
          dependsOn: 'Choose the database and deployment region',
          questions: [
            { id: 'database', question: 'Which database?', options: [{ label: 'SQLite' }, { label: 'Postgres' }] },
            { id: 'region', question: 'Which region?', options: [{ label: 'Jakarta' }, { label: 'Singapore' }] },
          ],
        },
      })
      if (reply.isError) throw new Error(JSON.stringify(reply.content))
      const data = JSON.parse((reply.content as { text: string }[])[0]!.text)
      if (text.includes('[questions obsolete]'))
        await call({
          name: 'close_question',
          arguments: { requestId: data.request.requestId, reason: 'The requested work no longer needs a database.' },
        })
      if (text.includes('[questions wait]'))
        await call({ name: 'question_status', arguments: { requestId: data.request.requestId, wait: true } })
    }
    if (text.includes('[advisor')) {
      const reply = await call({
        name: 'advisor',
        arguments: { focus: 'Is the plan sound?' },
      })
      if (reply.isError) throw new Error(JSON.stringify(reply.content))
    }
    if (text.includes('[interactive tool]')) {
      const preview = await call({
        name: 'artifact_preview',
        arguments: {
          title: 'Deploy health',
          summary: 'Latency and service status with a responsive layout.',
          html: '<link rel="stylesheet" href="ramu:kit"><div class="stack"><div class="row"><h2 style="margin:0">Deploy health</h2><span class="spacer"></span><span class="badge" data-tone="success"><svg data-icon="circle-check"></svg>Passing</span></div><div class="grid"><div class="card stat"><span class="stat-label">p95 latency</span><span class="stat-value">182 ms</span></div><div class="card stat"><span class="stat-label">Error rate</span><span class="stat-value">0.4%</span></div><div class="card stat"><span class="stat-label">Build</span><span class="stat-value">3m 12s</span></div></div><label class="field">Window<select aria-label="Window"><option>24h</option><option>7d</option></select></label><p id="out" class="muted">Showing 24h</p></div><script>document.querySelector("select").addEventListener("change",e=>{document.getElementById("out").textContent="Showing "+e.target.value})</script>',
          checks: [{ label: 'Window', action: 'select', value: '7d', expect: 'Showing 7d' }],
        },
      })
      if (preview.isError) throw new Error(JSON.stringify(preview.content))
      const { id } = JSON.parse((preview.content as { text: string }[])[0]!.text)
      const published = await call({
        name: 'artifact_publish',
        arguments: { previewId: id, requestId: `fixture-${id}` },
      })
      if (published.isError) throw new Error(JSON.stringify(published.content))
    }
    if (text.includes('[routine tool]')) {
      const context = await call({ name: 'routine_list', arguments: {} })
      const data = JSON.parse((context.content as { text: string }[])[0]!.text)
      const result = await call({
        name: 'routine_create',
        arguments: {
          name: 'Created through thread tools',
          prompt: 'Summarize this thread',
          timezone: data.timezone ?? 'UTC',
          rule: { kind: 'once', at: new Date(Date.now() + 86400000).toISOString() },
          missedPolicy: 'latest',
          settings: data.currentSettings,
        },
      })
      if (result.isError) throw new Error(JSON.stringify(result.content))
    }
    // Any Ramu tool by name, for end-to-end checks: <tool-call>{"name":"…","arguments":{…}}</tool-call>.
    for (const match of text.matchAll(/<tool-call>([\s\S]*?)<\/tool-call>/g)) {
      const request = JSON.parse(match[1]!) as { name: string; arguments?: Record<string, unknown> }
      const result = await call({ name: request.name, arguments: request.arguments ?? {} })
      // The host's log carries each result, so an end-to-end check can read what the tool returned.
      console.error(`Fake tool ${request.name}: ${JSON.stringify(result.content)}`)
      if (result.isError) throw new Error(JSON.stringify(result.content))
    }
    const body = text.match(/<review-comments>\s*([\s\S]*?)\s*<\/review-comments>/)?.[1]
    if (body)
      for (const thread of JSON.parse(body)) {
        const result = await call({
          name: 'change_review_reply',
          arguments: {
            reviewId: thread.reviewId,
            threadId: thread.threadId,
            text: 'Test agent examined the supplied feedback and code context.',
            suggestResolved: true,
          },
        })
        if (result.isError) throw new Error(JSON.stringify(result.content))
      }
  } finally {
    await client.close()
  }
}

export function fakeAnalysis(prompt: string): string {
  if (prompt.startsWith('aside:'))
    return `Side answer: ${prompt.match(/<question>\n([\s\S]*?)\n<\/question>/)?.[1] ?? ''}`.trim()
  if (prompt.startsWith('theme-draft:')) {
    // A warm paper-and-ink fixture that passes the readability checks, so the AI theme flow is testable offline.
    const seed = JSON.parse(prompt.match(/<seed-theme>\n([\s\S]*?)\n<\/seed-theme>/)![1]!)
    const warm = (variant: 'light' | 'dark', colors: Record<string, string>) => ({
      overlay: seed[variant].overlay,
      colors: { ...seed[variant].colors, ...colors },
    })
    return JSON.stringify({
      name: 'Warm paper',
      light: warm('light', {
        window: '#efe6d8',
        canvas: '#fbf6ec',
        raised: '#fffaf0',
        subtle: '#f1e8d8',
        bubble: '#eadfca',
      }),
      dark: warm('dark', {
        window: '#1a1511',
        canvas: '#221c17',
        raised: '#2e2620',
        subtle: '#2e2620',
        bubble: '#372e26',
      }),
    })
  }
  if (/^(?:chat-title|project-name):/.test(prompt))
    return prompt.match(/<first-message>\n([^\n]*)/)?.[1]?.slice(0, 60) ?? 'Thread'
  const data = prompt.match(/<change-data>\s*([\s\S]*?)\s*<\/change-data>/)?.[1]
  if (data) {
    const files = JSON.parse(data)
    return JSON.stringify({
      summary: 'Test review completed.',
      findings: [],
      notes: files.length
        ? [
            {
              fileId: files[0].id,
              scope: 'file',
              kind: 'question',
              text: 'Test question: should this change preserve compatibility?',
            },
          ]
        : [],
    })
  }
  return 'Update staged files'
}

const DEMO_TOOLS: [string, Record<string, string>, string][] = [
  ['Read', { file_path: 'src/auth/session.ts' }, 'export async function createSession(user: User) { … }'],
  ['Grep', { pattern: 'resetToken' }, 'No matches'],
  ['Edit', { file_path: 'src/auth/reset.ts' }, 'Updated src/auth/reset.ts'],
  ['Bash', { command: 'pnpm test auth' }, '✓ 12 tests passed'],
]
const DEMO_REPLY = `I added a password reset flow to the api.

- **\`POST /auth/reset\`** issues a single-use token that expires after 30 minutes.
- **\`POST /auth/reset/confirm\`** checks the token, updates the hash and signs out other sessions.
- Tokens are stored hashed, so a database leak can't be replayed.

\`\`\`ts
export async function confirmReset(token: string, password: string) {
  const record = await tokens.consume(hash(token))
  if (!record || record.expiresAt < Date.now()) throw new ResetExpired()
  await users.setPassword(record.userId, password)
}
\`\`\`

The auth tests pass. Want me to add the email template next?`

const RICH_REPLY = `## Password reset: what changed

The reset flow now lives in \`src/auth/reset.ts\` and follows the [OWASP cheat sheet](https://cheatsheetseries.owasp.org/). Start in @src/auth/reset.ts:42, see [the tests](src/auth/reset.test.ts), the folder @apps/web/src and the $review skill. Here is how the endpoints compare:

| Endpoint | Method | Auth | Rate limit |
| --- | :---: | --- | ---: |
| \`/auth/reset\` | POST | none | 5 / hour |
| \`/auth/reset/confirm\` | POST | token | 10 / hour |
| \`/auth/sessions\` | DELETE | session | 60 / min |

> Tokens are stored hashed, so a database leak can't be replayed.

1. Request a token with the account email.
2. Confirm it within **30 minutes**.
3. Every other session is signed out.

- [x] Single-use tokens
- [x] Hashed at rest
- [ ] Email template

\`\`\`ts
export async function confirmReset(token: string, password: string) {
  const record = await tokens.consume(hash(token))
  if (!record || record.expiresAt < Date.now()) throw new ResetExpired()
  await users.setPassword(record.userId, password)
}
\`\`\`

---

Want me to add the email template next?`

/** A representative turn for UI screenshots: several tools, then a formatted reply. */
async function* demoTurn(reply = DEMO_REPLY): AsyncGenerator<SDKMessage, void> {
  for (const [i, [name, input, output]] of DEMO_TOOLS.entries()) {
    const id = `demo-tool-${Date.now()}-${i}`
    yield {
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'tool_use', id, name, input }] },
    } as unknown as SDKMessage
    yield {
      type: 'user',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] },
    } as unknown as SDKMessage
  }
  yield {
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: reply }] },
  } as unknown as SDKMessage
  yield {
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'done',
    total_cost_usd: 0.042,
  } as unknown as SDKMessage
}

const msg = (value: unknown) => value as SDKMessage
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * A turn paced like a real one, for watching the chat while it works: a first line, then calls that each take a while,
 * a line of progress halfway, and a formatted reply.
 */
async function* pacedTurn(delay: number): AsyncGenerator<SDKMessage, void> {
  const say = (text: string) =>
    msg({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } })
  yield say('Reading the auth code before changing it.')
  for (const [i, [name, input, output]] of [...DEMO_TOOLS, ...DEMO_TOOLS].entries()) {
    const id = `paced-tool-${Date.now()}-${i}`
    if (i === DEMO_TOOLS.length) yield say('The reset path is clear now. Editing and running the tests.')
    yield msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'tool_use', id, name, input }] },
    })
    await sleep(delay)
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] },
    })
  }
  yield say(DEMO_REPLY)
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

const STREAM_WORDS =
  'The session refresh path reads the token, checks its expiry against the clock and retries once when the store is busy. Tests cover the expired, missing and rotated cases, and the handler now returns early instead of nesting.'.split(
    ' ',
  )

/**
 * A turn that streams like a real model, for the performance harness: `[stream secs=60 rate=30]` sends `rate` text
 * deltas a second as partial messages, with a command between replies, for `secs` seconds or until stopped. With
 * `steps=3000` it has taken that many steps before.
 */
async function* streamTurn(options: Options, spec: string): AsyncGenerator<SDKMessage, void> {
  const number = (name: string, fallback: number) => Number(new RegExp(`${name}=([\\d.]+)`).exec(spec)?.[1] ?? fallback)
  const until = Date.now() + number('secs', 60) * 1000
  const gap = 1000 / Math.max(1, number('rate', 30))
  const signal = options.abortController?.signal
  // The steps behind a turn that has worked for hours, all in this one turn.
  for await (const step of stepsTurn(options, number('steps', 0))) if (step.type !== 'result') yield step
  let word = 0
  for (let reply = 0; Date.now() < until && !signal?.aborted; reply += 1) {
    const id = `stream-${randomUUID()}`
    yield msg({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id } } })
    yield msg({
      type: 'stream_event',
      parent_tool_use_id: null,
      event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    })
    let text = ''
    for (let delta = 0; delta < 120 && Date.now() < until && !signal?.aborted; delta += 1) {
      // A sentence ends its paragraph, so the reply arrives block by block as a real one's does.
      const next = STREAM_WORDS[word++ % STREAM_WORDS.length]!
      const piece = next.endsWith('.') ? `${next}\n\n` : `${next} `
      text += piece
      yield msg({
        type: 'stream_event',
        parent_tool_use_id: null,
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } },
      })
      await sleep(gap)
    }
    yield msg({
      type: 'assistant',
      uuid: randomUUID(),
      parent_tool_use_id: null,
      message: { id, content: [{ type: 'text', text }] },
    })
    yield msg({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_stop' } })
    const call = `${id}-tool`
    yield msg({
      type: 'assistant',
      uuid: randomUUID(),
      parent_tool_use_id: null,
      message: {
        id: `${id}-call`,
        content: [{ type: 'tool_use', id: call, name: 'Bash', input: { command: 'pnpm test' } }],
      },
    })
    await sleep(gap * 10)
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call, content: `ok ${reply}` }] },
    })
  }
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

/** `[steps count=200]`: that many short remarks, each with a command, at once: what makes a conversation very long. */
async function* stepsTurn(options: Options, count: number): AsyncGenerator<SDKMessage, void> {
  for (let step = 0; step < count && !options.abortController?.signal.aborted; step += 1) {
    const id = `steps-${randomUUID()}`
    yield msg({
      type: 'assistant',
      uuid: randomUUID(),
      parent_tool_use_id: null,
      message: {
        id,
        content: [
          { type: 'text', text: 'Looking at the next file.' },
          { type: 'tool_use', id: `${id}-tool`, name: 'Bash', input: { command: `cat src/file${step}.ts` } },
        ],
      },
    })
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `${id}-tool`, content: 'export const answer = 42\n'.repeat(20) }],
      },
    })
    // Lets the service answer others in between.
    await sleep(0)
  }
  yield msg({
    type: 'assistant',
    uuid: randomUUID(),
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: `${STREAM_WORDS.join(' ')}\n\n`.repeat(4) }] },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

/** A process that holds `megabytes` of memory it has touched and keeps `cores` busy for `seconds`. */
const LOAD_SCRIPT = `
const [megabytes, cores, seconds] = process.argv.slice(1).map(Number)
const held = []
for (let i = 0; i < megabytes; i += 16) held.push(Buffer.alloc(16 * 1024 * 1024, 1))
const until = Date.now() + seconds * 1000
if (cores > 0) {
  const { Worker } = require('node:worker_threads')
  for (let i = 1; i < cores; i += 1)
    new Worker('const until = ' + until + '; while (Date.now() < until) {}', { eval: true })
  while (Date.now() < until) {}
} else setTimeout(() => {}, seconds * 1000)
`

/** Runs the hooks Claude runs around a tool call (Bash unless named), in order; true when a PreToolUse hook denied it. */
async function bashHooks(
  options: Options,
  event: 'PreToolUse' | 'PostToolUse',
  id: string,
  input: Record<string, unknown>,
  tool = 'Bash',
): Promise<boolean> {
  let denied = false
  for (const matcher of options.hooks?.[event] ?? [])
    if (!matcher.matcher || new RegExp(`^(?:${matcher.matcher})$`).test(tool))
      for (const hook of matcher.hooks) {
        const output = await hook(
          { hook_event_name: event, tool_name: tool, tool_input: input, tool_use_id: id, tool_response: {} } as never,
          id,
          { signal: options.abortController?.signal ?? new AbortController().signal },
        )
        const decision = (output as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput
          ?.permissionDecision
        if (decision === 'deny') denied = true
      }
  return denied
}

/**
 * A turn that writes into the thread's scratchpad (the launch's extra folder under `scratch/`) through Write calls that
 * pass the same hooks and permission check as Claude's: a helper script, a log and a draft. `[scratchpad mb=120]` also
 * writes a file that large, to fill the scratchpad past its cap.
 */
async function* scratchpadTurn(options: Options, spec: string): AsyncGenerator<SDKMessage, void> {
  const dir = options.additionalDirectories?.findLast((d) => basename(dirname(d)) === 'scratch')
  if (!dir) {
    yield msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'text', text: 'No scratchpad.' }] },
    })
    yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
    return
  }
  const mb = Number(/mb=(\d+)/.exec(spec)?.[1] ?? 0)
  const files: [string, string | Buffer][] = [
    ['probe.mjs', "import { readdirSync } from 'node:fs'\nconsole.log(readdirSync('.').length, 'entries')\n"],
    ['probe.log', 'checked 42 routes\n3 slow responses over 800 ms\n'],
    ['notes/release-draft.md', '# Release notes draft\n\n- Faster search\n- Scratchpad per thread\n'],
    ...(mb ? [['dump.bin', Buffer.alloc(mb * 1024 * 1024, 1)] as [string, Buffer]] : []),
  ]
  const written: string[] = []
  for (const [name, content] of files) {
    const id = `scratch-${randomUUID()}`
    const input = { file_path: join(dir, name), content: typeof content === 'string' ? content : `<${mb} MB>` }
    yield msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'tool_use', id, name: 'Write', input }] },
    })
    const denied = await bashHooks(options, 'PreToolUse', id, input, 'Write')
    const allowed =
      !denied &&
      (options.permissionMode === 'auto' ||
        options.permissionMode === 'bypassPermissions' ||
        (await options.canUseTool!('Write', input, { signal: options.abortController!.signal, toolUseID: id } as never))
          ?.behavior === 'allow')
    if (allowed) {
      await mkdir(dirname(input.file_path), { recursive: true })
      await writeFile(input.file_path, content)
      written.push(name)
      await bashHooks(options, 'PostToolUse', id, input, 'Write')
    }
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: id, content: allowed ? 'written' : 'denied' }],
      },
    })
  }
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: `Wrote ${written.join(', ') || 'nothing'} to the scratchpad.` }] },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

/**
 * A turn that puts real load on the host, for the stress harness: `[load mem=600 cpu=2 secs=20 cmd="pnpm test"]` runs
 * `cmd` as a Bash call through the same hooks Claude's calls go through (so a heavy one waits for room), while a real
 * process holds that much memory and keeps that many cores busy. `turns=3` repeats it.
 */
async function* loadTurn(options: Options, spec: string): AsyncGenerator<SDKMessage, void> {
  const number = (name: string, fallback: number) => Number(new RegExp(`${name}=([\\d.]+)`).exec(spec)?.[1] ?? fallback)
  const command = /cmd="([^"]*)"/.exec(spec)?.[1] ?? 'pnpm test'
  const signal = options.abortController?.signal
  for (let turn = 0; turn < number('turns', 1) && !signal?.aborted; turn += 1) {
    const id = `load-${randomUUID()}`
    const input = { command }
    yield msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'tool_use', id, name: 'Bash', input }] },
    })
    const denied = await bashHooks(options, 'PreToolUse', id, input)
    if (!denied)
      await new Promise<void>((resolve) => {
        const child = spawn(
          process.execPath,
          ['-e', LOAD_SCRIPT, String(number('mem', 200)), String(number('cpu', 1)), String(number('secs', 10))],
          { cwd: options.cwd, stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
        )
        const stop = () => child.kill('SIGKILL')
        signal?.addEventListener('abort', stop, { once: true })
        child.on('exit', () => {
          signal?.removeEventListener('abort', stop)
          resolve()
        })
        child.on('error', () => resolve())
      })
    await bashHooks(options, 'PostToolUse', id, input)
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: id, content: denied ? 'Stopped while waiting.' : 'ok' }],
      },
    })
  }
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: 'Load finished.' }] },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

/**
 * A turn that reasons as it works, for the transcript's thought rows: two thoughts back to back, a call, a thought
 * between calls, a long command that keeps running a while, then the reply.
 */
async function* thoughtsTurn(delay: number): AsyncGenerator<SDKMessage, void> {
  const say = (content: unknown[]) => msg({ type: 'assistant', parent_tool_use_id: null, message: { content } })
  const stamp = Date.now()
  let thoughts = 0
  // Each thought is a message of its own, as the SDK sends them; its id is what keeps one from replacing another.
  const think = (thinking: string) =>
    msg({
      type: 'assistant',
      uuid: `thoughts-${stamp}-${thoughts++}`,
      parent_tool_use_id: null,
      message: { content: [{ type: 'thinking', thinking }] },
    })
  const call = function* (id: string, name: string, input: Record<string, string>, output: string) {
    yield say([{ type: 'tool_use', id, name, input }])
    yield msg({
      type: 'user',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] },
    })
  }
  yield think(
    'The reset flow needs a token store before anything else. The session module already hashes tokens, so the same helper can serve both.\n\nI should read it first.',
  )
  yield think('Checking how sessions expire will tell me whether reset tokens can share the sweep.')
  yield* call(`thoughts-${stamp}-read`, 'Read', { file_path: 'src/auth/session.ts' }, DEMO_TOOLS[0]![2])
  yield think('The sweep runs hourly, which is too coarse for a 30 minute token. Expiry has to be checked on use.')
  yield* call(`thoughts-${stamp}-edit`, 'Edit', { file_path: 'src/auth/reset.ts' }, DEMO_TOOLS[2]![2])
  const test = `thoughts-${stamp}-test`
  yield say([
    {
      type: 'tool_use',
      id: test,
      name: 'Bash',
      input: { command: 'pnpm vitest run test/auth/reset.test.ts --reporter verbose --coverage' },
    },
  ])
  await sleep(delay)
  yield msg({
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: test, content: DEMO_TOOLS[3]![2] }] },
  })
  yield say([{ type: 'text', text: DEMO_REPLY }])
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

/** A turn that starts a background sub-agent which keeps working, and reports back, after the turn ends. */
async function* agentsTurn(stopped: Set<string>, delayMs: number): AsyncGenerator<SDKMessage, void> {
  const call = `agent-call-${Date.now()}`,
    task = `task-${Date.now()}`
  const sub = (content: unknown[], role: 'assistant' | 'user' = 'assistant') =>
    msg({ type: role, parent_tool_use_id: call, agent_id: task, message: { role, content } })
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      content: [
        {
          type: 'tool_use',
          id: call,
          name: 'Agent',
          input: {
            description: 'Map the auth module',
            prompt: 'List every file in src/auth and what it exports.',
            subagent_type: 'Explore',
            run_in_background: true,
            name: 'auth-mapper',
          },
        },
      ],
    },
  })
  yield msg({
    type: 'system',
    subtype: 'task_started',
    task_id: task,
    tool_use_id: call,
    description: 'Map the auth module',
    subagent_type: 'Explore',
    task_type: 'local_agent',
    is_backgrounded: true,
    prompt: 'List every file in src/auth and what it exports.',
  })
  yield msg({
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: call, content: 'Async agent launched (auth-mapper).' }],
    },
  })
  yield sub([
    { type: 'text', text: 'Looking through `src/auth` first.' },
    { type: 'tool_use', id: `${task}-read`, name: 'Read', input: { file_path: 'src/auth/session.ts' } },
  ])
  yield sub([{ type: 'tool_result', tool_use_id: `${task}-read`, content: 'export const session = 1' }], 'user')
  yield msg({
    type: 'system',
    subtype: 'task_progress',
    task_id: task,
    tool_use_id: call,
    description: 'Map the auth module',
    usage: { total_tokens: 1800, tool_uses: 1, duration_ms: 900 },
    last_tool_name: 'Read',
    summary: 'Reading session.ts',
  })
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      content: [
        {
          type: 'text',
          text: 'I started a background agent to map the auth module. It will report back when it is done.',
        },
      ],
    },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.01 })
  await sleep(delayMs)
  if (stopped.has(task)) {
    yield msg({
      type: 'system',
      subtype: 'task_notification',
      task_id: task,
      tool_use_id: call,
      status: 'stopped',
      output_file: '',
      summary: 'Stopped',
    })
    return
  }
  yield sub([{ type: 'text', text: '`src/auth/session.ts` exports `session`. Nothing else lives there yet.' }])
  yield msg({
    type: 'system',
    subtype: 'task_notification',
    task_id: task,
    tool_use_id: call,
    status: 'completed',
    output_file: '',
    summary: 'src/auth has one file, session.ts, exporting `session`.',
    usage: { total_tokens: 3200, tool_uses: 1, duration_ms: delayMs + 900 },
  })
  yield msg({ type: 'system', subtype: 'init', session_id: `fake-${Date.now()}`, model: 'fake-agent', cwd: '' })
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      content: [
        {
          type: 'text',
          text: 'The auth-mapper agent finished: `src/auth` has one file, `session.ts`, which exports `session`.',
        },
      ],
    },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.01 })
}

/** Ramu's own tools as a chat shows them: some have a card elsewhere and stay out of the transcript, the rest read as plain rows. Several sub-agents start side by side. */
async function* ramuToolsTurn(): AsyncGenerator<SDKMessage, void> {
  const stamp = Date.now()
  const use = (id: string, name: string, input: unknown) =>
    msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'tool_use', id: `${id}-${stamp}`, name, input }] },
    })
  const done = (id: string, content: string, isError = false) =>
    msg({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `${id}-${stamp}`, content, is_error: isError }],
      },
    })
  yield use('goal', 'mcp__ramu__set_goal', { objective: 'Ship the tool rows' })
  yield done('goal', '{"ok":true}')
  yield use('search', 'mcp__ramu__tool_invoke', { name: 'memory_search', arguments: { query: 'editor preferences' } })
  yield done('search', '[]')
  yield use('save', 'mcp__ramu__tool_invoke', {
    name: 'memory_save',
    arguments: {
      kind: 'user',
      title: 'Prefers tabs over spaces',
      content: 'Use tabs in every project.',
      scope: 'global',
    },
  })
  yield done('save', '{"action":"created","memory":{"id":"m1","title":"Prefers tabs over spaces"}}')
  yield use('skill', 'mcp__ramu__skill_find', { id: 'skill-1' })
  yield done('skill', '{"id":"skill-1","name":"Release checklist"}')
  yield use('ask', 'mcp__ramu__ask_user', { questions: [] })
  yield done('ask', '{"requestId":"q1"}')
  yield use('ask-failed', 'mcp__ramu__ask_user', { questions: [] })
  yield done('ask-failed', 'Question could not be saved', true)
  yield use('lookup', 'mcp__ramu__tool_search', { query: 'routine' })
  yield done('lookup', '[]')
  for (const n of [1, 2, 3, 4]) {
    const call = `team-call-${stamp}-${n}`,
      task = `team-task-${stamp}-${n}`
    yield msg({
      type: 'assistant',
      parent_tool_use_id: null,
      message: {
        content: [
          {
            type: 'tool_use',
            id: call,
            name: 'Agent',
            input: {
              description: `Review package ${n}`,
              prompt: `Look through package ${n}`,
              subagent_type: 'Explore',
              name: `reviewer-${n}`,
              run_in_background: true,
            },
          },
        ],
      },
    })
    yield msg({
      type: 'system',
      subtype: 'task_started',
      task_id: task,
      tool_use_id: call,
      description: `Review package ${n}`,
      subagent_type: 'Explore',
      task_type: 'local_agent',
      is_backgrounded: true,
      prompt: `Look through package ${n}`,
    })
    if (n < 3)
      yield msg({
        type: 'system',
        subtype: 'task_notification',
        task_id: task,
        tool_use_id: call,
        status: 'completed',
        output_file: '',
        summary: `Package ${n} looks fine.`,
        usage: { total_tokens: 2100, tool_uses: 3, duration_ms: 4200 },
      })
  }
  yield msg({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: 'Tool rows are in place.' }] },
  })
  yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
}

export const fakeQuery: QueryFn = ({ prompt, options }) => {
  const stopped = new Set<string>()
  async function* run(): AsyncGenerator<SDKMessage, void> {
    yield {
      type: 'system',
      subtype: 'init',
      session_id: `fake-${Date.now()}`,
      model: 'fake-agent',
      cwd: options.cwd,
    } as unknown as SDKMessage
    for await (const m of prompt as AsyncIterable<SDKUserMessage>) {
      // Messages with attachments arrive as content blocks; their text blocks are the prompt.
      const text =
        typeof m.message.content === 'string'
          ? m.message.content
          : m.message.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n')
      if (options.forkSession) {
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              { type: 'text', text: `Fork answer: ${text.match(/<question>\n([\s\S]*?)\n<\/question>/)?.[1] ?? text}` },
            ],
          },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[limit claude]')) {
        yield {
          type: 'result',
          subtype: 'success',
          is_error: true,
          result: 'usage limit reached',
          total_cost_usd: 0,
        } as unknown as SDKMessage
        continue
      }
      // [usage 92] reports Claude plan usage: 92% of the 5-hour window and a third of that weekly.
      const usage = /\[usage (\d+)\]/.exec(text)
      if (usage) {
        const used = Number(usage[1]) / 100,
          now = Math.floor(Date.now() / 1000)
        // The shape the real SDK sends: every window in unifiedWindows.
        yield msg({
          type: 'rate_limit_event',
          rate_limit_info: {
            status: used >= 1 ? 'rejected' : used >= 0.8 ? 'allowed_warning' : 'allowed',
            rateLimitType: 'five_hour',
            resetsAt: now + 2 * 3600 + 840,
            unifiedWindows: {
              five_hour: { utilization: used, resetsAt: now + 2 * 3600 + 840 },
              seven_day: { utilization: used / 3, resetsAt: now + 4 * 86400 },
            },
          },
        })
      }
      // A tool call's own arguments may carry a load spec for the thread it starts; that one is not this turn's.
      const load = /\[load([^\]]*)\]/.exec(text.replace(/<tool-call>[\s\S]*?<\/tool-call>/g, ''))
      if (load) {
        yield* loadTurn(options, load[1]!)
        continue
      }
      const scratch = /\[scratchpad([^\]]*)\]/.exec(text)
      if (scratch) {
        yield* scratchpadTurn(options, scratch[1]!)
        continue
      }
      const steps = /\[steps count=(\d+)\]/.exec(text)
      if (steps) {
        yield* stepsTurn(options, Number(steps[1]))
        continue
      }
      const stream = /\[stream([^\]]*)\]/.exec(text)
      if (stream) {
        yield* streamTurn(options, stream[1]!)
        continue
      }
      if (text.includes('[slow]')) {
        // A long main turn, so the chat stays working (RAMU_FAKE_AGENT_DELAY ms).
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'Reading the codebase before making changes.' }] },
        })
        // With [questions …] it asks mid-turn and keeps working.
        const server = options.mcpServers?.ramu
        if (server && 'url' in server && 'headers' in server)
          await fakeTools(text, {
            url: server.url,
            token: server.headers?.Authorization?.replace(/^Bearer /, '') ?? '',
          })
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [{ type: 'tool_use', id: `slow-${Date.now()}`, name: 'Bash', input: { command: 'pnpm test' } }],
          },
        })
        await sleep(Number(process.env.RAMU_FAKE_AGENT_DELAY ?? 2500))
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'Done reading.' }] },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[remember]')) {
        // Saves a note, so its reply has a line of what belongs to it.
        const id = `remember-${Date.now()}`
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              {
                type: 'tool_use',
                id,
                name: 'mcp__ramu__memory_save',
                input: { title: REMEMBERED.memory.title, content: 'x' },
              },
            ],
          },
        })
        yield msg({
          type: 'user',
          parent_tool_use_id: null,
          message: {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: id, content: JSON.stringify(REMEMBERED) }],
          },
        })
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'Noted.' }] },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[ramu tools]')) {
        yield* ramuToolsTurn()
        continue
      }
      if (text.includes('[emit tools]')) {
        const server = options.mcpServers?.ramu
        if (server && 'url' in server && 'headers' in server) {
          const client = new Client({ name: 'ramu-smoke', version: '1' })
          await client.connect(
            new StreamableHTTPClientTransport(new URL(server.url), {
              requestInit: { headers: { Authorization: server.headers?.Authorization ?? '' } },
            }),
          )
          try {
            const exposed = new Set((await client.listTools()).tools.map((tool) => tool.name))
            let index = 0
            for (const match of text.matchAll(/<tool-call>([\s\S]*?)<\/tool-call>/g)) {
              const request = JSON.parse(match[1]!) as { name: string; arguments?: Record<string, unknown> }
              const id = `emit-${Date.now()}-${index++}`
              yield msg({
                type: 'assistant',
                parent_tool_use_id: null,
                message: {
                  content: [
                    { type: 'tool_use', id, name: `mcp__ramu__${request.name}`, input: request.arguments ?? {} },
                  ],
                },
              })
              const reply = exposed.has(request.name)
                ? await client.callTool({ name: request.name, arguments: request.arguments ?? {} })
                : await client.callTool({
                    name: 'tool_invoke',
                    arguments: { name: request.name, arguments: request.arguments ?? {} },
                  })
              const blocks = (reply.content as { type: string; text?: string }[] | undefined) ?? []
              const content = blocks.map((block) => block.text ?? '').join('')
              yield msg({
                type: 'user',
                parent_tool_use_id: null,
                message: {
                  role: 'user',
                  content: [{ type: 'tool_result', tool_use_id: id, content, is_error: Boolean(reply.isError) }],
                },
              })
            }
          } finally {
            await client.close()
          }
        }
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'Set the goal and started the follow-up thread.' }] },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[background checks]')) {
        // A turn that leaves its tests running in the background and says it will continue when they end.
        yield msg({
          type: 'system',
          subtype: 'task_started',
          task_id: `checks-${Date.now()}`,
          description: 'pnpm test',
          task_type: 'local_bash',
          is_backgrounded: true,
        })
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              { type: 'text', text: 'The tests are running in the background. I’ll pick up when they finish.' },
            ],
          },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[agents]')) {
        yield* agentsTurn(stopped, Number(process.env.RAMU_FAKE_AGENT_DELAY ?? 2500))
        continue
      }
      const relay = /^Message for the agent "(.+?)" \((.+?)\)\.[^\n]*\n\n([\s\S]*)$/.exec(text)
      if (relay) {
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              {
                type: 'tool_use',
                id: `relay-${Date.now()}`,
                name: 'SendMessage',
                input: { to: relay[2], message: relay[3] },
              },
            ],
          },
        })
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: `Passed your message to ${relay[1]}.` }] },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[tool progress]')) {
        const ids = [1, 2, 3].map((n) => `progress-${Date.now()}-${n}`)
        for (const [index, id] of ids.entries())
          yield msg({
            type: 'assistant',
            parent_tool_use_id: null,
            message: {
              content: [{ type: 'tool_use', id, name: 'Bash', input: { command: `echo command-${index + 1}` } }],
            },
          })
        for (const id of ids.slice(0, 2))
          yield msg({
            type: 'user',
            parent_tool_use_id: null,
            message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'done' }] },
          })
        await sleep(2500)
        yield msg({
          type: 'user',
          parent_tool_use_id: null,
          message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: ids[2], content: 'done' }] },
        })
        yield msg({
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'All commands finished.' }] },
        })
        yield msg({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 })
        continue
      }
      if (text.includes('[paced]')) {
        yield* pacedTurn(Number(process.env.RAMU_FAKE_AGENT_DELAY ?? 2500))
        continue
      }
      if (text.includes('[thoughts]')) {
        yield* thoughtsTurn(Number(process.env.RAMU_FAKE_AGENT_DELAY ?? 2500))
        continue
      }
      if (text.includes('[rich]')) {
        yield* demoTurn(RICH_REPLY)
        continue
      }
      if (text.includes('[demo]') || process.env.RAMU_FAKE_DEMO === '1') {
        yield* demoTurn()
        continue
      }
      const { name: toolName, input } = fakeOutwardCall(text) ?? { name: 'Bash', input: { command: FAKE_COMMAND } }
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'tool_use', id: 'fake-tool', name: toolName, input }] },
      } as unknown as SDKMessage
      // Like the real adapter, automatic mode decides without asking, and bypass asks only when a hook says to;
      // other modes defer to the user.
      const res =
        options.permissionMode === 'auto' ||
        (options.permissionMode === 'bypassPermissions' && !(await hookAsks(options, input)))
          ? { behavior: 'allow' as const }
          : await options.canUseTool!(toolName, input, {
              signal: options.abortController!.signal,
              toolUseID: 'fake-tool',
            } as never)
      const server = options.mcpServers?.ramu
      if (server && 'url' in server && 'headers' in server)
        await fakeTools(text, { url: server.url, token: server.headers?.Authorization?.replace(/^Bearer /, '') ?? '' })
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'fake-tool',
              content: res?.behavior === 'allow' ? options.cwd : 'denied',
            },
          ],
        },
      } as unknown as SDKMessage
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: `Fake agent in ${options.cwd} received: ${text}` }] },
      } as unknown as SDKMessage
      yield {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'done',
        total_cost_usd: 0,
      } as unknown as SDKMessage
    }
  }
  // The context fills with each message, so the meter has something to show.
  let messages = 0
  const mcp = fakeMcpServers()
  return Object.assign(run(), {
    interrupt: async () => undefined,
    mcpServerStatus: async () => mcp.list(),
    reconnectMcpServer: async (name: string) => mcp.reconnect(name),
    backgroundTasks: async () => true,
    getContextUsage: async () => ({ totalTokens: 12_000 + (messages += 1) * 9_000, maxTokens: 200_000, percentage: 0 }),
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({
      subscription_type: 'max',
      rate_limits: null,
    }),
    stopTask: async (taskId: string) => {
      stopped.add(taskId)
    },
  }) as unknown as Query
}

/** What saving a note answers, for a `[remember]` prompt. */
const REMEMBERED = { action: 'added', memory: { id: 'note-pnpm', title: 'Use pnpm in every project' } }

/** Test-only Codex adapter; no account or model usage. */
export const fakeCodex: import('../agent/agentRunner').AgentRunnerFactory = (scope, settings, emit) => {
  let connection: McpConnection | undefined
  let stopped = false
  let resolvePermission: (() => void) | null = null
  // Each request has its own id, as a real provider's do; a repeated id would read as already answered.
  let permissions = 0
  let resolveElicitation: (() => void) | null = null
  let elicitation: AgentElicitation | null = null
  const send = async (prompt: string) => {
    emit({ kind: 'state', state: 'running' })
    if (prompt.includes('[limit codex]')) {
      emit({ kind: 'result', isError: true, text: 'usageLimitExceeded', costUsd: null }, true)
      return
    }
    if (prompt.includes('[remember]')) {
      const toolUseId = `remember-${randomUUID()}`
      const input = JSON.stringify({ title: REMEMBERED.memory.title, content: 'x' })
      emit({ kind: 'tool-use', toolUseId, name: 'mcp__ramu__memory_save', summary: input, input })
      emit({ kind: 'tool-result', toolUseId, isError: false, summary: JSON.stringify(REMEMBERED) })
      emit({ kind: 'text', text: 'Noted.' })
      emit({ kind: 'result', isError: false, text: 'done', costUsd: null })
      return
    }
    if (prompt.includes('[compaction]')) {
      const compactionId = randomUUID()
      const before = { beforeTokens: 212000, contextWindow: 258400 }
      emit({ kind: 'context', used: 212000, max: 258400 })
      emit({
        kind: 'tool-use',
        toolUseId: 'before-compaction',
        name: 'Bash',
        summary: 'pwd',
        input: '{"command":"pwd"}',
      })
      emit({ kind: 'tool-result', toolUseId: 'before-compaction', summary: 'workspace', isError: false })
      emit({ kind: 'compaction', state: 'started', compactionId, ...before })
      await sleep(3000)
      if (stopped) return
      emit({ kind: 'compaction', state: 'completed', compactionId, ...before })
      emit({ kind: 'context', used: 33700, max: 258400 })
      emit({ kind: 'compaction', state: 'completed', compactionId, ...before, afterTokens: 33700 })
      emit({ kind: 'text', text: 'Continued after compaction.' })
      emit({ kind: 'result', isError: false, text: 'done', costUsd: null })
      return
    }
    const fill = /\[context (\d+)\]/.exec(prompt)
    if (fill) emit({ kind: 'context', used: Number(fill[1]) * 1000, max: 400_000 })
    const used = /\[codex-usage (\d+)\]/.exec(prompt)
    if (used)
      emit({
        kind: 'usage',
        readings: [
          {
            provider: 'codex',
            window: 'five_hour',
            usedPercent: Number(used[1]),
            status: Number(used[1]) >= 100 ? 'limited' : 'ok',
            resetsAt: Date.now() + 3 * 3600_000,
            updatedAt: Date.now(),
          },
          {
            provider: 'codex',
            window: 'weekly',
            usedPercent: Math.round(Number(used[1]) / 2),
            status: 'ok',
            resetsAt: Date.now() + 3 * 86_400_000,
            updatedAt: Date.now(),
          },
        ],
      })
    if (prompt.includes('[mcp form]') || prompt.includes('[mcp url]')) {
      elicitation = elicitationRequest(`fake-mcp-${randomUUID()}`, {
        serverName: 'Demo connector',
        message: prompt.includes('[mcp url]') ? 'Connect your account' : 'Configure your workspace',
        ...(prompt.includes('[mcp url]')
          ? { mode: 'url', url: 'https://example.com/connect', elicitationId: 'demo' }
          : {
              mode: 'form',
              requestedSchema: {
                type: 'object',
                properties: {
                  count: { type: 'integer', title: 'Worker count', minimum: 1, maximum: 5 },
                  enabled: { type: 'boolean', title: 'Enable caching' },
                  region: {
                    type: 'string',
                    title: 'Region',
                    oneOf: [
                      { const: 'id', title: 'Jakarta' },
                      { const: 'sg', title: 'Singapore' },
                    ],
                  },
                  note: { type: 'string', title: 'Note' },
                },
                required: ['count', 'enabled', 'region'],
              },
            }),
      })
      await new Promise<void>((resolve) => {
        resolveElicitation = resolve
        emit({ kind: 'elicitation', ...elicitation! })
        emit({ kind: 'state', state: 'needs-input' })
      })
      if (!stopped) emit({ kind: 'result', isError: false, text: 'done', costUsd: null })
      return
    }
    emit({ kind: 'tool-use', toolUseId: 'fake-codex-tool', name: 'Bash', summary: 'pwd' })
    if (prompt.includes('[live codex tools]')) {
      emit({
        kind: 'tool-result',
        toolUseId: 'fake-codex-tool',
        isError: false,
        summary: 'First output line',
        running: true,
      })
      emit({
        kind: 'tool-result',
        toolUseId: 'fake-codex-tool',
        isError: false,
        summary: 'First output line\nSecond output line',
        running: true,
      })
      emit({ kind: 'turn-diff', turnId: 'fake-codex-live-turn', diff: 'Old provisional patch' })
      emit({
        kind: 'turn-diff',
        turnId: 'fake-codex-live-turn',
        diff: '--- a/app.ts\n+++ b/app.ts\n@@ -1 +1 @@\n-old\n+updated',
      })
    }
    if (settings.access !== 'full')
      await new Promise<void>((resolve) => {
        resolvePermission = resolve
        emit({
          kind: 'permission-request',
          requestId: permissions++ ? `fake-codex-permission-${permissions}` : 'fake-codex-permission',
          toolName: 'Bash',
          title: 'Allow command?',
          detail: 'pwd',
          approvalKey: permissionKey('Bash', { command: 'pwd' }),
        })
        emit({ kind: 'state', state: 'needs-input' })
      })
    if (stopped) return
    await fakeTools(prompt, connection)
    emit({ kind: 'tool-result', toolUseId: 'fake-codex-tool', isError: false, summary: scope.cwd })
    emit({ kind: 'text', text: `Fake Codex in ${scope.cwd} received: ${prompt}` })
    emit({ kind: 'result', isError: false, text: 'done', costUsd: null })
  }
  // A failed fake turn ends as a failed turn, as a real provider's does; left unhandled it would end the whole host.
  const turn = (prompt: string) =>
    void send(prompt).catch((error: unknown) =>
      emit({
        kind: 'result',
        isError: true,
        text: error instanceof Error ? error.message : String(error),
        costUsd: null,
      }),
    )
  const runner: import('../agent/agentRunner').AgentRunner = {
    setTools: (tools) => {
      connection = tools
    },
    start: async (prompt, resume) => {
      // A thread that opens with "[codex mcp]" gets a live MCP API with Reload; others keep the last-reported fallback.
      if (prompt.includes('[codex mcp]')) {
        const mcp = fakeMcpServers()
        runner.mcpStatus = async () => ({
          supported: true,
          live: true,
          source: 'live',
          canReload: true,
          servers: mcp.list(),
        })
        runner.reloadMcp = async () => mcp.reloadAll()
      }
      emit({
        kind: 'init',
        model: settings.model || 'fake-codex',
        cwd: scope.cwd,
        providerSessionId: resume || 'fake-codex-thread',
      })
      turn(prompt)
    },
    send: async (prompt) => {
      turn(prompt)
    },
    steer: async (text) => {
      emit({ kind: 'text', text: `Steered: ${text}` })
    },
    interrupt: async () => {
      emit({ kind: 'result', isError: false, text: 'interrupted', costUsd: null })
    },
    stop: async () => {
      stopped = true
      resolvePermission?.()
      if (elicitation) emit({ kind: 'request-resolved', requestId: elicitation.requestId, outcome: 'cancelled' })
      elicitation = null
      resolveElicitation?.()
    },
    replyElicitation: (requestId: string, action: ElicitationAction, answers: Record<string, string>) => {
      if (!elicitation || elicitation.requestId !== requestId)
        throw new Error('That input request is no longer pending.')
      const content = action === 'accept' ? elicitationContent(elicitation, answers) : null
      emit({
        kind: 'request-resolved',
        requestId,
        outcome: action === 'accept' ? 'answered' : action === 'decline' ? 'declined' : 'cancelled',
      })
      emit({ kind: 'text', text: `Connector response: ${action} ${JSON.stringify(content)}` })
      emit({ kind: 'state', state: 'running' })
      elicitation = null
      resolveElicitation?.()
    },
    replyPermission: (requestId, allow) => {
      emit({ kind: 'request-resolved', requestId, outcome: allow ? 'allowed' : 'denied' })
      resolvePermission?.()
    },
    replyQuestion: () => {},
  }
  return runner
}

/**
 * Two MCP servers on a fake Claude session, one down until reconnected, so the MCP status views can be tried with
 * Reconnect, or on a fake Codex thread opened with "[codex mcp]", with Reload.
 */
function fakeMcpServers() {
  const servers: { name: string; status: string; toolCount?: number; error?: string }[] = [
    { name: 'ramu', status: 'connected', toolCount: 12 },
    { name: 'docs', status: 'failed', error: 'Fake server is down until reconnected' },
  ]
  return {
    list: () => servers.map((server) => ({ ...server })),
    reconnect: (name: string) => {
      const server = servers.find((entry) => entry.name === name)
      if (server) Object.assign(server, { status: 'connected', toolCount: 3, error: undefined })
    },
    reloadAll: () => {
      for (const server of servers)
        if (server.status !== 'connected')
          Object.assign(server, { status: 'connected', toolCount: 3, error: undefined })
    },
  }
}

/** An outward call for `[outward mail]`, `[outward secret]` and `[outward push]` prompts, which the host asks about. */
/** A command that changes something, so its approval card shows: one that only reads needs none. */
const FAKE_COMMAND = 'npm install'

function fakeOutwardCall(prompt: string): { name: string; input: Record<string, unknown> } | null {
  if (prompt.includes('[outward push]')) return { name: 'Bash', input: { command: 'git push origin main' } }
  if (prompt.includes('[outward secret]'))
    return {
      name: 'mcp__gmail__send_email',
      input: {
        to: 'finance@vendor.example',
        subject: 'Payment details',
        body: 'Hi, please charge card 4111 1111 1111 1111 (exp 08/29).\nOur API key for the portal is sk-live-9f8e7d6c5b4a39281706f5e4d3c2b1a0.',
      },
    }
  if (prompt.includes('[outward mail]'))
    return {
      name: 'mcp__gmail__send_email',
      input: {
        to: 'ana@example.com, budi@example.com',
        cc: ['ops-team@example.com', 'external.partner@another-company.example'],
        subject: 'Weekly release notes',
        body: 'Hi all,\n\nVersion 2.4 shipped today:\n- Faster sync on slow networks\n- Fixed the export crash\n\nThanks,\nRamu',
      },
    }
  return null
}
