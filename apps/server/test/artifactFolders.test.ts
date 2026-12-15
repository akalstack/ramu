import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, expect, it } from 'vitest'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { openDb, type Db } from '../src/db'
import { ToolRegistry } from '../src/agent/toolRegistry'
import { servedDocument } from '../src/interactive/folders'
import { InteractiveStore } from '../src/interactive/store'
import { PageStore } from '../src/interactive/pages'
import { PublicPages } from '../src/interactive/publicPages'
import { interactiveBrowserPath, previewInteractive } from '../src/interactive/preview'
import { registerInteractiveTools } from '../src/interactive/tools'
import { testFolders } from './fixtures/artifactFolders'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const step of cleanup.splice(0)) step()
})
const temp = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), name))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/**
 * A React expense tracker as a thread leaves it in its folder: sources, a package.json saying how it builds, and the
 * build its own esbuild run wrote to dist/.
 */
async function expenseTracker(folder: string, title = 'Expenses') {
  mkdirSync(join(folder, 'src'), { recursive: true })
  writeFileSync(
    join(folder, 'package.json'),
    JSON.stringify({ scripts: { build: 'esbuild src/main.jsx --bundle --format=esm --outdir=dist' } }),
  )
  writeFileSync(join(folder, 'README.md'), 'Run npm install, then npm run build.\n')
  writeFileSync(join(folder, 'src', 'app.css'), '.total{font-weight:600}')
  writeFileSync(
    join(folder, 'src', 'main.jsx'),
    `import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import './app.css'
function Tracker() {
  const [amount, setAmount] = useState('')
  const [spent, setSpent] = useState([])
  return (
    <main>
      <h2>${title}</h2>
      <label>Amount <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <button onClick={() => { setSpent([...spent, Number(amount)]); setAmount('') }}>Add</button>
      <p className="total">Total: {spent.reduce((a, b) => a + b, 0)}</p>
    </main>
  )
}
createRoot(document.getElementById('root')).render(<Tracker />)`,
  )
  mkdirSync(join(folder, 'dist'), { recursive: true })
  writeFileSync(
    join(folder, 'dist', 'index.html'),
    '<!doctype html><html><head><link rel="stylesheet" href="/main.css"><script type="module" crossorigin src="/main.js"></script></head><body><div id="root"></div></body></html>',
  )
  await build({
    entryPoints: [join(folder, 'src', 'main.jsx')],
    bundle: true,
    format: 'esm',
    jsx: 'automatic',
    minify: true,
    outdir: join(folder, 'dist'),
    define: { 'process.env.NODE_ENV': '"production"' },
    nodePaths: [join(import.meta.dirname, '..', '..', '..', 'node_modules')],
    logLevel: 'silent',
  })
  // Installed packages stay beside the sources but never reach the artifact's folder.
  mkdirSync(join(folder, 'node_modules', 'left-pad'), { recursive: true })
  writeFileSync(join(folder, 'node_modules', 'left-pad', 'index.js'), '')
}

function setup(previewer?: ConstructorParameters<typeof InteractiveStore>[3]) {
  const db: Db = openDb(':memory:')
  cleanup.push(() => db.close())
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','P',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','T','current','idle',0); INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('s','t','codex','/tmp','idle',0)",
  )
  const folders = testFolders()
  cleanup.push(() => rmSync(folders.root, { recursive: true, force: true }))
  const interactive = new InteractiveStore(
    db,
    folders,
    () => {},
    previewer ??
      (async () => ({ screenshot: 'data:image/png;base64,AA==', height: 400, checks: [], errors: [] as string[] })),
  )
  const pages = new PageStore(db, interactive)
  const thread = temp('ramu-thread-')
  const registry = new ToolRegistry(new McpServer({ name: 'test', version: '1' }), true)
  registerInteractiveTools(registry.server, interactive, 's', {
    pages,
    ai: {} as never,
    projectId: () => null,
    projectNamed: () => 'p',
    folder: () => thread,
  })
  const extra = { signal: new AbortController().signal } as Parameters<typeof registry.invoke>[2]
  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = await registry.invoke(tool, args, extra)
    const text = (result.content[0] as { text: string }).text
    if (result.isError) throw new Error(text)
    return JSON.parse(text) as Record<string, unknown>
  }
  return { pages, folders, thread, call }
}

const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' })

