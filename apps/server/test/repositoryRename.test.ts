import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project, Repository } from '@ramu/shared/types'
import type { RepositoryFolderPlan } from '@ramu/shared/workspace/repositoryRename'
import { openDb } from '../src/db'
import { registerWorkspaceHandlers } from '../src/ipc/handlers/workspace'
import { inWords } from '../src/ipc/repositoryRename'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'
import { claudeProjectFolder } from '../src/providers/adapters/claude-code'
import { resolveFileLink } from '../src/workspace/fileLinks'
import { recoverRepositoryRename, renamedFoldersNote } from '../src/workspace/repositoryFolder'
import { Workspace } from '../src/workspace/workspace'
import { removalsSettled } from '../src/workspace/worktreeRemoval'

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

let tmp: string
let from: string
let to: string
let db: ReturnType<typeof openDb>
let workspace: Workspace
let project: Project
let repo: Repository
let busy: Set<string>
let running: { taskId: string; what: string }[]
let serving: { taskId: string; port: number; process: string; name?: string; daemon?: string }[]
const env = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }

const agents = {
  list: () => [],
  folderInUse: (taskId: string) => busy.has(taskId),
  withWorkspaceReservation: async (_covers: string[], action: () => Promise<unknown>) => action(),
  restThreads: vi.fn(async () => {}),
}
const terminals = { runningIn: () => running, followFolder: vi.fn(), listBackground: () => [], listShells: () => [] }
const learning = { followFolder: vi.fn() }
const pullRequestWatches = { folderMoved: vi.fn() }
const send = vi.fn()

function call(name: string, ...args: unknown[]) {
  const method = registerWorkspaceHandlers({
    workspace,
    agents,
    terminals,
    learning,
    pullRequestWatches,
    servers: { list: async () => serving, leftovers: async () => [] },
    lock: new KeyedLock(),
    host: { userData: join(tmp, 'data'), send },
    watchers: { release() {} },
  } as unknown as HandlerContext)[name]!
  return method.run(...method.args.parse(args))
}
const rename = async (name: string, options?: { folder?: boolean; folderName?: string }) =>
  (await call('projects.rename', project.id, name, ...(options ? [options] : []))) as Project
const plan = (name: string, id = project.id) => {
  const { problem, ...places } = call('projects.folderRename', id, name) as RepositoryFolderPlan
  return { ...places, problem: problem && inWords(problem) }
}

function session(id: string, taskId: string, cwd: string, provider = 'claude-code', native: string | null = null) {
  db.prepare(
    `INSERT INTO agent_sessions (id, task_id, provider, cwd, additional_dirs, covers, state, created_at, provider_session_id)
     VALUES (?, ?, ?, ?, ?, ?, 'idle', 1, ?)`,
  ).run(id, taskId, provider, cwd, JSON.stringify([join(cwd, 'more')]), JSON.stringify([cwd]), native)
}
const rowOf = (id: string) =>
  db
    .prepare(
      'SELECT cwd, additional_dirs AS dirs, covers, provider_session_id AS native FROM agent_sessions WHERE id = ?',
    )
    .get(id)

async function thread(title: string, mode: 'current' | 'worktree' = 'current') {
  const task = await workspace.createTask({ projectId: project.id, title, mode })
  await workspace.setupTask(task.id)
  return task
}
/** Everything as it was before a rename that did not happen. */
const unchanged = () => {
  expect(workspace.getProject(project.id)).toMatchObject({ name: 'shop', root: from })
  expect(workspace.getRepository(repo.id)).toMatchObject({ name: 'shop', root: from })
  expect(readdirSync(tmp)).toContain('shop')
  expect(existsSync(join(tmp, 'store'))).toBe(false)
  expect(workspace.getAppState('repository-rename', null)).toBeNull()
}

