import { beforeEach, expect, it, vi } from 'vitest'
import { CHECKS_RERUN } from '@ramu/shared/checksRerun'
import type { ChecksRerun } from '@ramu/shared/types'
import { registerForgeHandlers } from '../src/ipc/handlers/forge'

vi.mock('../src/workspace/forge', () => ({ serviceOf: vi.fn(async () => 'github') }))

const url = 'https://github.com/o/r/pull/7'
let kept: ChecksRerun | null
const act = vi.fn()
const methods = () =>
  registerForgeHandlers({
    workspace: { listTasks: () => [] },
    gitCwdOf: () => '/repo',
    forgeAccounts: { describe: (error: unknown) => (error instanceof Error ? error.message : String(error)) },
    agents: {},
    host: {},
    pullRequestIndex: { known: () => [], invalidate: () => {} },
    checksReruns: { act, current: () => kept, cancel: () => (kept = null) },
  } as never)
const press = () => methods()['forge.pullRequestWrite']!.run('task', 'repo', url, { kind: 'rerun-checks' })
const answer = (part: Partial<ChecksRerun>) =>
  act.mockResolvedValue({ id: 'r', url, state: 'done', note: { text: '' }, ...part })

beforeEach(() => {
  act.mockReset()
  kept = null
})

// Apps from before re-runs could wait know only this call: it answers null, or throws a sentence they show as it is.
it('answers the call every app already makes, for a re-run that started, waits or was not needed', async () => {
  for (const state of ['done', 'waiting'] as const) {
    answer({ state })
    await expect(press()).resolves.toBeNull()
  }
  expect(act).toHaveBeenCalledWith({ taskId: 'task', repoId: 'repo', cwd: '/repo' }, url)
})

it('throws a whole sentence when nothing could be re-run', async () => {
  answer({ state: 'failed', note: { text: CHECKS_RERUN.elsewhere, values: { '0': 'Vercel' } } })
  await expect(press()).rejects.toThrow('These checks come from another service. Re-run them there: Vercel.')
})

it('tells the pull request page of a re-run that waits, and cancels it', async () => {
  kept = { id: 'r', url, state: 'waiting', note: { text: CHECKS_RERUN.waiting } }
  expect(await methods()['forge.checksRerun']!.run('task', 'repo', url)).toEqual(kept)
  await methods()['forge.cancelChecksRerun']!.run('task', 'repo', url)
  expect(await methods()['forge.checksRerun']!.run('task', 'repo', url)).toBeNull()
})
