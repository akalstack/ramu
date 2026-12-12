import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { FIRST_RUN_TARGET_MS, type FirstRunView } from '@ramu/shared/firstRun'
import { FirstRun } from '../src/firstRun'
import { recentRepositories } from '../src/remote/recentRepos'

/** A fresh host: an empty app state, a clock the test moves, and the facts setup reads. */
function freshHost(signedIn: boolean) {
  const state = new Map<string, unknown>()
  const host = { clock: 1_000_000, projects: 0, threads: 0, signedIn }
  const firstRun = new FirstRun({
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key, value) => void state.set(key, value),
    providerStatus: async () => [
      { enabled: true, installed: true, signIn: { default: { signedIn: host.signedIn } } },
      { enabled: true, installed: false },
    ],
    projectCount: () => host.projects,
    threadCount: () => host.threads,
    allowed: true,
    now: () => host.clock,
  })
  return { host, firstRun, state }
}

const states = (view: FirstRunView) => view.steps.map((step) => `${step.step}:${step.state}`)

describe('first run', () => {
  it('walks a new person from a fresh install to their first thread and times each step', async () => {
    const { host, firstRun } = freshHost(true)

    // An agent already signed in on this computer counts as connected without a click.
    let view = await firstRun.view()
    expect(view.needed).toBe(true)
    expect(states(view)).toEqual(['provider:done', 'projects:current', 'thread:upcoming'])
    expect(view.steps[0]!.ms).toBe(0)

    host.clock += 40_000
    host.projects = 2
    view = await firstRun.mark('projects')
    expect(states(view)).toEqual(['provider:done', 'projects:done', 'thread:current'])

    host.clock += 25_000
    host.threads = 1
    view = await firstRun.mark('thread')
    expect(states(view)).toEqual(['provider:done', 'projects:done', 'thread:done'])
    expect(view.steps.map((step) => step.ms)).toEqual([0, 40_000, 25_000])
    expect(view.totalMs).toBe(65_000)
    expect(view.totalMs!).toBeLessThan(FIRST_RUN_TARGET_MS)

    // Finished, it no longer opens on its own; Help still reads the same steps and times.
    view = await firstRun.finish()
    expect(view.needed).toBe(false)
    expect(view.finished).toBe(true)
    expect(view.totalMs).toBe(65_000)
  })

  it('asks for a sign-in when no agent is connected, and lets every step be skipped', async () => {
    const { host, firstRun } = freshHost(false)
    expect(states(await firstRun.view())).toEqual(['provider:current', 'projects:upcoming', 'thread:upcoming'])

    host.clock += 5_000
    let view = await firstRun.mark('provider', true)
    expect(states(view)).toEqual(['provider:skipped', 'projects:current', 'thread:upcoming'])

    host.clock += 5_000
    await firstRun.mark('projects', true)
    host.clock += 5_000
    view = await firstRun.mark('thread', true)
    expect(states(view)).toEqual(['provider:skipped', 'projects:skipped', 'thread:skipped'])
    expect(view.totalMs).toBe(15_000)

    // Signing in later turns the skipped step done.
    host.signedIn = true
    expect((await firstRun.view()).steps[0]!.state).toBe('done')
  })

  it('keeps the first time when a step is marked again, and resumes where it was after a restart', async () => {
    const { host, firstRun, state } = freshHost(true)
    await firstRun.view()
    host.clock += 10_000
    host.projects = 1
    await firstRun.mark('projects')
    host.clock += 60_000
    const view = await firstRun.mark('projects')
    expect(view.steps[1]!.ms).toBe(10_000)
    // A host with projects still shows setup once it began, so a restart mid-way returns to the thread step.
    expect(view.needed).toBe(true)
    expect(state.get('first-run')).toBeTruthy()
  })

  it('stays out of the way on a host that already has projects or finished setup', async () => {
    const withProjects = freshHost(true)
    withProjects.host.projects = 3
    expect((await withProjects.firstRun.view()).needed).toBe(false)

    const finished = freshHost(true)
    finished.state.set('onboarding-completed', true)
    expect((await finished.firstRun.view()).needed).toBe(false)
  })
})

describe('recent repositories', () => {
  let home = ''
  afterEach(async () => {
    if (home) await rm(home, { recursive: true, force: true })
  })

  const repo = async (path: string, at: number) => {
    await mkdir(join(path, '.git', 'logs'), { recursive: true })
    for (const file of ['index', 'HEAD', join('logs', 'HEAD')]) {
      await writeFile(join(path, '.git', file), '')
      await utimes(join(path, '.git', file), at, at)
    }
    await utimes(join(path, '.git'), at, at)
  }

  it('lists repositories in the usual code folders and from the editor, newest first, without added ones', async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'ramu-recent-')))
    await repo(join(home, 'Projects', 'old'), 1_000)
    await repo(join(home, 'code', 'org', 'newest'), 3_000)
    await repo(join(home, 'Developer', 'added'), 2_500)
    await repo(join(home, 'elsewhere', 'deep', 'editor-only'), 2_000)
    await mkdir(join(home, 'Projects', 'not-a-repo'), { recursive: true })
    await mkdir(join(home, 'Projects', 'node_modules', 'pkg', '.git'), { recursive: true })
    const storage = join(home, '.config', 'Code', 'User', 'globalStorage')
    await mkdir(storage, { recursive: true })
    await writeFile(
      join(storage, 'storage.json'),
      JSON.stringify({
        profileAssociations: {
          workspaces: { [pathToFileURL(join(home, 'elsewhere', 'deep', 'editor-only')).href]: '' },
        },
      }),
    )

    const found = await recentRepositories(home, [join(home, 'Developer', 'added')], { platform: 'linux' })
    expect(found.map((entry) => entry.name)).toEqual(['newest', 'editor-only', 'old'])
    expect(found[0]!.path).toBe(join(home, 'code', 'org', 'newest'))
  })
})
