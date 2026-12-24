import { useMemo, type ReactNode } from 'react'
import type { ViewDescriptor } from '@ramu/shared/types'
import { useHost } from './HostProvider'
import { setSavedPanelTarget } from './panelTarget'
import { useWorkspace, WorkspaceStore, type WorkspaceApi } from './workspace'
import { workspaceToolOf, type ViewInput } from './workspaceModel'

/** The tabs that read a checkout, so one shown in another thread's pane must name whose it is. */
type CheckoutView = Extract<ViewInput, { kind: 'file' | 'diff' | 'git' | 'conflict' | 'pull-request' | 'terminal' }>
const readsCheckout = (view: ViewInput): view is CheckoutView =>
  ['file', 'diff', 'git', 'conflict', 'pull-request', 'terminal'].includes(view.kind)

/**
 * The store for what is shown of `owner`'s checkout inside another thread's pane, such as a project browsed from a
 * chat: its files, changes and pull requests open beside that chat, as its own tabs that name `owner`, instead of in
 * `owner`'s own pane, which is not on screen. Closing and unsaved edits follow those tabs.
 */
export function borrowedStore(
  ws: WorkspaceApi,
  { hostId, owner, pane, readOnly }: { hostId: string; owner: string; pane: string; readOnly: boolean },
): WorkspaceApi {
  const home = ws.workspaceOf(owner)
  if (home === ws.workspaceOf(pane)) return ws
  const ours = (taskId: string) => ws.workspaceOf(taskId) === home
  const beside = (ws.taskUi[pane]?.views ?? []).filter(
    (view: ViewDescriptor) => 'taskId' in view && !!view.taskId && ours(view.taskId),
  )
  const isBeside = (viewId: string) => beside.some((view) => view.id === viewId)
  const placeOf = (taskId: string, viewId: string) => (ours(taskId) && isBeside(viewId) ? pane : taskId)
  const own = ws.taskUi[home] ?? { views: [], activeViewId: null }
  return {
    ...ws,
    taskUi: { ...ws.taskUi, [home]: { ...own, views: [...own.views, ...beside] } },
    openView: (taskId, view) => {
      if (!ours(taskId) || !readsCheckout(view)) return ws.openView(taskId, view)
      ws.openView(pane, {
        ...view,
        taskId: owner,
        ...(view.kind === 'file' && readOnly ? { readOnly: true as const } : {}),
      })
    },
    closeView: (taskId, viewId) => ws.closeView(placeOf(taskId, viewId), viewId),
    closeViews: (taskId, viewIds) => {
      const here = ours(taskId) ? viewIds.filter(isBeside) : []
      if (here.length) ws.closeViews(pane, here)
      const rest = viewIds.filter((id) => !here.includes(id))
      if (rest.length) ws.closeViews(taskId, rest)
    },
    activateView: (taskId, viewId) => ws.activateView(placeOf(taskId, viewId), viewId),
    keepView: (taskId, viewId) => ws.keepView(placeOf(taskId, viewId), viewId),
    renameFileViews: (taskId, repoId, path, destination) => {
      ws.renameFileViews(taskId, repoId, path, destination)
      if (ours(taskId)) ws.renameFileViews(pane, repoId, path, destination, owner)
    },
    // Files and Changes list what the pane's picker names, so showing something there picks this checkout first.
    setSidebar: (sidebar) => {
      if (workspaceToolOf(sidebar)) setSavedPanelTarget(hostId, pane, owner)
      ws.setSidebar(sidebar)
    },
  }
}

/** Everything below shows `owner`'s checkout in `pane` (see `borrowedStore`); nothing changes when they share one. */
export function BorrowedCheckout({
  owner,
  pane,
  readOnly = false,
  children,
}: {
  owner: string
  pane: string
  readOnly?: boolean
  children: ReactNode
}) {
  const ws = useWorkspace()
  const { id: hostId } = useHost()
  const store = useMemo(() => borrowedStore(ws, { hostId, owner, pane, readOnly }), [ws, hostId, owner, pane, readOnly])
  return <WorkspaceStore store={store}>{children}</WorkspaceStore>
}
