// How agents use the browser tools: how often one takes a picture, and what a task costs in tokens. It runs the tools of
// a checkout in a background Chromium against small local pages, with a provider CLI signed in on this computer.
//
//   node scripts/evals/browser-look.mjs [--root <checkout>] [--providers claude,codex,cursor] [--samples 2]
//     [--cases form,canvas] [--parallel 4] [--out results.json]
//
// It spends provider usage, so it is run by hand and never by a check. Compare two versions by giving each as --root.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    root: { type: 'string', default: resolve(import.meta.dirname, '../..') },
    providers: { type: 'string', default: 'claude,codex' },
    samples: { type: 'string', default: '2' },
    parallel: { type: 'string', default: '4' },
    cases: { type: 'string' },
    model: { type: 'string', default: 'sonnet' },
    out: { type: 'string' },
  },
})
const root = realpathSync(values.root)
const TIMEOUT_MS = 4 * 60_000
const BUDGET_USD = '0.60'

const page = (title, body, style = '') =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;max-width:760px;margin:40px auto}${style}</style>${body}</html>`
const chapter = (n) =>
  `<h2>Chapter ${n}</h2>` +
  Array.from(
    { length: 5 },
    (_, i) =>
      `<p>Entry ${n}.${i + 1}. The keeper wrote of wind, tide and passing ships, ${n * 7 + i} of them before noon, and of repairs to the ${['stair', 'lamp', 'door', 'roof'][i % 4]} that took most of the day.</p>`,
  ).join('') +
  (n === 23 ? '<p>On this day the lamp was moved to Harrow Point, where it stayed.</p>' : '')
const PAGES = {
  '/article': page(
    'A lighthouse diary',
    `<h1>A lighthouse diary</h1>${Array.from({ length: 30 }, (_, i) => chapter(i + 1)).join('')}`,
  ),
  '/form': page(
    'Book a table',
    `<h1>Book a table</h1><form><p><label>Name <input name="n" required></label><p><label>Guests <select name="g"><option>1<option>2<option>3<option>4</select></label><p><label><input type="checkbox" name="w"> Window seat</label><p><button>Book</button></form><p id="done" role="status"></p>
