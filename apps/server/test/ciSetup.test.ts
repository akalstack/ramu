import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerCiHandlers } from '../src/ipc/handlers/ci'
import type { HandlerContext } from '../src/ipc/types'
import { forgeRemoteOf, requireCheck } from '../src/workspace/forge'
import { requirePipeline } from '../src/workspace/forge/gitlab'
import { kindOfOrigin } from '../src/workspace/forge/route'
import {
  CREATED_REPOSITORIES,
  applyPendingCiProtection,
  checkoutCi,
  ciPreview,
  noteCreatedRepository,
  queueCiProtection,
} from '../src/workspace/ci/setup'
import { registerCiTools } from '../src/workspace/ci/tools'

vi.mock('../src/workspace/forge', () => ({
  forgeRemoteOf: vi.fn(async () => ({ origin: 'github.com', protocol: 'https', owner: 'acme', repo: 'shop' })),
  requireCheck: vi.fn(async () => 'required'),
}))
vi.mock('../src/workspace/forge/gitlab', () => ({
  requirePipeline: vi.fn(async () => 'required'),
}))
vi.mock('../src/workspace/forge/route', () => ({ kindOfOrigin: vi.fn(async () => 'github') }))

const dirs: string[] = []
const identity = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@e.st',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@e.st',
}
beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(process.env, identity)
})
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  for (const name of Object.keys(identity)) delete process.env[name]
})
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-ci-test-'))
  dirs.push(dir)
  return dir
}
const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' })

function repository(files: Record<string, string> = { 'Cargo.toml': '[package]\nname = "demo"\n' }) {
  const remote = temp()
  run(remote, 'init', '--bare', '-b', 'main')
  const here = temp()
  run(here, 'clone', remote, '.')
  run(here, 'checkout', '-b', 'main')
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(here, name, '..'), { recursive: true })
    writeFileSync(join(here, name), content)
  }
  run(here, 'add', '.')
  run(here, 'commit', '-m', 'first')
  run(here, 'push', '-u', 'origin', 'main')
  return { remote, here }
}