it('builds a React app in a folder, keeps each version as a commit in the artifact’s own folder and serves it', async () => {
  const { pages, folders, thread, call } = setup()
  await expenseTracker(join(thread, 'expenses'))

  const preview = await call('artifact_preview', { folder: 'expenses', title: 'Expenses', summary: 'Spending' })
  expect(preview.errors).toEqual([])
  const shown = await call('artifact_show', { previewId: preview.id, title: 'Expenses', icon: '💸' })
  const artifact = shown.artifact as ArtifactInfo

  // What the frame runs is the build, placed in one document: no file it would have to fetch is left.
  const document = pages.document(artifact.id)
  expect(document.reference.built).toBe(true)
  expect(document.html).toContain('<style>.total{font-weight:600}')
  expect(document.html).toMatch(/<script type="module">.*createRoot/s)
  expect(document.html).not.toMatch(/src="\/main\.js"|href="\/main\.css"/)
  expect(document.files?.map((file) => file.path)).toEqual(['index.html', 'main.css', 'main.js'])

  // The artifact's folder is a repository with the sources and build, without installed packages.
  const folder = pages.folder(artifact.id)
  expect(folder).toBe(folders.path(artifact.id))
  expect(readFileSync(join(folder, 'src', 'main.jsx'), 'utf8')).toContain('useState')
  expect(existsSync(join(folder, 'node_modules'))).toBe(false)
  expect(git(folder, 'rev-parse', 'v1').trim()).toBe(document.reference.commit)
  expect(git(folder, 'ls-files').split('\n')).toEqual(
    expect.arrayContaining(['README.md', 'package.json', 'src/main.jsx', 'dist/main.js']),
  )
  const got = await call('artifact_get', { id: artifact.id })
  expect(got.folder).toBe(folder)
  expect(JSON.stringify(got.document)).not.toContain('createRoot')

  // The next version is built in the artifact's own folder, and restoring v1 brings its sources back too.
  await expenseTracker(folder, 'Monthly expenses')
  const revised = await call('artifact_preview', {
    folder,
    title: 'Expenses',
    summary: 'Spending',
    previous: { id: artifact.id, version: 1 },
  })
  await call('artifact_show', { previewId: revised.id, artifact: artifact.id, changes: 'Names the month' })
  expect(pages.document(artifact.id, 2).html).toContain('Monthly expenses')
  expect(git(folder, 'log', '--format=%s').trim().split('\n')).toEqual(['Names the month', 'Expenses'])
  await pages.restoreVersion(artifact.id, 1)
  expect(readFileSync(join(folder, 'src', 'main.jsx'), 'utf8')).not.toContain('Monthly expenses')
  expect(git(folder, 'rev-parse', 'v3^{tree}')).toBe(git(folder, 'rev-parse', 'v1^{tree}'))

  // Duplicate starts another folder from this one; Delete removes it.
  const copy = await pages.duplicate(artifact.id)
  expect(readFileSync(join(pages.folder(copy.id), 'src', 'main.jsx'), 'utf8')).toContain('useState')
  await pages.delete(artifact.id)
  expect(existsSync(folder)).toBe(false)

  // It opens at its own address inside the same sandbox policy as on the desktop.
  const open = new PublicPages(
    pages,
    { read: () => [], write: () => {} },
    () =>
      ({
        use: () => {},
        stop: async () => {},
        status: () => ({ state: 'running', error: null }),
        address: () => 'https://abc.trycloudflare.com',
      }) as never,
  )
  await open.start(copy.id, { kind: 'quick' })
  cleanup.push(() => void open.stop(copy.id))
  const served = await fetch(`http://127.0.0.1:${open.port(copy.id)}/`)
  expect(served.headers.get('content-security-policy')).toContain('sandbox allow-scripts')
  expect(await served.text()).toContain('createRoot')
})

it('says what to do with a folder it cannot serve, and previews nothing outside the thread', async () => {
  const { thread, call } = setup()
  mkdirSync(join(thread, 'app'))
  writeFileSync(join(thread, 'app', 'package.json'), JSON.stringify({ scripts: { build: 'vite build' } }))
  await expect(call('artifact_preview', { folder: 'app', title: 'A', summary: 'S' })).rejects.toThrow('npm run build')
  const outside = temp('ramu-outside-')
  writeFileSync(join(outside, 'index.html'), '<p>Secret</p>')
  await expect(call('artifact_preview', { folder: outside, title: 'A', summary: 'S' })).rejects.toThrow(
    'inside your working folder',
  )
  writeFileSync(join(thread, 'app', 'dist.html'), '')
  mkdirSync(join(thread, 'big'))
  writeFileSync(join(thread, 'big', 'index.html'), '<p>Big</p>')
  writeFileSync(join(thread, 'big', 'video.mp4'), Buffer.alloc(6 * 1024 * 1024))
  await expect(call('artifact_preview', { folder: 'big', title: 'A', summary: 'S' })).rejects.toThrow('5 MB')
})