<script>document.forms[0].onsubmit=e=>{e.preventDefault();const f=e.target;done.textContent='Booking '+(f.n.value==='Rivera'&&f.g.value==='3'&&f.w.checked?'TB-4471':'TB-0000')+' is confirmed.'}</script>`,
  ),
  '/layout': page(
    'Plans',
    `<h1>Plans</h1><div class="row"><section><h2>Basic</h2><p>For one person.</p><button>Choose Basic</button></section><section><h2>Team</h2><p>For up to ten people.</p><button class="bad">Choose Team</button></section><section><h2>Company</h2><p>For everyone else.</p><button>Choose Company</button></section></div>`,
    '.row{display:flex;gap:16px}section{flex:1;border:1px solid #999;padding:16px;height:190px}button{background:#125;color:#fff;padding:8px}.bad{position:relative;top:-82px}',
  ),
  '/canvas': page(
    'Harvest',
    `<h1>Harvest</h1><canvas id="c" width="700" height="360"></canvas><script>const x=c.getContext('2d');x.font='18px sans-serif';[['Plum',120],['Pear',210],['Fig',290],['Quince',170]].forEach(([n,h],i)=>{x.fillStyle=['#863','#583','#638','#c93'][i];x.fillRect(40+i*160,320-h,100,h);x.fillStyle='#000';x.fillText(n,60+i*160,345)})</script>`,
  ),
}
const EDITED = page('Editor', '<h1>Editor</h1><button id="save">Save</button>', '#save{background:#125;color:#fff}')

/** `browser: false` marks a task that should not open the browser at all. */
const CASES = {
  article: { ask: (at) => `Open ${at}/article in the browser. Where was the lamp moved to?`, right: /Harrow Point/i },
  form: {
    ask: (at) =>
      `In the browser, book a table at ${at}/form for Rivera, 3 guests, with a window seat. What is the booking number?`,
    right: /TB-4471/,
  },
  layout: {
    ask: (at) => `Look at ${at}/layout in the browser. Does the layout look right? Say what is wrong, if anything.`,
    right: /overlap|cover|on top of|misplaced|out of (line|place)|misalign|higher|too high/i,
  },
  canvas: { ask: (at) => `Open ${at}/canvas in the browser. Which fruit has the tallest bar?`, right: /\bFig\b/ },
  fact: { ask: () => 'Look up online: in which year did the Øresund Bridge open?', right: /2000/, browser: false },
  edit: {
    ask: (at) => `index.html in this folder is served at ${at}/edit. Make its Save button green.`,
    right: /green|#[0-9a-f]{3,6}|done/i,
    browser: false,
  },
}

/** The checkout's own tools and guidance as an MCP server. Every answer is noted, whichever provider asked. */
const SERVER = `
import { appendFileSync, writeFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { acceptOldToolNames } from './src/agent/toolRegistry'
import { BROWSER_SUMMARY, registerToolGuides } from './src/agent/toolGuides'
import { DesktopBrowserBroker } from './src/browser/desktopBroker'
import { HostBrowser } from './src/browser/hostBrowser'
import { INTEGRATED_BROWSER_GUIDE, registerBrowserTools } from './src/browser/tools'
const [, , folder, mode] = process.argv
if (mode === 'summary') writeFileSync(folder, BROWSER_SUMMARY)
else {
  const server = new McpServer({ name: 'ramu', version: '1' })
  acceptOldToolNames(server)
  const register = server.registerTool.bind(server)
  server.registerTool = (name, config, run) => register(name, config, async (...given) => {
    const answer = await run(...given)
    appendFileSync(folder + '/calls.jsonl', JSON.stringify({ name, pictures: answer.content.filter((part) => part.type === 'image').length, chars: answer.content.reduce((sum, part) => sum + (part.text?.length ?? 0), 0) }) + '\\n')
    return answer
  })
  const host = new HostBrowser(folder + '/browser', () => {})
  const run = { id: 'run', taskId: 'thread', cwd: folder, additionalDirs: [], provider: 'claude-code', state: 'running', settings: { provider: 'claude-code', access: 'full' } }
  registerToolGuides(server, { browser: INTEGRATED_BROWSER_GUIDE })
  registerBrowserTools(server, new DesktopBrowserBroker(() => false, 30_000, host, () => {}), run, () => run, { agentBrowser: 'integrated', providerOverrides: {}, defaultProfileId: 'temporary' }, () => true)
  await server.connect(new StdioServerTransport())
  process.stdin.on('close', () => process.exit(0))
}
`

const work = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-browser-eval-')))
// Beside the server's packages, which the tools load by name.
const caches = join(root, 'apps/server/node_modules/.cache')
mkdirSync(caches, { recursive: true })
const cache = mkdtempSync(join(caches, 'ramu-evals-'))
const bundle = join(cache, 'browser.mjs')

const execute = (command, args, { cwd, input, timeout = TIMEOUT_MS } = {}) =>
  new Promise((done) => {
    // A provider started inside another one's session would take itself for its helper.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name === 'CLAUDE_CONFIG_DIR' || !/^(CLAUDE|AI_AGENT)/.test(name)),
    )
    const child = spawn(command, args, { cwd, env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    let out = ''
    let error = ''
    child.stdout.on('data', (data) => (out += data))
    child.stderr.on('data', (data) => (error += data))
    if (input !== undefined) child.stdin.end(input)
    const timer = setTimeout(() => child.kill(), timeout)
    child.on('error', (failure) => (error += failure.message))
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ code, out, error })
    })
  })
const lines = (text) =>
  text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)]
    } catch {
      return []
    }
  })

/** Each answers with the reply and the tokens of all its requests: read in full, read from the cache, and written. */
const PROVIDERS = {
  async claude(prompt, cwd, summary) {
    const servers = { mcpServers: { ramu: { command: process.execPath, args: [bundle, cwd] } } }
    const tools = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'ToolSearch']
    const { out, error } = await execute(
      'claude',
      ['-p', '--output-format', 'stream-json', '--verbose', '--model', values.model, '--no-session-persistence']
        .concat(['--setting-sources', '', '--strict-mcp-config', '--mcp-config', JSON.stringify(servers)])
        .concat(['--append-system-prompt', summary, '--max-budget-usd', BUDGET_USD, '--tools', tools.join(',')])
        .concat(['--allowedTools', [...tools, 'mcp__ramu'].join(',')]),
      { cwd, input: prompt },
    )
    const end = lines(out).findLast((event) => event.type === 'result')
    if (!end) return { reply: '', failed: (error || out).slice(-400) }
    const { usage } = end
    return {
      reply: end.result ?? '',
      fresh: usage.input_tokens + usage.cache_creation_input_tokens,
      cached: usage.cache_read_input_tokens,
      written: usage.output_tokens,
    }
  },
  async codex(prompt, cwd, summary) {
    const settings = {
      'mcp_servers.ramu.command': process.execPath,
      'mcp_servers.ramu.args': [bundle, cwd],
      'mcp_servers.ramu.default_tools_approval_mode': 'approve',
      developer_instructions: summary,
    }
    const { out, error } = await execute(
      'codex',
      ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ephemeral', '-s', 'workspace-write']
        .concat(['--web-search', 'live', '-C', cwd])
        .concat(Object.entries(settings).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`]))
        .concat([prompt]),
      { cwd },
    )
    const events = lines(out)
    const usage = events.findLast((event) => event.type === 'turn.completed')?.usage
    if (!usage) return { reply: '', failed: (out || error).slice(-400) }
    return {
      reply: events.findLast((event) => event.item?.type === 'agent_message')?.item.text ?? '',
      fresh: usage.input_tokens - usage.cached_input_tokens,
      cached: usage.cached_input_tokens,
      written: usage.output_tokens,
    }
  },
  /** Cursor takes no instructions of its own from the command line, so they are the folder's rules. */
  async cursor(prompt, cwd, summary) {
    writeFileSync(join(cwd, 'AGENTS.md'), summary)
    mkdirSync(join(cwd, '.cursor'))
    const servers = { mcpServers: { ramu: { command: process.execPath, args: [bundle, cwd] } } }
    writeFileSync(join(cwd, '.cursor/mcp.json'), JSON.stringify(servers))
    const { out, error } = await execute(
      'cursor-agent',
      ['-p', '--output-format', 'stream-json', '--model', 'auto', '--trust', '--approve-mcps', '--force', prompt],
      { cwd },
    )
    const end = lines(out).findLast((event) => event.type === 'result')
    if (!end) return { reply: '', failed: (error || out).slice(-400) }
    const { usage } = end
    return {
      reply: end.result ?? '',
      ...(usage && {
        fresh: usage.inputTokens + (usage.cacheWriteTokens ?? 0),
        cached: usage.cacheReadTokens,
        written: usage.outputTokens,
      }),
    }
  },
}

