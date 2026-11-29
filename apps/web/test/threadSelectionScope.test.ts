import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mini', invoke: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [{ id: 'picked', status: 'idle', pinnedAt: null }] }),
}))
vi.mock('../src/sidebar/projects/threadUndo', () => ({ offerThreadUndo: vi.fn() }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: { clear: vi.fn() },
  useThreadSelection: () => new Set(['picked', 'on-another-host']),
}))
vi.mock('../src/chat/FinishThreadDialog', () => ({ finishThreads: vi.fn() }))
vi.mock('../src/chat/DeleteThreadDialog', () => ({ DeleteThreadDialog: () => null }))
vi.mock('../src/workspace/threadListMotion', () => ({ animateThreadListChange: (run: () => unknown) => run() }))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, unknown>) => text.replace('{0}', String(values?.[0])),
  useLanguage() {},
}))
import { ThreadSelectionScope, useBulkActionsContext } from '../src/sidebar/projects/ThreadSelectionBar'

const Row = () => createElement('i', null, useBulkActionsContext() ? 'selectable' : 'plain')
const html = (outer: boolean) =>
  renderToStaticMarkup(
    createElement(
      ThreadSelectionScope,
      { enabled: outer, children: undefined },
      createElement(Row),
      createElement(ThreadSelectionScope, null, createElement(Row)),
    ),
  )
const count = (text: string, part: string) => text.split(part).length - 1

it('gives merged lists and the list inside them one selection bar, counting only threads of the host on screen', () => {
  const markup = html(true)
  expect(count(markup, 'role="toolbar"')).toBe(1)
  expect(count(markup, 'selectable')).toBe(2)
  expect(markup).toContain('1 selected')
})

it('leaves selection to the inner list when the outer one is off', () => {
  const markup = html(false)
  expect(count(markup, 'role="toolbar"')).toBe(1)
  expect(markup.indexOf('plain')).toBeLessThan(markup.indexOf('role="toolbar"'))
  expect(count(markup, 'selectable')).toBe(1)
})