beforeEach(async () => {
  vi.clearAllMocks()
  busy = new Set()
  running = []
  serving = []
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-repository-rename-')))
  process.env.CLAUDE_CONFIG_DIR = join(tmp, 'claude')
  process.env.CODEX_HOME = join(tmp, 'codex')
  mkdirSync(process.env.CLAUDE_CONFIG_DIR)
  mkdirSync(process.env.CODEX_HOME)
  from = join(tmp, 'shop')
  to = join(tmp, 'store')
  mkdirSync(from)
  git(from, 'init', '-q', '-b', 'main')
  writeFileSync(join(from, 'readme.md'), 'Shop\n')
  git(from, 'add', '.')
  git(from, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'One')
  git(from, 'remote', 'add', 'origin', 'https://example.com/acme/shop.git')
  db = openDb(':memory:')
  workspace = new Workspace(db, join(tmp, 'worktrees'))
  const added = await workspace.addProjectFromFolder(from)
  project = added.project
  repo = added.repositories[0]!
})
afterEach(async () => {
  await removalsSettled()
  db.close()
  rmSync(tmp, { recursive: true, force: true })
  for (const [key, value] of [
    ['CLAUDE_CONFIG_DIR', env.claude],
    ['CODEX_HOME', env.codex],
  ] as const)
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
})

describe('renaming a repository', () => {
  it('changes only the shown name unless the folder is asked for', async () => {
    expect(await rename('Corner store')).toMatchObject({ name: 'Corner store', root: from })
    expect(existsSync(from)).toBe(true)
  })

  it('takes the folder and every record of its path along, and leaves the remote alone', async () => {
    const task = await thread('Prices')
    session('s', task.id, from)
    session('sub', task.id, join(from, 'apps', 'web'))
    workspace.setAppState('merge-waits', [{ cwd: from, url: 'u' }, { cwd: `${from}-other` }])
    workspace.setAppState('links', { [join(from, '.claude', 'skills')]: { target: { cwd: from } } })
    db.prepare("INSERT INTO change_reviews (id, task_id, state, data, created_at) VALUES ('r', ?, 'ready', ?, 1)").run(
      task.id,
      JSON.stringify({ roots: [{ cwd: from }], diff: `about ${from}` }),
    )
    db.prepare("INSERT INTO change_review_summaries VALUES ('r', ?)").run(JSON.stringify({ roots: [{ cwd: from }] }))

    expect(plan('store')).toEqual({ from, to, problem: null })
    expect(await rename('store', { folder: true })).toMatchObject({ name: 'store', root: to })

    expect(existsSync(from)).toBe(false)
    expect(readFileSync(join(to, 'readme.md'), 'utf8')).toBe('Shop\n')
    expect(workspace.getRepository(repo.id)).toMatchObject({ name: 'store', root: to })
    expect(workspace.agentScope(task.id).cwd).toBe(to)
    expect(rowOf('s')).toMatchObject({
      cwd: to,
      dirs: JSON.stringify([join(to, 'more')]),
      covers: JSON.stringify([to]),
    })
    expect(rowOf('sub')).toMatchObject({ cwd: join(to, 'apps', 'web') })
    // A folder whose name only starts the same is another one.
    expect(workspace.getAppState('merge-waits', null)).toEqual([{ cwd: to, url: 'u' }, { cwd: `${from}-other` }])
    expect(workspace.getAppState('links', null)).toEqual({
      [join(to, '.claude', 'skills')]: { target: { cwd: to } },
    })
    const review = db.prepare("SELECT data FROM change_reviews WHERE id = 'r'").get() as { data: string }
    expect(JSON.parse(review.data)).toEqual({ roots: [{ cwd: to }], diff: `about ${from}` })
    const summary = db.prepare("SELECT summary FROM change_review_summaries WHERE id = 'r'").get() as {
      summary: string
    }
    expect(JSON.parse(summary.summary)).toEqual({ roots: [{ cwd: to }] })
    expect(git(to, 'remote', 'get-url', 'origin')).toBe('https://example.com/acme/shop.git')
    expect(agents.restThreads).toHaveBeenCalledWith([task.id])
    expect(terminals.followFolder).toHaveBeenCalledWith(null, from, to)
    expect(pullRequestWatches.folderMoved).toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith('workspace:changed', {})
  })

  it('keeps worktrees working both ways, with full and with relative paths, inside and outside the folder', async () => {
    const task = await thread('Billing', 'worktree')
    const outside = workspace.getBinding(task.id, repo.id).cwd
    const inside = join(from, '.trees', 'inner')
    git(from, 'worktree', 'add', '-q', '-b', 'inner', inside)
    const near = join(tmp, 'near')
    git(from, 'worktree', 'add', '-q', '-b', 'near', near)
    // As Git writes them with worktree.useRelativePaths.
    writeFileSync(join(near, '.git'), 'gitdir: ../shop/.git/worktrees/near\n')
    writeFileSync(join(from, '.git', 'worktrees', 'near', 'gitdir'), '../../../../near/.git\n')
    git(from, 'config', 'core.hooksPath', join(from, '.hooks'))

    await rename('store', { folder: true })

    for (const [cwd, branch] of [
      [outside, workspace.getBinding(task.id, repo.id).taskBranch!],
      [join(to, '.trees', 'inner'), 'inner'],
      [near, 'near'],
    ] as const) {
      expect(git(cwd, 'branch', '--show-current')).toBe(branch)
      expect(git(cwd, 'rev-parse', '--git-common-dir')).toContain('store')
    }
    expect(readFileSync(join(near, '.git'), 'utf8')).toBe('gitdir: ../store/.git/worktrees/near\n')
    const listed = git(to, 'worktree', 'list', '--porcelain')
    expect(listed).not.toContain('prunable')
    expect(listed).not.toContain(`${from}/`)
    expect(git(to, 'config', 'core.hooksPath')).toBe(join(to, '.hooks'))
    expect(workspace.getBinding(task.id, repo.id).cwd).toBe(outside)
  })

  it("changes only the letters' case where the disk ignores it", async () => {
    if (!existsSync(join(tmp, 'SHOP'))) return
    expect(plan('Shop').problem).toBeNull()
    expect(await rename('Shop', { folder: true })).toMatchObject({ name: 'Shop', root: join(tmp, 'Shop') })
    expect(readdirSync(tmp)).toContain('Shop')
    expect(readdirSync(tmp)).not.toContain('shop')
  })

  it('is undone whole, with the folder and the shown name it had', async () => {
    await rename('My shop')
    const task = await thread('Billing', 'worktree')
    await rename('store', { folder: true })
    await rename('My shop', { folder: true, folderName: 'shop' })
    expect(workspace.getProject(project.id)).toMatchObject({ name: 'My shop', root: from })
    expect(workspace.getRepository(repo.id).name).toBe('shop')
    expect(git(workspace.getBinding(task.id, repo.id).cwd, 'status', '--porcelain')).toBe('')
  })
})