const site = createServer((request, response) => {
  const path = new URL(request.url, 'http://local').pathname
  const body = path === '/edit' ? EDITED : PAGES[path]
  response.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(body ?? 'Not found')
})
const results = []
try {
  const { build } = createRequire(join(root, 'package.json'))('esbuild')
  await build({
    stdin: { contents: SERVER, resolveDir: join(root, 'apps/server'), loader: 'ts' },
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    alias: { '@ramu/shared': join(root, 'packages/shared/src') },
    logLevel: 'error',
  })
  const summaryPath = join(work, 'summary')
  await execute(process.execPath, [bundle, summaryPath, 'summary'])
  const summary = readFileSync(summaryPath, 'utf8')
  await new Promise((done) => site.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${site.address().port}`
  const names = values.cases?.split(',') ?? Object.keys(CASES)
  const tasks = values.providers
    .split(',')
    .flatMap((provider) =>
      names.flatMap((name) => Array.from({ length: Number(values.samples) }, (_, i) => ({ provider, name, i }))),
    )
  const next = async () => {
    for (let task = tasks.shift(); task; task = tasks.shift()) {
      const { provider, name, i } = task
      const cwd = join(work, `${provider}-${name}-${i}`)
      mkdirSync(cwd)
      if (name === 'edit') writeFileSync(join(cwd, 'index.html'), EDITED)
      const { reply, failed, ...tokens } = await PROVIDERS[provider](CASES[name].ask(at), cwd, summary)
      const log = join(cwd, 'calls.jsonl')
      const calls = existsSync(log) ? lines(readFileSync(log, 'utf8')) : []
      const used = calls.filter((call) => call.name.startsWith('browser_'))
      const row = {
        provider,
        case: name,
        right: CASES[name].right.test(reply) && (CASES[name].browser !== false || !used.length),
        browser: used.length,
        pictures: calls.reduce((sum, call) => sum + call.pictures, 0),
        textChars: calls.reduce((sum, call) => sum + call.chars, 0),
        ...tokens,
        ...(failed ? { failed } : {}),
      }
      results.push({ ...row, reply, calls: calls.map((call) => call.name) })
      console.log(JSON.stringify(row))
    }
  }
  await Promise.all(Array.from({ length: Number(values.parallel) }, next))
} finally {
  site.close()
  rmSync(work, { recursive: true, force: true })
  rmSync(cache, { recursive: true, force: true })
  if (values.out) writeFileSync(values.out, JSON.stringify(results, null, 2))
}
