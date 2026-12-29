import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task, ViewDescriptor } from '@ramu/shared/types'
import type { WorkspaceApi } from '../src/workspace/workspace'

const opened = vi.hoisted(() => [] as string[])
vi.mock('../src/git/reviews', () => ({
  useReviews: () => ({ reviews: [] }),
  openReview: (_ws: unknown, target: { id: string }) => opened.push(target.id),
}))
vi.mock('../src/git/useGitChangeCount', () => ({
  useGitChanges: (taskId: string | null) => ({ count: taskId === 'dirty' ? 1 : 0, added: 2, removed: 1 }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: vi.fn() }))

const started = (id: string, createdAt: number) =>
  ({ id, createdAt, status: 'idle', startedFrom: { groupId: 'g', taskId: 'chat' } }) as unknown as Task
const tasks = [
  { id: 'chat', projectId: 'no-project', channel: 'ramu', createdAt: 0 } as unknown as Task,
  { id: 'plain', projectId: 'p', createdAt: 0 } as unknown as Task,
  started('old', 1),
  started('clean', 2),
  started('dirty', 3),
  started('new', 4),
]
const ui = { activeTaskId: 'chat' as string | null, sidebar: 'projects' }
const openedViews: unknown[] = []
const ws = {
  tasks,
  ui,
  bindings: { dirty: [] },
  openView: (at: string, view: { kind: string; taskId: string }) => {
    openedViews.push({ at, ...view })
    opened.push(`${view.kind}:${view.taskId}`)
  },
  openTask: (id: string) => {
    ui.activeTaskId = id
  },
  openTool: (taskId: string, tool: string) => {
    opened.push(`${tool}:${taskId}`)
  },
} as unknown as WorkspaceApi
const invoke = vi.fn(async (method: string, taskId?: string) => {
  if (method === 'reviews.threadChanges') {
    const reviews = ['new', 'old'].includes(taskId!) ? [{ id: `review-${taskId}`, taskId, files: [{}] }] : []
    return { full: true, revision: 'a:1', reviews, removed: [] }
  }
  if (method === 'tasks.bindings') return [{ repoId: 'r', setupState: 'ready' }]
  return { entries: taskId === 'dirty' ? [{ path: 'a.ts' }] : [] }
})
const fallback = vi.fn()

let load: typeof import('../src/views/agent/reviewChanges')
beforeEach(async () => {
  vi.resetModules()
  load = await import('../src/views/agent/reviewChanges')
  opened.length = 0
  openedViews.length = 0
  fallback.mockClear()
  ui.activeTaskId = 'chat'
  ui.sidebar = 'projects'
})

/** One ⌘D, with the view it left on screen, and whatever it opens. */
async function press(active?: ViewDescriptor) {
  const before = opened.length
  const handled = load.reviewStartedThread(ws, invoke as never, active, fallback)
  if (handled) await vi.waitFor(() => expect(opened.length + fallback.mock.calls.length).toBeGreaterThan(before))
  return handled
}
const review = (reviewId: string) => ({ kind: 'review', reviewId }) as ViewDescriptor

it('reviews the newest started thread with changes, then the next on each press, skipping clean ones', async () => {
  await press()
  expect(opened).toEqual(['review-new'])
  // The chat stays, with the review beside it.
  expect(ui.activeTaskId).toBe('chat')
  await press(review('review-new'))
  // Uncommitted work alone opens beside the chat too, not in that thread's Source Control.
  expect(openedViews).toEqual([{ at: 'chat', kind: 'checkout', taskId: 'dirty' }])
  expect(ui.activeTaskId).toBe('chat')
  expect(ui.sidebar).toBe('projects')
  // Its changes are still shown, so the next press moves on from them.
  await press({ kind: 'checkout', taskId: 'dirty' } as ViewDescriptor)
  expect(opened.at(-1)).toBe('review-old')
})

it('carries on from where it was after going back to the chat', async () => {
  await press()
  ui.activeTaskId = 'chat'
  await press()
  expect(opened.at(-1)).toBe('checkout:dirty')
})

it('leaves ⌘D to a thread the person is in, including one reviewed before and now used', async () => {
  ui.activeTaskId = 'plain'
  expect(await press()).toBe(false)
  ui.activeTaskId = 'chat'
  await press()
  ui.activeTaskId = 'dirty'
  expect(await press({ kind: 'agent' } as ViewDescriptor)).toBe(false)
})

it("opens a card's uncommitted changes beside the thread the person is in, and Source Control only for their own", async () => {
  const workspace = await import('../src/workspace/workspace')
  vi.mocked(workspace.useWorkspace).mockReturnValue(ws)
  const card = () => {
    let changes: ReturnType<typeof load.useThreadChanges> = null
    renderToStaticMarkup(
      createElement(() => {
        changes = load.useThreadChanges('dirty')
        return null
      }),
    )
    return changes as unknown as { open: () => void }
  }
  card().open()
  expect(openedViews).toEqual([{ at: 'chat', kind: 'checkout', taskId: 'dirty' }])
  expect(ui.activeTaskId).toBe('chat')

  ui.activeTaskId = 'dirty'
  card().open()
  expect(opened.at(-1)).toBe('scm:dirty')
  expect(openedViews).toHaveLength(1)
})
