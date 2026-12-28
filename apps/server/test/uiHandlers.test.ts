import { expect, it } from 'vitest'
import { GLOBAL_PAGES } from '@ramu/shared/types'
import type { HandlerContext } from '../src/ipc/types'
import { registerUiHandlers } from '../src/ipc/handlers/ui'

const methods = registerUiHandlers({ workspace: {} } as unknown as HandlerContext)
const layout = (sidebar: string) => [{ openTaskIds: [], activeTaskId: null, sidebar }]

it('saves the layout while any page that fills the main area is open', () => {
  for (const page of ['projects', 'explorer', 'search', 'scm', ...GLOBAL_PAGES])
    expect(methods['ui.setWorkspace']!.args.safeParse(layout(page)).success).toBe(true)
  expect(methods['ui.setWorkspace']!.args.safeParse(layout('elsewhere')).success).toBe(false)
  for (const page of ['inbox', 'schedules', 'cost', 'settings'])
    expect(methods['ui.setWorkspace']!.args.safeParse(layout(page)).success).toBe(false)
})

it("saves a tab with another thread's uncommitted changes, so it comes back with the thread it was opened beside", () => {
  const ui = { views: [{ kind: 'checkout', id: 'v', taskId: 'thread' }], activeViewId: 'v' }
  expect(methods['ui.setTask']!.args.safeParse(['chat', ui]).success).toBe(true)
})

it('saves the Explorer and Source control tabs beside the other tabs', () => {
  const ui = {
    views: [
      { kind: 'explorer', id: 'e' },
      { kind: 'scm', id: 's' },
      { kind: 'terminal', id: 't' },
    ],
    activeViewId: 's',
  }
  expect(methods['ui.setTask']!.args.safeParse(['chat', ui]).success).toBe(true)
})

it("saves a conversation's Aside tab with the layout", () => {
  const ui = { views: [{ kind: 'aside', id: 'a', sessionId: 'session', taskId: 'thread' }], activeViewId: 'a' }
  expect(methods['ui.setTask']!.args.safeParse(['chat', ui]).success).toBe(true)
})

it('saves every kind of tab with its pins, and leaves out only a tab it does not know', () => {
  const views = [
    { kind: 'artifact', id: 'a', artifactId: 'page', title: 'Plan' },
    { kind: 'routine', id: 'r', routineId: 'nightly', title: 'Nightly' },
    {
      kind: 'pull-request',
      id: 'p',
      repoId: 'outside:acme/api',
      url: 'https://github.com/acme/api/pull/1',
      number: 1,
      title: 'Change',
      taskId: 'thread',
    },
    { kind: 'conflict', id: 'c', repoId: 'repo', path: 'a.txt' },
    { kind: 'diff', id: 'd', repoId: 'repo', path: 'a.txt', staged: 'all', taskId: 'thread' },
    { kind: 'screen', id: 's', screen: 'device' },
    { kind: 'pulls', id: 'pulls' },
    { kind: 'outputs', id: 'outputs' },
    { kind: 'routines', id: 'routines' },
  ]
  const ui = { views: [...views, { kind: 'future', id: 'f' }], pinnedViewIds: ['p', 'a'], activeViewId: 'a' }
  const read = methods['ui.setTask']!.args.safeParse(['chat', ui])
  expect(read.data?.[1]).toEqual({ ...ui, views })
})
