import type { IssueRow } from '@ramu/shared/issues'
import { projectIssue } from '@ramu/shared/issueStart'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { expect, it, vi } from 'vitest'
import type { StartingThread } from '../src/workspace/startingThreads'

vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
const { beginChat } = await import('../src/chat/beginChat')

const opening = {
  text: 'Fix the pump, gently',
  attachments: [],
  settings: {},
  messageId: 'm1',
} as unknown as StartingThread
const ws = { refresh: async () => {} } as never

it('names the project after its issue, gives the agent the issue’s text and links the two', async () => {
  const calls: unknown[][] = []
  const invoke = async (...args: unknown[]) => {
    calls.push(args)
    return args[0] === 'chats.start' ? { taskId: 'p1' } : undefined
  }
  const row = {
    host: 'mac',
    projectId: 'garden',
    issue: { id: 'i4', tracker: 'github', key: 'a/b#4', url: 'https://x.test/4', title: 'Pump leaks' },
  } as unknown as IssueRow
  await beginChat(ws, invoke as never, opening, {
    works: [{ kind: 'repository', id: 'garden' }],
    issue: projectIssue(row, withHiddenContext('Fix the pump', 'It drips.'), null),
  })
  expect(calls.map(([method]) => method)).toEqual([
    'chats.start',
    'chats.setContext',
    'tasks.rename',
    'agent.start',
    'issues.attach',
  ])
  expect(calls[2]).toEqual(['tasks.rename', 'p1', 'Pump leaks'])
  expect(calls[3]![2]).toBe(withHiddenContext('Fix the pump, gently', 'It drips.'))
  expect(calls[4]).toEqual(['issues.attach', 'p1', 'i4', { url: 'https://x.test/4', key: 'a/b#4', tracker: 'github' }])
})
