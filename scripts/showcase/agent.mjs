// The scripted agent, in place of the test agent (see preload.mjs): it plays the steps of story.mjs through the same
// events, tools and transcript a real agent goes through, and uses no model.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { until } from './cues.mjs'
import { ARTIFACT_THREAD, PERSON, PROJECT_STEPS, THREADS } from './story.mjs'

const original = await import(new URL(import.meta.url).searchParams.get('from'))
const server = createRequire(join(resolve(import.meta.dirname, '../..'), 'apps/server/package.json'))
const load = (name) => import(pathToFileURL(server.resolve(name)).href)
const { Client } = await load('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = await load('@modelcontextprotocol/sdk/client/streamableHttp.js')

export const { fakeCodex } = original
/** Titles are the story's, so nothing the agent is asked in the background shows up as a thread's name. */
export const fakeAnalysis = (prompt) =>
  /^(?:chat-title|project-name):/.test(prompt) ? titleFor(prompt) : original.fakeAnalysis(prompt)
const titleFor = (prompt) =>
  prompt.includes(ARTIFACT_THREAD.message) ? ARTIFACT_THREAD.title : original.fakeAnalysis(prompt)

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', `user.name=${PERSON.name}`, '-c', `user.email=${PERSON.email}`, ...args], {
    cwd,
    encoding: 'utf8',
  }).trim()

function stepsFor(text) {
  const thread = Object.values(THREADS).find((each) => text.startsWith(each.prompt))
  if (thread) return thread.steps
  if (text.includes(ARTIFACT_THREAD.message)) return ARTIFACT_THREAD.steps
  return text.includes('open pull requests.') ? PROJECT_STEPS.first : PROJECT_STEPS.report
}

async function callRamu(options, name, args) {
  const { url, headers } = options.mcpServers.ramu
  const client = new Client({ name: 'showcase', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
  try {
    const exposed = (await client.listTools()).tools.some((tool) => tool.name === name)
    const request = exposed ? { name, arguments: args } : { name: 'tool_invoke', arguments: { name, arguments: args } }
    // A question waits for the person, however long the pictures take.
    const reply = await client.callTool(request, undefined, { timeout: 600_000 })
    const text = reply.content.map((block) => block.text ?? '').join('')
    if (reply.isError) throw new Error(`${name}: ${text}`)
    return text
  } finally {
    await client.close()
  }
}

async function* play(steps, options) {
  // A worktree thread works in a folder that holds its repository's checkout.
  const repository = Object.values(THREADS).find((thread) => thread.steps === steps)?.repository
  const cwd = repository ? join(options.cwd, repository) : options.cwd
  const assistant = (content) => ({
    type: 'assistant',
    uuid: randomUUID(),
    parent_tool_use_id: null,
    message: { id: randomUUID(), content: [content] },
  })
  const result = (id, content) => ({
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
  })
  for (const step of steps) {
    await delay(60)
    if (step.say) yield assistant({ type: 'text', text: step.say })
    else if (step.commit) git(cwd, 'commit', '-qam', step.commit)
    else if (step.push) {
      const branch = git(cwd, 'branch', '--show-current')
      git(cwd, 'push', '-q', '-u', 'origin', branch)
      appendFileSync(process.env.SHOWCASE_PUSHED, `${branch} ${git(cwd, 'rev-parse', 'HEAD')}\n`)
    } else if (step.write) {
      const id = randomUUID()
      yield assistant({
        type: 'tool_use',
        id,
        name: 'Write',
        input: { file_path: join(cwd, step.write), content: step.content },
      })
      mkdirSync(dirname(join(cwd, step.write)), { recursive: true })
      writeFileSync(join(cwd, step.write), step.content)
      git(cwd, 'add', step.write)
      yield result(id, `Wrote ${step.write}`)
    } else if (step.ramu) {
      const id = randomUUID()
      yield assistant({ type: 'tool_use', id, name: `mcp__ramu__${step.ramu}`, input: step.arguments })
      yield result(id, await callRamu(options, step.ramu, step.arguments))
    } else if (step.tool) {
      const id = randomUUID()
      yield assistant({ type: 'tool_use', id, name: step.tool, input: step.input })
      if (step.until) await until(step.until)
      yield result(id, step.output)
    } else if (step.until) await until(step.until)
  }
  yield { type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 }
}

export const fakeQuery = ({ prompt, options }) => {
  async function* run() {
    yield { type: 'system', subtype: 'init', session_id: randomUUID(), model: 'fake-claude', cwd: options.cwd }
    for await (const message of prompt) {
      const { content } = message.message
      const text = typeof content === 'string' ? content : content.map((block) => block.text ?? '').join('\n')
      try {
        yield* play(stepsFor(text), options)
      } catch (error) {
        console.error('showcase agent', options.cwd, text.slice(0, 300), error)
        yield { type: 'result', subtype: 'success', is_error: true, result: String(error), total_cost_usd: 0 }
      }
    }
  }
  let used = 21_000
  return Object.assign(run(), {
    interrupt: async () => undefined,
    mcpServerStatus: async () => [{ name: 'ramu', status: 'connected' }],
    reconnectMcpServer: async () => undefined,
    backgroundTasks: async () => true,
    getContextUsage: async () => ({ totalTokens: (used += 9_000), maxTokens: 200_000, percentage: 0 }),
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({
      subscription_type: 'max',
      rate_limits: null,
    }),
    stopTask: async () => undefined,
  })
}