describe('a thread after its repository was renamed', () => {
  const native = '0b6c1a52-3333-4c3e-9d6f-2a8e5d7c9f10'
  const transcript = (folder: string) =>
    join(process.env.CLAUDE_CONFIG_DIR!, 'projects', claudeProjectFolder(folder)!, `${native}.jsonl`)

  it('resumes its provider session there, and starts anew only where the provider lost it', async () => {
    const task = await thread('Prices')
    session('kept', task.id, from, 'claude-code', native)
    session('lost', task.id, from, 'claude-code', 'not-on-disk')
    mkdirSync(join(transcript(from), '..'), { recursive: true })
    writeFileSync(transcript(from), '{"type":"user"}\n')
    await rename('store', { folder: true })
    expect(readFileSync(transcript(to), 'utf8')).toContain('user')
    expect(rowOf('kept')).toMatchObject({ cwd: to, native })
    expect(rowOf('lost')).toMatchObject({ cwd: to, native: null })
    // What it wrote since goes back with it.
    writeFileSync(transcript(to), '{"type":"user"}\n{"type":"assistant"}\n')
    await rename('shop', { folder: true })
    expect(readFileSync(transcript(from), 'utf8')).toContain('assistant')
    expect(rowOf('kept')).toMatchObject({ cwd: from, native })
  })

  it('finds what old links and mentions name, and tells its agent of the new folder', async () => {
    const task = await thread('Prices')
    await rename('store', { folder: true })
    const found = { repoId: repo.id, path: 'readme.md' }
    expect(await resolveFileLink(workspace, task.id, join(from, 'readme.md'))).toMatchObject(found)
    expect(await resolveFileLink(workspace, task.id, 'shop/readme.md')).toMatchObject(found)
    expect(renamedFoldersNote(db, [to], 1)).toContain(`${from} was renamed to ${to}`)
    // One that started since never knew the old name.
    expect(renamedFoldersNote(db, [to], Date.now() + 1000)).toBeUndefined()
    await rename('shop', { folder: true })
    expect(renamedFoldersNote(db, [from], 1)).toContain(`${to} was renamed to ${from}`)
    expect(await resolveFileLink(workspace, task.id, join(from, 'readme.md'))).toMatchObject(found)
  })

  it("keeps the folder's trust and tools in the provider's own settings", async () => {
    const task = await thread('Prices')
    session('claude', task.id, from)
    session('codex', task.id, from, 'codex')
    const claude = join(process.env.CLAUDE_CONFIG_DIR!, '.claude.json')
    const codex = join(process.env.CODEX_HOME!, 'config.toml')
    writeFileSync(claude, JSON.stringify({ theme: 'dark', projects: { [from]: { hasTrustDialogAccepted: true } } }))
    writeFileSync(codex, `model = "x"\n\n[projects."${from}"]\ntrust_level = "trusted"\n`)
    const memory = (folder: string) =>
      join(process.env.CLAUDE_CONFIG_DIR!, 'projects', claudeProjectFolder(folder)!, 'memory')
    mkdirSync(memory(from), { recursive: true })
    writeFileSync(join(memory(from), 'MEMORY.md'), 'Prices are in cents.')
    await rename('store', { folder: true })
    expect(readFileSync(join(memory(to), 'MEMORY.md'), 'utf8')).toContain('cents')
    expect(JSON.parse(readFileSync(claude, 'utf8'))).toEqual({
      theme: 'dark',
      projects: { [from]: { hasTrustDialogAccepted: true }, [to]: { hasTrustDialogAccepted: true } },
    })
    expect(readFileSync(codex, 'utf8')).toBe(
      `model = "x"\n\n[projects."${from}"]\ntrust_level = "trusted"\n\n[projects."${to}"]\ntrust_level = "trusted"\n`,
    )
  })
})

