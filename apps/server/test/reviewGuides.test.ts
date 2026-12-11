import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestFile } from '@ramu/shared/types'
import { ReviewGuides, type GuideSource } from '../src/background/reviewGuides'

const URL = 'https://github.com/o/r/pull/7'
const files: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', additions: 1, deletions: 0, patch: '+a' }]
let state: Record<string, unknown>
const store = {
  getAppState: <T>(key: string, fallback: T) => (key in state ? (state[key] as T) : fallback),
  setAppState: (key: string, value: unknown) => {
    state[key] = value
  },
}
let head: string | null
const ask = vi.fn(async () => ({
  message: JSON.stringify({ summary: 'Adds a.', stops: [{ path: 'src/a.ts', line: 1, why: 'The change' }] }),
  model: 'claude-haiku-5-5',
}))
const source = (): GuideSource => ({ read: async () => ({ title: 'Add a', body: '', head, files }), ask })
beforeEach(() => {
  state = {}
  head = 'aaa1111'
  ask.mockClear()
})

it('writes a guide for the current head once, keeps it, and writes again only for a new head', async () => {
  const guides = new ReviewGuides(store)
  expect(guides.get(URL)).toBeNull()
  const first = await guides.write(URL, source())
  expect(first).toMatchObject({ head: 'aaa1111', summary: 'Adds a.', model: 'claude-haiku-5-5' })
  expect(first.stops).toEqual([{ path: 'src/a.ts', line: 1, why: 'The change', mechanical: false }])
  // Kept on the host, so a restart still has it.
  expect(new ReviewGuides(store).get(URL)).toEqual(first)
  await guides.write(URL, source())
  expect(ask).toHaveBeenCalledTimes(1)
  head = 'bbb2222'
  expect((await guides.write(URL, source())).head).toBe('bbb2222')
  expect(ask).toHaveBeenCalledTimes(2)
})

it('shares one write between two asks at once', async () => {
  const guides = new ReviewGuides(store)
  const [a, b] = await Promise.all([guides.write(URL, source()), guides.write(URL, source())])
  expect(a).toBe(b)
  expect(ask).toHaveBeenCalledTimes(1)
})

it('says why it cannot write one and keeps nothing', async () => {
  const guides = new ReviewGuides(store)
  await expect(guides.write(URL, { read: async () => null, ask })).rejects.toThrow('cannot read')
  head = null
  await expect(guides.write(URL, source())).rejects.toThrow('which commit')
  head = 'aaa1111'
  ask.mockResolvedValueOnce({ message: 'no', model: 'm' })
  await expect(guides.write(URL, source())).rejects.toThrow('did not answer with a guide')
  expect(guides.get(URL)).toBeNull()
})
