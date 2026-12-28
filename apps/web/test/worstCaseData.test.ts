import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { CommentAvatar } from '../src/git/CommentAvatar'
import { LineStats } from '../src/git/LineStats'
import { FileToolCounts } from '../src/views/agent/components/FileToolCounts'
import { RoleTag } from '../src/views/agent/components/TaskStatus'

// The role tag's module also draws provider marks, which reach the window's bridge.
vi.mock('../src/chat/AgentControls', () => ({ providerName: String }))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage() {},
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'host', invoke: vi.fn() }) }))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: undefined }),
}))

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element)

it('writes a generated lockfile’s line counts with separators, in the edit row and in Changes', () => {
  expect(render(createElement(FileToolCounts, { added: 48213, removed: 1284 }))).toContain('+48,213')
  const stats = render(createElement(LineStats, { files: [{ binary: false, addedLines: 48213, removedLines: 1284 }] }))
  expect(stats).toContain('−1,284')
  expect(stats).toContain('48,213 lines added')
})

it('leaves out a count of no lines, and both for a file that was only renamed', () => {
  const drawn = (addedLines: number, removedLines: number) =>
    render(createElement(LineStats, { files: [{ binary: false, addedLines, removedLines }] })).replace(/<[^>]+>/g, '')
  expect([drawn(1, 0), drawn(0, 77), drawn(2, 3), drawn(0, 0)]).toEqual(['+1', '−77', '+2−3', ''])
})

it('takes initials by letter, never half an emoji or a bare accent', () => {
  const initials = (name: string) => render(createElement(CommentAvatar, { name })).replace(/<[^>]+>/g, '')
  expect(initials('🦊 Fox')).toBe('🦊F')
  expect(initials('👩🏽‍💻 Priya')).toBe('👩🏽‍💻P')
  expect(initials('Ólafur Darri Ólafsson')).toBe('ÓD')
  expect(initials('dana')).toBe('D')
  expect(initials('王秀英')).toBe('王')
})

it('cuts a plugin agent’s long type short with the whole name as its tip, so the row keeps its status', () => {
  const html = render(
    createElement(RoleTag, { task: { taskType: 'local_agent', agentType: 'pr-review-toolkit:silent-failure-hunter' } }),
  )
  expect(html).toContain('max-w-48')
  expect(html).toContain('truncate')
  expect(html).toContain('title="Sub-agent · pr-review-toolkit:silent-failure-hunter"')
})