describe('a folder that may not be renamed', () => {
  it('is refused while something works in it or a worktree, by name', async () => {
    const task = await thread('Billing', 'worktree')
    busy.add(task.id)
    await expect(rename('store', { folder: true })).rejects.toThrow('the thread “Billing”')
    busy.clear()
    running = [{ taskId: task.id, what: 'pnpm dev' }]
    await expect(rename('store', { folder: true })).rejects.toThrow('pnpm dev in “Billing”')
    running = []
    serving = [{ taskId: task.id, port: 5173, process: 'node', name: 'web · dev' }]
    await expect(rename('store', { folder: true })).rejects.toThrow('web · dev on port 5173')
    unchanged()
    // A build tool's resting daemon holds nothing there.
    serving = [{ taskId: task.id, port: 5173, process: 'java', daemon: 'Gradle daemon' }]
    expect(await rename('store', { folder: true })).toMatchObject({ root: to })
  })

  it('is refused when an agent starts while its threads are put to rest', async () => {
    const task = await thread('Prices')
    session('s', task.id, from)
    agents.restThreads.mockImplementationOnce(async () => void busy.add(task.id))
    await expect(rename('store', { folder: true })).rejects.toThrow('still working')
    unchanged()
  })

  it('is refused for a taken or unsafe name, a link, a worktree and a folder with another repository', async () => {
    mkdirSync(join(tmp, 'taken'))
    await expect(rename('taken', { folder: true })).rejects.toThrow('already exists')
    for (const name of ['../out', 'a/b', '.hidden', 'con', '-rf', 'what?'])
      expect(plan(name).problem).toContain('not a safe folder name')
    // Spaces are fine, and a name alone may hold anything.
    expect(plan('Corner store').problem).toBeNull()

    const inner = join(from, 'packages', 'inner')
    mkdirSync(inner, { recursive: true })
    git(inner, 'init', '-q')
    const nested = await workspace.addProjectFromFolder(inner)
    expect(plan('store').problem).toContain('also holds the repository “inner”')
    expect(plan('core', nested.project.id).problem).toContain('lies inside the repository “shop”')
    db.prepare('DELETE FROM repositories WHERE project_id = ?').run(nested.project.id)
    workspace.removeProject(nested.project.id)

    git(from, 'worktree', 'add', '-q', '-b', 'side', join(tmp, 'side'))
    const at = (path: string) => {
      db.prepare('UPDATE projects SET root = ? WHERE id = ?').run(path, project.id)
      db.prepare('UPDATE repositories SET root = ? WHERE id = ?').run(path, repo.id)
      return plan('store').problem
    }
    expect(at(join(tmp, 'side'))).toContain('a worktree or submodule')
    symlinkSync(from, join(tmp, 'link'))
    expect(at(join(tmp, 'link'))).toContain('a link to another folder')
    expect(at(join(tmp, 'gone'))).toContain('is not there')
    expect(at(from)).toBeNull()
    mkdirSync(join(from, 'data'))
    renameSync(from, join(tmp, 'data'))
    expect(at(join(tmp, 'data'))).toContain('Ramu itself runs from')
    renameSync(join(tmp, 'data'), from)
  })
})

