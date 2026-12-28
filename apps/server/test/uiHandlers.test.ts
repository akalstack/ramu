import { expect, it } from 'vitest'
import { GLOBAL_PAGES, type TaskUiState, type WorkspaceUiState } from '@ramu/shared/types'
import type { SavedView, SavedViewKind } from '@ramu/shared/workspace/savedViews'
import { persistentTaskUi } from '@ramu/shared/workspace/sourceNavigation'
import { openDb } from '../src/db'
import type { HandlerContext } from '../src/ipc/types'
import { registerUiHandlers, type AcceptedView } from '../src/ipc/handlers/ui'
import { Workspace } from '../src/workspace/workspace'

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

/** One of each kind that is saved: a kind added to the types without its example here, or to the host, fails the build. */
const SAVED: { [Kind in SavedViewKind]: Extract<AcceptedView & SavedView, { kind: Kind }> } = {
  agent: { kind: 'agent', id: 'agent', sessionId: 'session', repoId: 'repo' },
  file: { kind: 'file', id: 'file', repoId: 'repo', path: 'a.txt', taskId: 'thread', readOnly: true },
  diff: { kind: 'diff', id: 'diff', repoId: 'repo', path: 'a.txt', staged: 'all', taskId: 'thread' },
  git: { kind: 'git', id: 'git', repoId: 'repo', title: 'Commit', oid: 'a'.repeat(40) },
  conflict: { kind: 'conflict', id: 'conflict', repoId: 'repo', path: 'a.txt' },
  'pull-request': {
    kind: 'pull-request',
    id: 'pull-request',
    repoId: 'outside:acme/api',
    url: 'https://github.com/acme/api/pull/1',
    number: 1,
    title: 'Change',
    taskId: 'thread',
  },
  review: { kind: 'review', id: 'review', reviewId: 'r', taskId: 'thread' },
  checkout: { kind: 'checkout', id: 'checkout', taskId: 'thread' },
  artifact: { kind: 'artifact', id: 'artifact', artifactId: 'page', title: 'Plan' },
  routine: { kind: 'routine', id: 'routine', routineId: 'nightly', title: 'Nightly' },
  browser: { kind: 'browser', id: 'browser', url: 'https://example.com' },
  screen: { kind: 'screen', id: 'screen', screen: 'device' },
  terminal: { kind: 'terminal', id: 'terminal', repoId: 'repo' },
  explorer: { kind: 'explorer', id: 'explorer' },
  scm: { kind: 'scm', id: 'scm' },
  sources: { kind: 'sources', id: 'sources' },
  aside: { kind: 'aside', id: 'aside', sessionId: 'session', taskId: 'thread' },
  agents: { kind: 'agents', id: 'agents', sessionId: 'session', dedicated: true, agentId: 'helper' },
  command: { kind: 'command', id: 'command', sessionId: 'session', commandId: 'c', commandKind: 'terminal' },
  pulls: { kind: 'pulls', id: 'pulls' },
  outputs: { kind: 'outputs', id: 'outputs' },
  routines: { kind: 'routines', id: 'routines' },
  repositories: { kind: 'repositories', id: 'repositories' },
  started: { kind: 'started', id: 'started' },
}

it('brings back every kind of tab with its pins, and leaves out only a tab it does not know', () => {
  const db = openDb(':memory:')
  const workspace = new Workspace(db, '/tmp/ramu-ui-handlers')
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  db.exec(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('thread', 'p', 'Thread', 'current', 'idle', 0)",
  )
  const id = 'thread'
  const handlers = registerUiHandlers({ workspace } as unknown as HandlerContext)
  const views = Object.values(SAVED)
  const ui = { views, pinnedViewIds: ['pull-request', 'artifact'], activeViewId: 'artifact' }
  // What the window sends: tabs a thread shows by itself are named only as the active one.
  const drawn = [{ kind: 'threads', id: 'threads' } as const, { kind: 'start', id: 'start' } as const]
  expect(persistentTaskUi({ ...ui, views: [...drawn, ...views] })).toEqual(ui)
  const args = handlers['ui.setTask']!.args.parse([id, { ...ui, views: [...views, { kind: 'future', id: 'f' }] }])
  handlers['ui.setTask']!.run(...(args as [string, TaskUiState]))
  const [layout] = handlers['ui.setWorkspace']!.args.parse([
    { openTaskIds: [id], activeTaskId: id, sidebar: 'projects' },
  ])
  handlers['ui.setWorkspace']!.run(layout as WorkspaceUiState)
  const saved = handlers['ui.get']!.run() as { tasks: Record<string, TaskUiState> }
  expect(saved.tasks[id]).toEqual(ui)
  db.close()
})
