// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({
  invoke: vi.fn(),
  invokeOn: vi.fn(),
  invokerFor: () => vi.fn(),
  ramu: { on: () => () => {} },
  bridge: { on: () => () => {} },
}))
import { showPullRequest, showPullRequests } from '../src/git/PullRequestsPage'
import { openPage } from '../src/pages/openPage'
import { openToolSettings } from '../src/connectors/openToolSettings'
import { NAVIGATE_EVENT } from '../src/workspace/navigateEvent'

// A toast sits above Settings and stays pressable there, so what it opens must not land behind it.
const order: string[] = []
const events = [NAVIGATE_EVENT, 'ramu:open-page', 'ramu:section']
const note = (event: Event) => void order.push(event.type)
beforeEach(() => events.forEach((name) => window.addEventListener(name, note)))
afterEach(() => {
  events.forEach((name) => window.removeEventListener(name, note))
  order.length = 0
})

it('closes what is over the window before opening a pull request, an artifact or a tool', () => {
  const ws = { setSidebar: (section: string) => order.push(section) } as never
  showPullRequest(ws, 'https://example.com/pull/1', false)
  showPullRequests(ws)
  openPage('page', 'server')
  openToolSettings('mcp')
  expect(order).toEqual([
    NAVIGATE_EVENT,
    'pulls',
    NAVIGATE_EVENT,
    'pulls',
    NAVIGATE_EVENT,
    'ramu:open-page',
    NAVIGATE_EVENT,
    'ramu:section',
  ])
})
