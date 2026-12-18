import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { finishedWorkInstruction, projectFinishedWork, setProjectFinishedWork } from '../src/workspace/finishedWork'
import { pullRequestStatus } from '../src/workspace/forge'

vi.mock('../src/workspace/forge', () => ({ pullRequestStatus: vi.fn() }))

let workspace: Workspace
const availability = (...values: string[]) => {
  vi.spyOn(workspace, 'listRepositories').mockReturnValue(
    values.map((value) => ({ root: `/${value}` })) as ReturnType<Workspace['listRepositories']>,
  )
  vi.mocked(pullRequestStatus).mockImplementation(async (cwd) => ({
    availability: cwd.slice(1) as 'ready',
    pullRequest: null,
  }))
}

beforeEach(() => {
  workspace = new Workspace(openDb(':memory:'), '/tmp/ramu-finished-work-test')
})

describe('a project’s finished work', () => {
  it('defaults to a pull request only where some remote is signed in', async () => {
    availability('no-remote', 'ready')
    expect(await projectFinishedWork(workspace, 'p')).toEqual({ choice: null, fallback: 'pull-request' })
    availability('no-remote', 'signed-out')
    expect(await projectFinishedWork(workspace, 'p')).toEqual({ choice: null, fallback: 'branch' })
  })

  it('tells agents what the choice approves, and that merging waits for the person', async () => {
    availability()
    const unset = finishedWorkInstruction(workspace, 'p')
    expect(unset).toContain('pull_request_open')
    expect(unset).toContain('pull_request_merge needs method')
    expect(unset).toContain('never merge')
    setProjectFinishedWork(workspace, 'p', 'branch')
    const kept = finishedWorkInstruction(workspace, 'p')
    expect(kept).toContain('do not push or open a pull request unless they ask')
    expect(kept).toContain('never their approval')
    expect((await projectFinishedWork(workspace, 'p')).choice).toBe('branch')
    expect(finishedWorkInstruction(workspace, 'other')).toBe(unset)
  })
})
