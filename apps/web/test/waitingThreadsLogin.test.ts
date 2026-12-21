import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type Task } from '@ramu/shared/types'
import { newestSettings, toBlocks } from '../src/views/agent/lib/blocks'

const tasks = vi.hoisted(() => [] as Task[])
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => 'en',
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', String(values?.[0])),
}))
vi.mock('../src/chat/LazyBulkModelDialog', () => ({ BulkModelDialog: () => null }))

const settings = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code' as const, accountId: 'work' }
const chat = {
  id: 'chat',
  projectId: 'no-project',
  channel: { id: 'ramu-chat', name: 'Chat', inApp: true },
  providers: ['claude-code'],
  createdAt: 0,
} as unknown as Task
const waits = (id: string) =>
  ({
    id,
    projectId: 'p',
    reportsTo: 'chat',
    status: 'idle',
    createdAt: 1,
    accountId: 'default',
    startSettings: DEFAULT_AGENT_SETTINGS,
  }) as unknown as Task

it('says how many waiting threads stay on another login, with a button, and nothing when none do', async () => {
  const { WaitingThreadsLogin } = await import('../src/views/agent/components/WaitingThreadsLogin')
  const draw = (...threads: Task[]) => {
    tasks.splice(0, tasks.length, chat, ...threads)
    return renderToStaticMarkup(createElement(WaitingThreadsLogin, { taskId: 'chat', settings, at: 5 }))
  }
  expect(draw(waits('a'))).toContain('1 waiting thread is still on another login.')
  const two = draw(waits('a'), waits('b'))
  expect(two).toContain('2 waiting threads are still on another login.')
  expect(two).toMatch(/<button[^>]*>Change login…/)
  expect(draw({ ...waits('a'), accountId: 'work' })).toBe('')
})

it('offers it only under the newest settings change', () => {
  const change = (accountId: string, previous: string): AgentEvent =>
    ({
      kind: 'settings',
      settings: { ...settings, accountId },
      previous: { ...settings, accountId: previous },
      reason: '',
    }) as AgentEvent
  const blocks = toBlocks([
    change('work', 'default'),
    { kind: 'user', text: 'Go' } as AgentEvent,
    change('team', 'work'),
  ])
  expect(blocks.map((_, index) => newestSettings(index, blocks))).toEqual([false, false, true])
})
