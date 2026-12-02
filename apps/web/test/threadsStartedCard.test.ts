import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ThreadsStartedCard } from '../src/views/agent/components/StartedThreads'

vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    tasks: [{ id: 'local-1', title: 'Release desktop and mobile, publish iOS', status: 'running' }],
    openTask: vi.fn(),
  }),
}))

it('makes a thread on this host one row that opens it and says how it is doing', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        {
          taskId: 'local-1',
          title: 'Release desktop and mobile, publish iOS',
          projectName: 'ramu',
          note: 'Runs on Opus',
        },
      ],
    }),
  )
  expect(html).toContain('Started a thread')
  expect(html).toContain('<button')
  expect(html).toContain('Working · ')
  expect(html).toContain('ramu')
  expect(html).toContain('Runs on Opus')
})

it('lists a thread on another host without an open button, with its host and wait', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        { taskId: 'remote-1', title: 'Build', projectName: 'ramu', host: 'studio', pending: true },
        { taskId: '', title: 'Lint', projectName: 'ramu', error: 'No provider signed in' },
      ],
    }),
  )
  expect(html).toContain('Started 2 threads')
  expect(html).not.toContain('<button')
  expect(html).toContain('ramu · on studio · Waiting for studio')
  expect(html).toContain('No provider signed in')
})
