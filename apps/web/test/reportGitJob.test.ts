import { beforeEach, describe, expect, it, vi } from 'vitest'

const add = vi.fn()
vi.mock('@/components/app-toaster', () => ({ notify: { add: (...args: unknown[]) => add(...args) } }))

import { reportGitJob } from '../src/git/reportGitJob'

const options = (toastSuccess?: boolean) => ({
  id: 'git-job:t:r',
  success: (subject: string) => `Committed “${subject}”`,
  failure: { description: 'Commit', message: (reason: unknown) => String(reason) },
  toastSuccess,
})

describe('reportGitJob', () => {
  beforeEach(() => add.mockClear())

  it('shows nothing on success, which the busy state already said', async () => {
    await reportGitJob(Promise.resolve('fix'), options())
    expect(add).not.toHaveBeenCalled()
  })

  it('adds a short toast on success when asked', async () => {
    await reportGitJob(Promise.resolve('fix'), options(true))
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', timeout: 3000 }))
  })

  it('keeps a failure on screen until dismissed', async () => {
    await reportGitJob(Promise.reject('push rejected'), options())
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', timeout: 0, title: 'push rejected', description: 'Commit' }),
    )
  })

  it('shows nothing when the person cancelled the job', async () => {
    await reportGitJob(Promise.reject(new DOMException('Sync cancelled.', 'AbortError')), options())
    expect(add).not.toHaveBeenCalled()
  })
})
