import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NeedsYouChat } from '@ramu/shared/needsYou'

const state = vi.hoisted(() => ({
  model: { waiting: [], failed: [], pullRequests: [], lowMemory: [], running: [], completed: [] } as Record<
    string,
    NeedsYouChat[]
  >,
  titles: {} as Record<string, string>,
  visit: 0,
}))

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), invokeOn: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/needs-you/useNeedsYou', () => ({
  useNeedsYouModel: () => ({
    model: state.model,
    hosts: [
      {
        id: 'local',
        data: { tasks: Object.entries(state.titles).map(([id, title]) => ({ id, title })), projects: [] },
        refetch: vi.fn(),
      },
    ],
    computers: { computers: [{ id: 'local', name: 'Mac', status: 'connected' }], scope: null },
    visit: state.visit,
  }),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ setSidebar: vi.fn() }) }))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ select: vi.fn(), activeHost: 'local' }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  HostProvider: ({ children }: { children: unknown }) => children,
  useHost: () => ({ id: 'local', invoke: vi.fn() }),
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/chat/FinishThreadDialog', () => ({ finishThreads: vi.fn() }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '2m' }))
vi.mock('../src/needs-you/PendingInput', () => ({ PendingInput: () => null }))

const { HomeLive } = await import('../src/needs-you/Brief')

const chat = (taskId: string, status: NeedsYouChat['status'], title: string, lastActiveAt = 1000): NeedsYouChat => {
  state.titles[taskId] = title
  return { id: taskId, taskId, computerId: 'local', status, lastActiveAt, sessionId: `s-${taskId}` }
}
const render = () => renderToStaticMarkup(createElement(HomeLive))

describe("Ramu's home strip", () => {
  beforeEach(() => {
    state.model = { waiting: [], failed: [], pullRequests: [], lowMemory: [], running: [], completed: [] }
    state.titles = {}
    state.visit = 0
  })

  it('leaves the chat alone when nothing is going on', () => {
    expect(render()).toBe('')
  })

  it('shows what waits, what runs and what finished since the last visit', () => {
    state.visit = 500
    state.model.waiting = [chat('a', 'needs-input', 'Pick a database')]
    state.model.running = [chat('b', 'running', 'Fix login')]
    state.model.completed = [chat('c', 'idle', 'Old thing', 400), chat('d', 'idle', 'Pricing page', 900)]
    const html = render()
    expect(html).toContain('Pick a database')
    expect(html).toContain('1 question to answer')
    expect(html).toContain('Fix login')
    expect(html).toContain('1 finished since your last visit')
    expect(html).not.toContain('Old thing')
  })

  it('shows the most urgent few and sends the rest to Needs you', () => {
    state.model.waiting = ['a', 'b', 'c', 'd', 'e'].map((id) => chat(id, 'needs-input', `Thread ${id}`))
    state.model.running = ['f', 'g', 'h', 'i'].map((id) => chat(id, 'running', `Run ${id}`))
    const html = render()
    expect(html).toContain('Thread c')
    expect(html).not.toContain('Thread d')
    expect(html).toContain('2 more need you')
    expect(html).toContain('Run h')
    expect(html).not.toContain('Run i')
    expect(html).toContain('+1 running')
  })
})
