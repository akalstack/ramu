import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStateChange, GitStatus } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { createDispatcher, type Services } from '../src/ipc'
import * as git from '../src/workspace/git'
import { Workspace } from '../src/workspace/workspace'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let tmp: string
let log: string
let path: string | undefined
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-git-burst-'))
  // Every Git process the host starts goes through this shim, which counts it before running the real one.
  const bin = join(tmp, 'bin')
  mkdirSync(bin)
  log = join(tmp, 'git.log')
  writeFileSync(log, '')
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "$1" >> '${log}'\nexec '${real}' "$@"\n`)
  chmodSync(join(bin, 'git'), 0o755)
  path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
})
afterEach(() => {
  process.env.PATH = path
  rmSync(tmp, { recursive: true, force: true })
})
const spawned = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).length

type Listener = (channel: string, payload: unknown) => void

/** A repository with one commit, open as a thread's checkout on an in-process host whose events go to `listeners`. */
async function openCheckout() {
  const repo = join(tmp, 'repo')
  mkdirSync(repo)
  sh(repo, 'init', '-q', '-b', 'main')
  sh(repo, 'config', 'user.email', 'test@example.com')
  sh(repo, 'config', 'user.name', 'Test')
  sh(repo, 'config', 'commit.gpgsign', 'false')
  sh(repo, 'commit', '-q', '--allow-empty', '-m', 'init')
  const ws = new Workspace(openDb(':memory:'), join(tmp, 'worktrees'))
  const { project } = await ws.addProjectFromFolder(repo)
  const task = await ws.createTask({ projectId: project.id, title: 'Burst', mode: 'current' })
  const listeners: Listener[] = []
  const dispatcher = createDispatcher(
    {
      userData: join(tmp, 'profile'),
      send: (channel, payload) => listeners.forEach((l) => l(channel, payload)),
      native: async () => {},
    },
    { workspace: ws } as Services,
  )
  const [binding] = (await dispatcher.invoke('tasks.bindings', [task.id])) as { cwd: string; repoId: string }[]
  const { cwd, repoId } = binding!
  const call = (method: string, ...args: unknown[]) =>
    dispatcher.invoke(method, [task.id, repoId, ...args]) as Promise<unknown>
  return { cwd, call, listeners, close: () => dispatcher.close() }
}

/**
 * 50 file writes in a checkout two windows show, counting the Git processes the host runs for them. `cached` is how
 * clients follow the checkout: on `git:state` through the cached reads, or (the old way) by reading status, history,
 * branches and stashes for Source Control and status and branches for the status bar on every `fs:changed`.
 */
async function burst(cached: boolean) {
  const { cwd, call, listeners, close } = await openCheckout()
  try {
    const fsEvents: string[] = []
    listeners.push((channel, payload) => {
      if (channel === 'fs:changed') fsEvents.push((payload as { path: string }).path)
    })
    for (let window = 0; window < 2; window++) {
      let timer: NodeJS.Timeout | undefined
      if (cached)
        listeners.push((channel, payload) => {
          const change = payload as GitStateChange
          if (channel !== 'git:state' || change.cwd !== cwd) return
          // Source Control reads what changed; the status bar, status and branches.
          for (const part of ['status', 'history', 'branches', 'stashes'] as const)
            if (change.parts.includes(part)) void call(`git.${part}`)
          if (change.parts.includes('status')) void call('git.status')
          if (change.parts.includes('branches')) void call('git.branches')
        })
      else
        listeners.push((channel, payload) => {
          if (channel !== 'fs:changed' || (payload as { cwd: string }).cwd !== cwd) return
          clearTimeout(timer)
          timer = setTimeout(() => {
            void Promise.all([
              git.status(cwd),
              git.history(cwd),
              git.git(cwd, ['remote', 'get-url', 'origin']).catch(() => ''),
              git.branches(cwd),
              git.stashes(cwd),
              git.status(cwd),
              git.branches(cwd),
            ])
          }, 150)
        })
      await Promise.all(['git.status', 'git.history', 'git.branches', 'git.stashes'].map((method) => call(method)))
    }
    // The watcher may still be registering with the OS: wait until a change is seen, then for everything to settle.
    let probe = 0
    await vi.waitFor(
      () => {
        writeFileSync(join(cwd, 'probe.txt'), String(probe++))
        expect(fsEvents).toContain('probe.txt')
      },
      { timeout: 5000, interval: 200 },
    )
    await sleep(1000)
    const before = spawned()
    for (let i = 0; i < 50; i++) {
      writeFileSync(join(cwd, `file-${i}.txt`), String(i))
      await sleep(5)
    }
    await sleep(1500)
    const count = spawned() - before
    // Both ways end with the same answer for every window.
    expect(((await call('git.status')) as GitStatus).entries).toHaveLength(51)
    return count
  } finally {
    close()
  }
}

it(
  'runs a few Git processes for a burst of 50 writes with two windows open, not a set per window',
  { retry: 2, timeout: 30_000 },
  async () => {
    const uncached = await burst(false)
    rmSync(join(tmp, 'repo'), { recursive: true, force: true })
    writeFileSync(log, '')
    const cachedCount = await burst(true)
    console.info(`Git processes for 50 writes with 2 windows: ${uncached} before, ${cachedCount} with the cache`)
    expect(cachedCount).toBeLessThanOrEqual(6)
    expect(cachedCount).toBeLessThan(uncached)
  },
)

it('shows what Ramu itself staged, committed and stashed in the next read, without waiting for the watcher', async () => {
  const { cwd, call, close } = await openCheckout()
  try {
    const status = async () => (await call('git.status')) as GitStatus
    expect((await status()).entries).toEqual([])
    writeFileSync(join(cwd, 'a.txt'), 'a')
    await vi.waitFor(async () => expect((await status()).entries).toHaveLength(1), { timeout: 5000 })

    await call('git.stage', ['a.txt'])
    expect((await status()).entries).toEqual([{ path: 'a.txt', staged: 'added', unstaged: null }])

    await call('git.commit', 'Add a')
    expect((await status()).entries).toEqual([])
    expect(((await call('git.history')) as { subject: string }[])[0]?.subject).toBe('Add a')

    writeFileSync(join(cwd, 'a.txt'), 'b')
    await vi.waitFor(async () => expect((await status()).entries).toHaveLength(1), { timeout: 5000 })
    await call('git.stash', 'Work in progress')
    expect((await status()).entries).toEqual([])
    expect((await call('git.stashes')) as unknown[]).toHaveLength(1)

    await call('git.createBranch', 'feature')
    expect((await status()).branch).toBe('feature')
  } finally {
    close()
  }
})

it('reads branches made outside Ramu again on an explicit refresh', async () => {
  const { cwd, call, close } = await openCheckout()
  try {
    expect(((await call('git.branches')) as unknown[]).length).toBe(1)
    sh(cwd, 'branch', 'outside')
    await call('git.refreshState')
    expect(((await call('git.branches')) as { name: string }[]).map((b) => b.name).sort()).toEqual(['main', 'outside'])
  } finally {
    close()
  }
})
