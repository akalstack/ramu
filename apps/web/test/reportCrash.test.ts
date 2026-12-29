// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'

const sent = vi.hoisted(() => [] as { method: string; input: { message: string; stack: string } }[])
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/ipc', () => ({
  invoke: async (method: string, input: never) => {
    if (method === 'problems.crash') sent.push({ method, input })
    return '1.0.0'
  },
}))
const { reportCrash } = await import('../src/problems/reportProblem')
const { noteHostCall } = await import('../src/lib/errors')

it('names the host call a failure came from, and nothing it was given', async () => {
  const error = new Error('Unknown isolated workspace')
  error.stack = ''
  noteHostCall(error, 'tasks.bindings')
  // A call made inside another keeps the one that failed.
  noteHostCall(error, 'tasks.list')
  reportCrash(error)
  const other = new Error('Unknown isolated workspace')
  other.stack = ''
  noteHostCall(other, 'git.status')
  // Not a repeat of the first: another call failed.
  reportCrash(other)
  await vi.waitFor(() => expect(sent).toHaveLength(2))
  expect(sent.map(({ input }) => input.stack)).toEqual(['at host call tasks.bindings', 'at host call git.status'])
})