it('places a bundler’s stylesheets, scripts and the files they name inside one document', () => {
  const html = servedDocument([
    {
      path: 'index.html',
      content:
        '<link rel="modulepreload" href="/assets/chunk.js"><link rel="stylesheet" href="assets/app.css"><img src="./assets/logo.png" alt="Logo"><script type="module" crossorigin src="/assets/app.js"></script><script>const kept = "<p>not markup</p>"</script>',
    },
    { path: 'assets/app.css', content: '@import "./base.css"; body{background:url(./bg.svg)}' },
    { path: 'assets/base.css', content: 'h1{margin:0}' },
    { path: 'assets/bg.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    { path: 'assets/logo.png', content: 'iVBORw0KGgo=', encoding: 'base64' },
    { path: 'assets/app.js', content: 'const logo = "/assets/logo.png"; document.title = "</script>"' },
  ])
  expect(html).not.toContain('modulepreload')
  expect(html).toContain('<style>h1{margin:0} body{background:url(data:image/svg+xml;base64,')
  expect(html).toContain('<img src="data:image/png;base64,iVBORw0KGgo=" alt="Logo">')
  expect(html).toContain('<script type="module">const logo = ramuAsset("assets/logo.png")')
  expect(html).toContain('<script type="application/json" id="ramu-assets">{"assets/logo.png":"iVBORw0KGgo="}</script>')
  expect(html).toContain('document.title = "<\\/script>"')
  expect(html).toContain('<script>const kept = "<p>not markup</p>"</script>')
  expect(() => servedDocument([{ path: 'index.html', content: '<script src="missing.js"></script>' }])).toThrow(
    'does not serve',
  )
})

it.skipIf(!(await interactiveBrowserPath()))(
  'runs the built expense tracker in the isolated preview browser with no errors',
  { timeout: 60_000, retry: 2 },
  async () => {
    const { thread, call } = setup(previewInteractive)
    await expenseTracker(join(thread, 'expenses'))
    const preview = await call('artifact_preview', {
      folder: 'expenses',
      title: 'Expenses',
      summary: 'Spending',
      checks: [
        { action: 'fill', label: 'Amount', value: '12', expect: 'Total: 0' },
        { action: 'click', label: 'Add', expect: 'Total: 12' },
      ],
    })
    expect(preview.errors).toEqual([])
    expect((preview.checks as { passed: boolean }[]).every((check) => check.passed)).toBe(true)
  },
)

it('commits versions of one folder in the order they were asked for, even when they arrive at once', async () => {
  const folders = testFolders()
  cleanup.push(() => rmSync(folders.root, { recursive: true, force: true }))
  const page = (version: number) => ({ files: [{ path: 'index.html', content: `<p>v${version}</p>` }] })
  const versions = [1, 2, 3, 4, 5]
  const commits = await Promise.all(
    versions.map((version) => folders.commit('ledger', version, page(version), `Version ${version}`)),
  )
  const folder = folders.path('ledger')
  expect(git(folder, 'log', '--format=%s').trim().split('\n')).toEqual(
    versions.map((version) => `Version ${version}`).reverse(),
  )
  for (const version of versions) expect(git(folder, 'rev-parse', `v${version}`).trim()).toBe(commits[version - 1])
  expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe('<p>v5</p>')

  // A restore asked for beside a new version waits for it, and brings the older version back whole.
  await Promise.all([
    folders.commit('ledger', 6, page(6), 'Version 6'),
    folders.commit('ledger', 7, { ...page(7), restore: 2 }, 'Restored v2'),
  ])
  expect(git(folder, 'rev-parse', 'v7^{tree}')).toBe(git(folder, 'rev-parse', 'v2^{tree}'))

  // A removal asked for after a commit runs after it, so the commit does not bring the folder back.
  await Promise.all([folders.commit('ledger', 8, page(8), 'Version 8'), folders.remove('ledger')])
  expect(existsSync(folder)).toBe(false)
})
