import { expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({ copyText: async () => {} }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => null }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))

const { commitRefs, refLabel } = await import('../src/sidebar/CommitHistoryRow')

it("badges other refs, and names the remote's copy of the branch checked out by the remote alone", () => {
  expect(commitRefs('HEAD -> main, origin/main, tag: v1.0', 'main')).toEqual(['origin/main', 'v1.0'])
  expect(refLabel('origin/main', 'main')).toBe('origin')
  expect(refLabel('origin/feature', 'main')).toBe('origin/feature')
  expect(refLabel('upstream/team/main', 'main')).toBe('upstream/team/main')
  expect(refLabel('v1.0', 'main')).toBe('v1.0')
})