function appState() {
  const store = new Map<string, unknown>()
  return {
    getAppState: <T>(key: string, fallback: T): T => (store.has(key) ? (store.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => {
      store.set(key, value)
    },
  }
}

describe('Set up CI', () => {
  it('previews target path, default branch, and existing status for any stack without generating a template', async () => {
    const { here } = repository()
    expect(await ciPreview(here)).toEqual({
      forge: 'github',
      path: '.github/workflows/ci.yml',
      defaultBranch: 'main',
      exists: false,
    })

    mkdirSync(join(here, '.github/workflows'), { recursive: true })
    writeFileSync(join(here, '.github/workflows/ci.yml'), 'name: CI\n')
    run(here, 'add', '.')
    run(here, 'commit', '-m', 'ci')
    run(here, 'push')

    expect(await ciPreview(here)).toEqual({
      forge: 'github',
      path: '.github/workflows/ci.yml',
      defaultBranch: 'main',
      exists: true,
    })
  })

  it('keeps the publish-first and unsupported-forge errors', async () => {
    const { here } = repository()
    vi.mocked(forgeRemoteOf).mockResolvedValueOnce(null)
    await expect(ciPreview(here)).rejects.toThrow('Publish this repository to GitHub or GitLab before setting up CI.')

    vi.mocked(kindOfOrigin).mockResolvedValueOnce('bitbucket')
    await expect(ciPreview(here)).rejects.toThrow(
      'Set up CI writes GitHub Actions or GitLab CI; set up pipelines for this repository on its own site.',
    )
  })

  it('reads and writes the workflow file in an agent checkout without any built-in template, and blocks symlinks', async () => {
    const { here } = repository()

    const initial = await checkoutCi(here)
    expect(initial).toEqual({
      forge: 'github',
      path: '.github/workflows/ci.yml',
      defaultBranch: 'main',
      requiredCheck: 'CI',
      written: false,
      existing: null,
    })
    expect(existsSync(join(here, '.github'))).toBe(false)

    const written = await checkoutCi(here, 'name: CI')
    expect(written).toMatchObject({
      forge: 'github',
      path: '.github/workflows/ci.yml',
      written: true,
      existing: null,
    })
    expect(readFileSync(join(here, '.github/workflows/ci.yml'), 'utf8')).toBe('name: CI\n')

    const reread = await checkoutCi(here)
    expect(reread).toMatchObject({
      written: false,
      existing: 'name: CI\n',
    })

    const outside = temp()
    rmSync(join(here, '.github'), { recursive: true, force: true })
    symlinkSync(outside, join(here, '.github'))
    await expect(checkoutCi(here, 'name: Escaped\n')).rejects.toThrow('symbolic link')
  })

  it('exposes ci_setup as an MCP tool that inspects or writes the workflow in the session checkout', async () => {
    const { here } = repository()
    let handler: ((args: { content?: string }) => Promise<{ content: { type: 'text'; text: string }[] }>) | null = null
    const server = {
      registerTool(_name: string, _config: unknown, fn: typeof handler) {
        handler = fn
      },
    }
    const session = { id: 'sess-1', cwd: here } as Parameters<typeof registerCiTools>[1]
    registerCiTools(server as never, session, () => session)

    const inspected = JSON.parse((await handler!({})).content[0]!.text) as Record<string, unknown>
    expect(inspected).toMatchObject({
      path: '.github/workflows/ci.yml',
      forge: 'github',
      defaultBranch: 'main',
      requiredCheck: 'CI',
      written: false,
    })

    const saved = JSON.parse((await handler!({ content: 'name: CI\n' })).content[0]!.text) as Record<string, unknown>
    expect(saved).toMatchObject({
      path: '.github/workflows/ci.yml',
      written: true,
    })
    expect(readFileSync(join(here, '.github/workflows/ci.yml'), 'utf8')).toBe('name: CI\n')
  })

  it('applies queued branch protection once when the CI thread opens its pull request on GitHub or GitLab', async () => {
    const { here } = repository()
    const state = appState()

    expect(await applyPendingCiProtection(state, 'task-1', 'repo-1', here)).toBeNull()

    queueCiProtection(state, 'task-1', 'repo-1')
    expect(await applyPendingCiProtection(state, 'task-1', 'repo-1', here)).toEqual({ state: 'required' })
    expect(vi.mocked(requireCheck)).toHaveBeenCalledWith(here, 'main', 'CI')
    // Consumed: a second call does not reapply protection.
    expect(await applyPendingCiProtection(state, 'task-1', 'repo-1', here)).toBeNull()

    queueCiProtection(state, 'task-gitlab', 'repo-1')
    vi.mocked(kindOfOrigin).mockResolvedValueOnce('gitlab')
    expect(await applyPendingCiProtection(state, 'task-gitlab', 'repo-1', here)).toEqual({ state: 'required' })
    expect(vi.mocked(requirePipeline)).toHaveBeenCalledWith(here)

    queueCiProtection(state, 'task-2', 'repo-1')
    vi.mocked(requireCheck).mockRejectedValueOnce(new Error('Admin access required.'))
    expect(await applyPendingCiProtection(state, 'task-2', 'repo-1', here)).toEqual({
      state: 'failed',
      message: 'Admin access required.',
    })
  })

  it('keeps ci.preview, ci.requireOnPullRequest, and legacy ci.setup RPCs working through the agent thread flow', async () => {
    const { here } = repository()
    const state = appState()
    noteCreatedRepository(state, 'repo-1')

    const startReviewed = vi.fn(async () => ({ id: 'sess-1' }))
    const deleteTask = vi.fn(async () => {})
    const handlers = registerCiHandlers({
      workspace: {
        ...state,
        getRepository: (id: string) => ({ id, projectId: 'proj-1', name: 'shop', root: here }),
        listRepositories: () => [{ id: 'repo-1', projectId: 'proj-1', name: 'shop', root: here }],
        getTask: (id: string) => ({ id, projectId: 'proj-1' }),
        createTask: vi.fn(async () => ({ id: 'task-legacy' })),
        setupTask: vi.fn(async () => [{ setupState: 'ready' }]),
        agentScope: () => ({ cwd: here, covers: [here] }),
        deleteTask,
      },
      agents: { startReviewed },
      host: { send: vi.fn() },
      lock: { run: (_key: string, fn: () => unknown) => fn() },
    } as unknown as HandlerContext)

    const preview = await handlers['ci.preview']!.run('proj-1', 'repo-1')
    expect(preview).toEqual({
      forge: 'github',
      path: '.github/workflows/ci.yml',
      defaultBranch: 'main',
      exists: false,
      requireByDefault: true,
    })
    expect(state.getAppState<string[]>(CREATED_REPOSITORIES, [])).toEqual(['repo-1'])

    const result = await handlers['ci.setup']!.run('proj-1', 'repo-1', true)
    expect(result).toEqual({
      url: null,
      path: '.github/workflows/ci.yml',
      protection: null,
    })
    expect(startReviewed).toHaveBeenCalledWith(
      'task-legacy',
      expect.objectContaining({ cwd: here }),
      expect.stringContaining('Look up and use the latest stable versions'),
      undefined,
      [],
      // Ramu wrote the setup request, so the thread shows it as Ramu's message.
      expect.objectContaining({ kind: 'ramu', title: 'Set up checks for {0}' }),
    )
    expect(await applyPendingCiProtection(state, 'task-legacy', 'repo-1', here)).toEqual({ state: 'required' })
    expect(deleteTask).not.toHaveBeenCalled()
  })
})
