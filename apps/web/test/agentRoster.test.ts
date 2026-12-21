import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentTask } from '@ramu/shared/types'
import { AgentRoster } from '../src/views/agent/components/AgentRoster'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  useLanguage: () => 'en',
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _variant, size: _size, ...props }: Record<string, unknown>) => createElement('button', props),
}))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({
  AgentTaskRow: ({ task }: { task: AgentTask }) => createElement('i', { 'data-agent': task.agentId }),
}))

const task = (agentId: string, status: string, endedAt?: number) =>
  ({ agentId, name: agentId, status, startedAt: 1, endedAt, taskType: 'local_agent' }) as unknown as AgentTask
const render = (tasks: AgentTask[], inline: boolean) =>
  renderToStaticMarkup(createElement(AgentRoster, { tasks, live: true, onOpen: () => {}, onStop: () => {}, inline }))
const shown = (html: string) => [...html.matchAll(/data-agent="([^"]+)"/g)].map((match) => match[1])

it('shows the working agents in the summary and folds the finished ones behind one row', () => {
  const html = render([task('a', 'completed', 5), task('b', 'running'), task('c', 'completed', 9)], true)
  expect(shown(html)).toEqual(['b'])
  expect(html).toContain('2 agents done')
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('<h3')
  expect(render([task('a', 'completed', 5)], true)).toContain('1 agent done')
  expect(render([task('b', 'running')], true)).not.toContain('done')
})

it('keeps the panel list with its headings', () => {
  const html = render([task('b', 'running'), task('a', 'completed', 5)], false)
  expect(html).toContain('<h3')
  expect(html).toContain('Running · 1')
})
