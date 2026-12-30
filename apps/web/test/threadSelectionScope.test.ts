import { createElement, memo } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { mountFake } from './fakeDom'

const store = vi.hoisted(() => ({
  tasks: [{ id: 'picked', status: 'idle', pinnedAt: null }],
  changed: [] as string[],
}))

vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mini', invoke: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const { tasks } = store
    return {
      tasks,
      changeThread: async (id: string) => void store.changed.push(`${id} of ${tasks.length}`),
    }
  },
}))
vi.mock('../src/sidebar/projects/threadUndo', () => ({ offerThreadUndo: vi.fn() }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: { clear: vi.fn() },
  useThreadSelection: () => new Set(['picked', 'on-another-host']),
}))
vi.mock('../src/chat/ThreadRoutinesDialog', () => ({
  confirmArchive: vi.fn(),
  offerRoutines: vi.fn(),
  reopens: async () => '',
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

it('leaves the rows alone when the list is drawn again, and still acts on the threads as they are now', async () => {
  let drawn = 0
  let bulk: ReturnType<typeof useBulkActionsContext> = null
  const SteadyRow = memo(function SteadyRow() {
    drawn += 1
    bulk = useBulkActionsContext()
    return null
  })
  const list = () => createElement(ThreadSelectionScope, null, createElement(SteadyRow))
  const dom = mountFake()
  dom.render(list())
  expect(drawn).toBe(1)
  // Another thread started: the store is a new one, and the list around the rows is drawn again.
  store.tasks = [...store.tasks, { id: 'other', status: 'running', pinnedAt: null }]
  dom.render(list())
  dom.render(list())
  expect(drawn).toBe(1)
  bulk!.pin([store.tasks[0] as never])
  await vi.waitFor(() => expect(store.changed).toEqual(['picked of 2']))
  dom.unmount()
})
