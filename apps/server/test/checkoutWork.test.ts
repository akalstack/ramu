import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RepositoryBinding } from '@ramu/shared/types'
import {
  checkoutTurnEnded,
  checkoutTurnStarted,
  ownCheckoutCommits,
  ownCheckoutFacts,
  parseReflog,
  type CheckoutWorkStore,
} from '../src/background/checkoutWork'
import { git } from '../src/workspace/git'

let dir: string, origin: string, root: string, store: CheckoutWorkStore
const binding = () =>
  ({ taskId: 'task', repoId: 'repo', repoName: 'shop', mode: 'current', cwd: root }) as RepositoryBinding

const commit = async (file: string, text: string) => {
  writeFileSync(join(root, file), text)
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', file])
  return (await git(root, ['rev-parse', 'HEAD'])).trim()
}
/** One turn of the thread: whatever `work` does in the checkout, between the turn's start and end. */
const turn = async (work: () => Promise<unknown>) => {
  // The reflog counts whole seconds; a turn that starts a second earlier keeps the setup out of it.
  await checkoutTurnStarted(store, 'task', Date.now())
  await work()
  await checkoutTurnEnded(store, 'task')
}
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-checkout-work-'))
  origin = join(dir, 'origin.git')
  root = join(dir, 'shop')
  await git(dir, ['init', '-q', '--bare', '-b', 'main', origin])
  await git(dir, ['clone', '-q', origin, root])
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    await git(root, ['config', key!, value!])
  await git(root, ['checkout', '-q', '-b', 'main'])
  await commit('readme.md', 'hello\n')
  await git(root, ['push', '-q', '-u', 'origin', 'main'])
  await git(root, ['remote', 'set-head', 'origin', 'main'])
  // The setup's reflog entries fall in an earlier second than the thread's first turn.
  await new Promise((done) => setTimeout(done, 1100))
  const state = new Map<string, unknown>()
  store = {
    listBindings: () => [binding()],
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key, value) => void state.set(key, value),
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('a thread in the project’s own checkout', () => {
  it('keeps the commit it made on a side branch after switching the checkout back to main', async () => {
    let own = ''
    await turn(async () => {
      await git(root, ['checkout', '-q', '-b', 'ramu/label'])
      own = await commit('label.md', 'Current checkout\n')
      await git(root, ['checkout', '-q', 'main'])
    })
    expect(await ownCheckoutCommits(store, 'task', binding())).toEqual([{ oid: own, branch: 'ramu/label' }])
  })

  it('reports its own last commit, not the checkout’s head', async () => {
    let own = ''
    await turn(async () => {
      await git(root, ['checkout', '-q', '-b', 'ramu/label'])
      own = await commit('label.md', 'Current checkout\n')
      await git(root, ['checkout', '-q', 'main'])
    })
    expect(await ownCheckoutFacts(store, 'task', binding(), 'main')).toEqual({
      commit: own.slice(0, 12),
      pushed: false,
      count: 1,
    })
    await git(root, ['push', '-q', 'origin', `${own}:refs/heads/main`])
    await git(root, ['fetch', '-q', 'origin'])
    expect(await ownCheckoutFacts(store, 'task', binding(), 'main')).toEqual({
      commit: own.slice(0, 12),
      pushed: true,
      landed: 'origin/main',
      count: 1,
    })
  })

  it('reports no commit when the thread made none', async () => {
    await turn(async () => {})
    expect(await ownCheckoutFacts(store, 'task', binding(), 'main')).toEqual({ count: 0 })
  })
})

describe('reading the reflog', () => {
  it('takes each entry’s time from its selector', () => {
    expect(parseReflog(`${'a'.repeat(40)}\tHEAD@{1765500000}\tcommit: Add it\n`)).toEqual([
      { oid: 'a'.repeat(40), at: 1765500000, action: 'commit: Add it' },
    ])
  })
})