describe('a rename that fails or stops halfway', () => {
  it('is put back when the records cannot follow', async () => {
    const task = await thread('Billing', 'worktree')
    const { cwd } = workspace.getBinding(task.id, repo.id)
    db.exec(
      "CREATE TRIGGER refuse BEFORE UPDATE OF name ON projects BEGIN SELECT RAISE(ABORT, 'the disk is full'); END",
    )
    await expect(rename('store', { folder: true })).rejects.toThrow('the disk is full')
    unchanged()
    expect(git(cwd, 'status', '--porcelain')).toBe('')
  })

  it('is put back when a worktree cannot be pointed at the new folder', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return
    const task = await thread('Billing', 'worktree')
    const { cwd } = workspace.getBinding(task.id, repo.id)
    chmodSync(cwd, 0o500)
    try {
      await expect(rename('store', { folder: true })).rejects.toThrow()
    } finally {
      chmodSync(cwd, 0o700)
    }
    unchanged()
    expect(git(cwd, 'status', '--porcelain')).toBe('')
  })

  it('is put back at the next start after a crash', async () => {
    const task = await thread('Billing', 'worktree')
    const { cwd } = workspace.getBinding(task.id, repo.id)
    const stop = new Error('stopped')
    // The host stops between the worktrees and the records: the note stays and nothing is put back.
    const exec = db.exec.bind(db)
    let journal: string | undefined
    vi.spyOn(db, 'exec').mockImplementation((sql: string) => {
      if (sql !== 'BEGIN IMMEDIATE') return exec(sql)
      journal = (db.prepare("SELECT value FROM app_state WHERE key = 'repository-rename'").get() as { value: string })
        .value
      throw stop
    })
    await expect(rename('store', { folder: true })).rejects.toThrow('stopped')
    vi.restoreAllMocks()
    renameSync(from, to)
    writeFileSync(join(cwd, '.git'), readFileSync(join(cwd, '.git'), 'utf8').replace(from, to))
    workspace.setAppState('repository-rename', JSON.parse(journal!))

    recoverRepositoryRename(db)
    unchanged()
    expect(git(cwd, 'status', '--porcelain')).toBe('')
    // A start with nothing under way changes nothing.
    recoverRepositoryRename(db)
    unchanged()
  })
})
