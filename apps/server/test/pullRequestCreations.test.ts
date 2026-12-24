import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestCreation, PullRequestInput } from '@ramu/shared/types'
import { registerForgeHandlers } from '../src/ipc/handlers/forge'
import * as forge from '../src/workspace/forge'
import { KeyedLock } from '../src/ipc/keyedLock'

// A fake service; Git, the branch and the push are real, against a local bare remote.
vi.mock('../src/workspace/forge', () => ({
  findOpenPullRequest: vi.fn(async () => null),
  openPullRequest: vi.fn(),
  setUpPullRequest: vi.fn(async () => undefined),
  pullRequestStatus: vi.fn(async () => ({ availability: 'ready', pullRequest: null })),
  forgetPullRequestStatus: vi.fn(),
}))

const PR = { url: 'https://github.com/me/shop/pull/3', number: 3 }
let folder: string
let cwd: string
let remote: string
let state: Map<string, unknown>

const git = (at: string, ...args: string[]) => execFileSync('git', args, { cwd: at, encoding: 'utf8' }).trim()
const commit = (file: string) => {
  writeFileSync(join(cwd, file), file)
  git(cwd, 'add', file)
  git(cwd, 'commit', '-qm', file)
  return git(cwd, 'rev-parse', 'HEAD')
}
const host = () =>
  registerForgeHandlers({
    workspace: {
      getAppState: (key: string, fallback: unknown) => structuredClone(state.get(key) ?? fallback),
      setAppState: (key: string, value: unknown) => void state.set(key, structuredClone(value)),
      hasTask: () => false,
      getRepository: () => ({ root: cwd }),
    },
    gitCwdOf: () => cwd,
    lock: new KeyedLock(),
    watchers: { git: { invalidate: async () => {} } },
    activity: { run: (_label: string, _detail: string, work: () => unknown) => work() },
    storedPreferences: () => ({}),
    forgeAccounts: { describe: (error: unknown) => (error instanceof Error ? error.message : String(error)) },
    agents: {},
    host: { send: vi.fn() },
  } as never)

const input = (more: Partial<PullRequestInput> = {}): PullRequestInput => ({
  title: 'Add search',
  body: 'What and why',
  base: 'main',
  draft: false,
  from: 'search',
  ...more,
})
type Methods = ReturnType<typeof host>
const start = (methods: Methods, value = input()) =>
  methods['forge.startPullRequest']!.run('t1', 'r1', value) as PullRequestCreation
const list = (methods: Methods) => methods['forge.pullRequestCreations']!.run() as PullRequestCreation[]
const settled = (methods: Methods, state: PullRequestCreation['state']) =>
  vi.waitFor(() => expect(list(methods)[0]?.state).toBe(state), { timeout: 20_000 })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(forge.openPullRequest).mockResolvedValue(PR)
  vi.mocked(forge.findOpenPullRequest).mockResolvedValue(null)
  folder = mkdtempSync(join(tmpdir(), 'ramu-pr-create-'))
  remote = join(folder, 'remote.git')
  cwd = join(folder, 'work')
  state = new Map()
  git(folder, 'init', '-q', '--bare', '-b', 'main', remote)
  git(folder, 'clone', '-q', remote, cwd)
  git(cwd, 'config', 'user.email', 'a@example.com')
  git(cwd, 'config', 'user.name', 'A')
  git(cwd, 'config', 'core.hooksPath', join(cwd, '.git', 'hooks'))
  git(cwd, 'switch', '-qc', 'main')
  commit('first')
  git(cwd, 'push', '-qu', 'origin', 'main')
  git(cwd, 'switch', '-qc', 'search')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

