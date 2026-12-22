import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { TouchedProjects } from '@ramu/shared/chat/touchedProjects'
import {
  AUTO_PROJECT,
  NO_PROJECT,
  type Project,
  type Task,
  type ViewDescriptor,
  type WorktreeWorkspace,
} from '@ramu/shared/types'
import { useViewOnly } from '../composer/useViewOnly'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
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
      group: 'recent' | 'other'
    }
  | {
      kind: 'worktree'
      value: string
      contextId: string
      projectId: string
      projectName: string
      threadId: string
      label: string
      branch: string | null
      running: boolean
      group: 'recent'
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
 * Builds the ordered picker list for a chat's Files and Changes tabs:
 * 1. "This chat" (default)
 * 2. Projects this chat's threads worked in, latest first, each followed by live worktrees of those threads
 * 3. Other projects on this host
 */
export function chatPickerOptions({
  chatId,
  projects,
  tasks,
  touched,
  workspaces,
}: {
  chatId: string
  projects: readonly Project[]
  tasks: readonly Task[]
  touched: TouchedProjects | null | undefined
  workspaces: readonly WorktreeWorkspace[]
}): ChatPanelTarget[] {
  const self: ChatPanelTarget = { kind: 'chat', value: chatId, contextId: chatId, label: 'This chat' }
  const hostProjects = projects.filter((project) => project.id !== NO_PROJECT && project.id !== AUTO_PROJECT)
  const projectById = new Map(hostProjects.map((project) => [project.id, project]))
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const liveWorkspaces = new Set(workspaces.map((workspace) => workspace.id))

  // Group surviving started threads by project, excluding archived threads and missing projects.
  const touchedByProject = new Map<string, { latestAt: number; threads: { task: Task; branch: string | null }[] }>()
  for (const entry of touched?.threads ?? []) {
    const task = taskById.get(entry.taskId)
    if (!task || task.status === 'archived') continue
    const project = projectById.get(task.projectId)
    if (!project) continue
    const group = touchedByProject.get(project.id) ?? { latestAt: 0, threads: [] }
    group.latestAt = Math.max(group.latestAt, task.lastActiveAt ?? task.createdAt ?? 0)
    const hasLiveWorktree = !!task.workspaceId && liveWorkspaces.has(task.workspaceId) && entry.checkouts.length > 0
    if (hasLiveWorktree) {
      const branch = entry.checkouts.find((checkout) => checkout.branch)?.branch ?? null
      group.threads.push({ task, branch })
    }
    touchedByProject.set(project.id, group)
  }

  const recentProjectIds = [...touchedByProject.entries()]
    .sort((a, b) => b[1].latestAt - a[1].latestAt)
    .map(([id]) => id)
  const recentSet = new Set(recentProjectIds)

  const options: ChatPanelTarget[] = [self]
  for (const projectId of recentProjectIds) {
    const project = projectById.get(projectId)!
    options.push({
      kind: 'project',
      value: projectCtx(project.id),
      contextId: projectCtx(project.id),
      projectId: project.id,
      label: project.name,
      group: 'recent',
    })
    const threads = [...touchedByProject.get(projectId)!.threads].sort(
      (a, b) => (b.task.lastActiveAt ?? b.task.createdAt ?? 0) - (a.task.lastActiveAt ?? a.task.createdAt ?? 0),
    )
    for (const { task, branch } of threads) {
      options.push({
        kind: 'worktree',
        value: task.id,
        contextId: task.id,
        projectId: project.id,
        projectName: project.name,
        threadId: task.id,
        label: task.title,
        branch,
        running: task.status === 'running',
        group: 'recent',
      })
    }
  }

  const others = hostProjects
    .filter((project) => !recentSet.has(project.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  for (const project of others) {
    options.push({
      kind: 'project',
      value: projectCtx(project.id),
      contextId: projectCtx(project.id),
      projectId: project.id,
      label: project.name,
      group: 'other',
    })
  }
  return options
}

/** Resolves a saved target against the current options, falling back to "This chat". */
export function resolveChatTarget(
  options: readonly ChatPanelTarget[],
  savedValue: string | null | undefined,
): ChatPanelTarget {
  return options.find((option) => option.value === savedValue) ?? options[0]!
}

/** Label for a terminal tab opened from a chat while viewing another project or worktree. */
export function terminalTargetTitle(target: ChatPanelTarget): string | undefined {
  if (target.kind === 'chat') return undefined
  if (target.kind === 'project') return target.label
  return target.branch ? `${target.projectName} · ${target.branch}` : `${target.projectName} · ${target.label}`
}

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
  /** True only in a chat when the device can access files and the host supports `chats.touched`. */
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
  const touchedQuery = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'chats.touched', taskId ?? ''),
    queryFn: () => queryInvokerFor(host.id)('chats.touched', taskId!),
    enabled: isChat && !viewOnly,
    retry: false,
    staleTime: 15_000,
  })
  // Older hosts lack `chats.touched`, and viewers are refused it by the host: hide the picker in both cases.
  const showPicker = isChat && !viewOnly && touchedQuery.isSuccess
  const options = useMemo(
    () =>
      taskId && showPicker
        ? chatPickerOptions({
            chatId: taskId,
            projects: ws.projects,
            tasks: ws.tasks,
            touched: touchedQuery.data,
            workspaces: ws.workspaces,
          })
        : [],
    [taskId, showPicker, ws.projects, ws.tasks, touchedQuery.data, ws.workspaces],
  )
  const fallback: ChatPanelTarget = useMemo(
    () => ({ kind: 'chat', value: taskId ?? '', contextId: taskId ?? '', label: 'This chat' }),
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
