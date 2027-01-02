import { expect, it, vi } from 'vitest'
import { replyBatch } from '../src/workspace/forge'
import { adapterFor } from '../src/workspace/forge/route'

vi.mock('../src/workspace/forge/route', async (load) => {
  const adapterFor = vi.fn()
  return {
    ...(await load<typeof import('../src/workspace/forge/route')>()),
    adapterFor,
    adapterForLink: adapterFor,
  }
})

it('sends replies to separate threads together on services with no batch, keeping their order', async () => {
  let running = 0
  let most = 0
  const replyToThread = vi.fn(async (_cwd: string, _url: string, threadId: string) => {
    running++
    most = Math.max(most, running)
    // A later thread answers first, so the order comes from the request, not the answers.
    await new Promise((resolve) => setTimeout(resolve, threadId === 't1' ? 10 : 1))
    running--
    return `reply-${threadId}`
  })
  vi.mocked(adapterFor).mockResolvedValue({ replyToThread } as never)
  const ids = await replyBatch('/repo', 'https://gitlab.com/a/b/-/merge_requests/1', [
    { threadId: 't1', body: 'Fixed' },
    { threadId: 't2', body: 'Done' },
    { threadId: 't3', body: 'Why?' },
  ])
  expect(ids).toEqual(['reply-t1', 'reply-t2', 'reply-t3'])
  expect(most).toBe(3)
})