it('answers at once, publishes what was shown, and opens one however often it is pressed', async () => {
  const shown = commit('shown')
  commit('made-after')
  let open!: (value: typeof PR) => void
  vi.mocked(forge.openPullRequest).mockReturnValue(new Promise((resolve) => (open = resolve)))
  const methods = host()
  const first = start(methods, input({ head: shown }))
  expect(first.state).toBe('running')
  // A second press, or another device, gets the one under way; different words are refused rather than dropped.
  expect(start(methods, input({ head: shown })).id).toBe(first.id)
  expect(() => start(methods, input({ title: 'Other' }))).toThrow('already being created')
  await vi.waitFor(() => expect(forge.openPullRequest).toHaveBeenCalled(), { timeout: 20_000 })
  expect(list(methods)[0]).toMatchObject({ state: 'running', step: 'opening' })
  expect(git(remote, 'rev-parse', 'search')).toBe(shown)
  expect(git(cwd, 'rev-parse', '--abbrev-ref', 'search@{upstream}')).toBe('origin/search')
  open(PR)
  await settled(methods, 'done')
  expect(list(methods)[0]).toMatchObject({ url: PR.url, number: 3 })
  expect(forge.openPullRequest).toHaveBeenCalledTimes(1)
})

it('keeps what was typed when the push hook refuses, then finds rather than repeats on the next try', async () => {
  commit('work')
  const hook = join(cwd, '.git', 'hooks', 'pre-push')
  writeFileSync(hook, '#!/bin/sh\necho "lint failed" >&2\nexit 1\n')
  chmodSync(hook, 0o755)
  const methods = host()
  const typed = input({ reviewers: ['ana'] })
  start(methods, typed)
  await settled(methods, 'failed')
  expect(list(methods)[0]!.error).toContain('lint failed')
  expect(list(methods)[0]!.input).toEqual(typed)
  expect(forge.openPullRequest).not.toHaveBeenCalled()
  // Kept over a restart.
  expect(list(host())[0]!.input).toEqual(typed)

  rmSync(hook)
  vi.mocked(forge.findOpenPullRequest).mockResolvedValue(PR)
  start(methods, typed)
  await settled(methods, 'done')
  expect(list(methods)).toHaveLength(1)
  expect(list(methods)[0]).toMatchObject({ existed: true, url: PR.url })
  expect(forge.openPullRequest).not.toHaveBeenCalled()
  expect(forge.setUpPullRequest).toHaveBeenCalledWith(cwd, PR.url, typed)
})

it('says why the service refused, and what it refused after opening', async () => {
  commit('work')
  vi.mocked(forge.openPullRequest).mockRejectedValueOnce(new Error('Sign in to GitHub.'))
  const methods = host()
  start(methods)
  await settled(methods, 'failed')
  expect(list(methods)[0]!.error).toBe('Sign in to GitHub.')

  vi.mocked(forge.setUpPullRequest).mockResolvedValueOnce('No such reviewer.')
  start(methods)
  await vi.waitFor(() => expect(list(methods)[0]!.setupError).toBe('No such reviewer.'), { timeout: 20_000 })
  expect(list(methods)[0]!.state).toBe('done')
  methods['forge.dismissPullRequestCreation']!.run(list(methods)[0]!.id)
  expect(list(methods)).toEqual([])
})

it('settles one a restart interrupted from what the service has', async () => {
  commit('work')
  vi.mocked(forge.openPullRequest).mockReturnValue(new Promise(() => {}))
  start(host())
  await vi.waitFor(() => expect(forge.openPullRequest).toHaveBeenCalled(), { timeout: 20_000 })
  const interrupted = structuredClone(state)

  await settled(host(), 'failed')
  expect(list(host())[0]!.error).toContain('restarted')
  expect(list(host())[0]!.input.title).toBe('Add search')

  state = interrupted
  vi.mocked(forge.findOpenPullRequest).mockResolvedValue(PR)
  const restarted = host()
  await settled(restarted, 'done')
  expect(list(restarted)[0]!.url).toBe(PR.url)
  expect(forge.findOpenPullRequest).toHaveBeenLastCalledWith(cwd, 'search', 'main')
})
