import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type Task } from '@ramu/shared/types'
import { newestSettings, toBlocks } from '../src/views/agent/lib/blocks'

const tasks = vi.hoisted(() => [] as Task[])
const names = vi.hoisted(() => ({ shown: true }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => 'en',
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d)\}/g, (_, at: string) => String(values?.[at])),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/models/LoginMenu', () => ({ LoginMenu: () => null, useOtherLogins: () => null }))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, id: string) => (names.shown && id === 'work' ? 'Work' : null),
}))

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

it('offers one button that moves every waiting thread to the chat’s login, and nothing when none is behind', async () => {
  const { EarlierLoginMove } = await import('../src/views/agent/components/LimitMoves')
  const draw = (...threads: Task[]) => {
    tasks.splice(0, tasks.length, chat, ...threads)
    return renderToStaticMarkup(createElement(EarlierLoginMove, { taskId: 'chat', settings, at: 5 }))
  }
  expect(draw(waits('a'))).toContain('Move to Work')
  const two = draw(waits('a'), waits('b'))
  expect(two).toContain('Move 2 threads to Work')
  expect(two.match(/<button/g)).toHaveLength(1)
  names.shown = false
  expect(draw(waits('a'))).toContain('Move to another login')
  names.shown = true
  expect(draw({ ...waits('a'), startSettings: { ...DEFAULT_AGENT_SETTINGS, accountId: 'work' } })).toBe('')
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
    { kind: 'user', text: 'Hi' } as AgentEvent,
    change('work', 'default'),
    { kind: 'user', text: 'Go' } as AgentEvent,
    change('team', 'work'),
  ])
  expect(blocks.map((_, index) => newestSettings(index, blocks))).toEqual([false, false, false, true])
})
