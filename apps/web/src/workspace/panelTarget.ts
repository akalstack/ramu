import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { AUTO_PROJECT, NO_PROJECT, type Project, type ViewDescriptor } from '@ramu/shared/types'
import { useViewOnly } from '../composer/useViewOnly'
import { hostStorageFor } from '../hostStorage'
import { useHost } from './HostProvider'
import { useWorkspace, type WorkspaceApi } from './workspace'
import { isProjectCtx, isWorktreeCtx, projectCtx } from './workspaceModel'

export type ChatPanelTarget =
  | { kind: 'chat'; value: string; contextId: string; label: string }
  | {
      kind: 'project'
      value: string
      contextId: string
      projectId: string
      label: string
    }

const STORAGE_PREFIX = 'ramu.panel.target.'
const listeners = new Set<() => void>()
const announce = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSavedPanelTarget(hostId: string, chatId: string): string | null {
  try {
    return hostStorageFor(hostId).getItem(STORAGE_PREFIX + chatId)
  } catch {
    return null
  }
}

export function setSavedPanelTarget(hostId: string, chatId: string, value: string | null): void {
  try {
    const store = hostStorageFor(hostId)
    if (!value || value === chatId) store.removeItem(STORAGE_PREFIX + chatId)
    else store.setItem(STORAGE_PREFIX + chatId, value)
  } catch {
    // Ignore storage quota or sandbox errors; the selection still updates in memory if needed.
  }
  announce()
}

/**
 * What a chat's Files, Changes and terminals can show: the chat's own folder (the default), or any project on this host.
 * The checkout of a thread it started is that thread's, open beside the chat.
 */
export function chatPickerOptions(chatId: string, projects: readonly Project[]): ChatPanelTarget[] {
  return [
    { kind: 'chat', value: chatId, contextId: chatId, label: 'Project folder' },
    ...projects
      .filter((project) => project.id !== NO_PROJECT && project.id !== AUTO_PROJECT)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((project) => ({
        kind: 'project' as const,
        value: projectCtx(project.id),
        contextId: projectCtx(project.id),
        projectId: project.id,
        label: project.name,
      })),
  ]
}

/** Resolves a saved target against the current options, falling back to the project's own folder. */
export function resolveChatTarget(
  options: readonly ChatPanelTarget[],
  savedValue: string | null | undefined,
): ChatPanelTarget {
  return options.find((option) => option.value === savedValue) ?? options[0]!
}

/** Label for a terminal tab opened from a chat while viewing a project. */
export const terminalTargetTitle = (target: ChatPanelTarget): string | undefined =>
  target.kind === 'project' ? target.label : undefined

/**
 * The project (or project + thread) label for a file/diff tab opened from another checkout than the pane's own;
 * null for tabs belonging to the pane's own context.
 */
export function fileTabContextLabel(
  ws: Pick<WorkspaceApi, 'projects' | 'tasks' | 'workspaces'>,
  view: ViewDescriptor,
  workspaceId: string,
): string | null {
  if (view.kind !== 'file' && view.kind !== 'diff') return null
  const ownerId = view.kind === 'file' ? view.taskId : undefined
  if (!ownerId || ownerId === workspaceId) return null
  if (isProjectCtx(ownerId)) {
    const projectId = ownerId.slice('project:'.length)
    return ws.projects.find((project) => project.id === projectId)?.name ?? null
  }
  if (isWorktreeCtx(ownerId)) {
    const id = ownerId.slice('worktree:'.length)
    const workspace = ws.workspaces.find((entry) => entry.id === id)
    if (!workspace) return null
    const project = ws.projects.find((entry) => entry.id === workspace.projectId)
    return project ? `${project.name} · ${workspace.name}` : workspace.name
  }
  const thread = ws.tasks.find((entry) => entry.id === ownerId)
  if (!thread) return null
  const project = ws.projects.find((entry) => entry.id === thread.projectId)
  if (!project) return thread.title
  return thread.title ? `${project.name} · ${thread.title}` : project.name
}

/** Whether two open file/diff tabs belong to different checkouts or repositories. */
export function isDifferentTabSource(
  a: Extract<ViewDescriptor, { kind: 'file' | 'diff' }>,
  b: Extract<ViewDescriptor, { kind: 'file' | 'diff' }>,
  workspaceId: string,
): boolean {
  const ownerA = a.kind === 'file' ? (a.taskId ?? workspaceId) : workspaceId
  const ownerB = b.kind === 'file' ? (b.taskId ?? workspaceId) : workspaceId
  return ownerA !== ownerB || a.repoId !== b.repoId
}

export interface ChatPanelTargetState {
  isChat: boolean
  /** True only in a chat whose files this device may read. */
  showPicker: boolean
  options: ChatPanelTarget[]
  target: ChatPanelTarget
  setTarget: (value: string) => void
}

export function useChatPanelTarget(taskId: string | null): ChatPanelTargetState {
  const ws = useWorkspace()
  const host = useHost()
  const viewOnly = useViewOnly()
  const task = taskId ? ws.task(taskId) : undefined
  const isChat = !!taskId && !!task && isConversation(task)
  const saved = useSyncExternalStore(
    subscribe,
    () => (taskId ? getSavedPanelTarget(host.id, taskId) : null),
    () => null,
  )
  // A viewer is refused the files by the host.
  const showPicker = isChat && !viewOnly
  const options = useMemo(
    () => (taskId && showPicker ? chatPickerOptions(taskId, ws.projects) : []),
    [taskId, showPicker, ws.projects],
  )
  const fallback: ChatPanelTarget = useMemo(
    () => ({ kind: 'chat', value: taskId ?? '', contextId: taskId ?? '', label: 'Project folder' }),
    [taskId],
  )
  const target = showPicker && options.length ? resolveChatTarget(options, saved) : fallback
  const setTarget = useCallback(
    (value: string) => {
      if (!taskId) return
      setSavedPanelTarget(host.id, taskId, value)
    },
    [host.id, taskId],
  )
  const contextId = target.contextId
  const missingBindings = showPicker && !!contextId && contextId !== taskId && !ws.bindings[contextId]
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (missingBindings) void refreshBindings(contextId).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per missing context
  }, [missingBindings, contextId])
  return { isChat, showPicker, options, target, setTarget }
}
