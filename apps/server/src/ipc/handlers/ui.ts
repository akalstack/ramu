import { isWorkspaceContext } from '@ramu/shared/resources'
import { z } from 'zod'
import { GLOBAL_PAGES, type TaskUiState, type WorkspaceUiState } from '@ramu/shared/types'
import type { SavedView } from '@ramu/shared/workspace/savedViews'
import { id, relPath } from '../schemas'
import type { RegisterHandlers } from '../types'

const viewSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('agent'),
    id,
    sessionId: id,
    repoId: id.optional(),
    sourceSeq: z.number().int().positive().optional(),
    sourceRequestId: id.optional(),
    focusRequestId: id.optional(),
  }),
  z.object({
    kind: z.literal('file'),
    id,
    repoId: id,
    path: relPath,
    preview: z.boolean().optional(),
    taskId: id.optional(),
    readOnly: z.literal(true).optional(),
    selection: z
      .object({
        line: z.number().int().positive(),
        column: z.number().int().positive(),
        endColumn: z.number().int().positive(),
        requestId: id,
      })
      .optional(),
  }),
  z.object({
    kind: z.literal('diff'),
    id,
    repoId: id,
    path: relPath,
    staged: z.union([z.boolean(), z.literal('all')]),
    stash: z.boolean().optional(),
    oid: z
      .string()
      .regex(/^[a-f0-9]{40,64}$/)
      .optional(),
    taskId: id.optional(),
  }),
  z.object({
    kind: z.literal('git'),
    id,
    repoId: id,
    title: z.string().max(1000),
    oid: z
      .string()
      .regex(/^[a-f0-9]{40,64}$/)
      .optional(),
    url: z
      .string()
      .max(2000)
      .regex(/^https:\/\//)
      .optional(),
    taskId: id.optional(),
  }),
  z.object({ kind: z.literal('conflict'), id, repoId: id, path: relPath, taskId: id.optional() }),
  z.object({
    kind: z.literal('pull-request'),
    id,
    // Longer than an id for a repository no project holds, which it names by its service and address.
    repoId: z.string().min(1).max(1000),
    url: z
      .string()
      .max(2000)
      .regex(/^https?:\/\//),
    number: z.number().int().positive(),
    title: z.string().max(1000),
    taskId: id.optional(),
  }),
  z.object({ kind: z.literal('artifact'), id, artifactId: id, title: z.string().max(1000) }),
  z.object({ kind: z.literal('routine'), id, routineId: id, title: z.string().max(1000) }),
  z.object({ kind: z.literal('screen'), id, screen: z.enum(['computer', 'device']) }),
  z.object({ kind: z.literal('pulls'), id }),
  z.object({ kind: z.literal('outputs'), id }),
  z.object({ kind: z.literal('routines'), id }),
  z.object({
    kind: z.literal('review'),
    id,
    reviewId: id,
    taskId: id,
    fileId: id.optional(),
    threadId: id.optional(),
    requestId: id.optional(),
  }),
  z.object({ kind: z.literal('checkout'), id, taskId: id }),
  z.object({ kind: z.literal('explorer'), id }),
  z.object({ kind: z.literal('scm'), id }),
  z.object({ kind: z.literal('sources'), id }),
  z.object({ kind: z.literal('repositories'), id }),
  z.object({ kind: z.literal('started'), id }),
  z.object({ kind: z.literal('aside'), id, sessionId: id, taskId: id.optional() }),
  z.object({
    kind: z.literal('agents'),
    id,
    sessionId: id,
    taskId: id.optional(),
    agentId: z.string().max(500).optional(),
    dedicated: z.boolean().optional(),
    returnViewId: id.nullable().optional(),
  }),
  z.object({
    kind: z.literal('command'),
    id,
    sessionId: id,
    taskId: id.optional(),
    commandId: z.string().max(500),
    commandKind: z.enum(['terminal', 'provider']),
    name: z.string().max(1000).optional(),
    returnViewId: id.nullable().optional(),
  }),
  z.object({
    kind: z.literal('browser'),
    id,
    url: z.string().max(4000).optional(),
    tabId: z.string().uuid().optional(),
    profileId: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
      .optional(),
  }),
  z.object({
    kind: z.literal('terminal'),
    id,
    repoId: id.optional(),
    backgroundId: z.string().uuid().optional(),
    taskId: id.optional(),
    backgroundTaskId: id.optional(),
  }),
])
/** A tab this host saves; the tests hold it to the kinds that are saved (`savedViews.ts`). */
export type AcceptedView = z.infer<typeof viewSchema>
const taskUiSchema = z.object({
  // A newer app may have a kind of tab this host does not know: that tab is left out, never the whole layout.
  views: z
    .array(z.unknown())
    .max(200)
    .transform((views): SavedView[] =>
      views.flatMap((view) => {
        const read = viewSchema.safeParse(view)
        return read.success ? [read.data] : []
      }),
    ),
  pinnedViewIds: z.array(id).max(200).optional(),
  activeViewId: id.nullable(),
  activeAgentViewId: id.nullable().optional(),
  dockWidth: z.number().int().min(280).max(2000).optional(),
  activeTerminalId: id.nullable().optional(),
  terminalReturnViewId: id.nullable().optional(),
  terminalOpen: z.boolean().optional(),
  terminalGroups: z
    .array(z.object({ id, terminalIds: z.array(id).min(1).max(200), layout: z.enum(['horizontal', 'vertical']) }))
    .max(200)
    .optional(),
  terminalTabPosition: z.enum(['top', 'right']).optional(),
  terminalHeight: z.number().int().min(120).max(2000).optional(),
  terminalDock: z.enum(['right', 'bottom']).optional(),
})
const workspaceUiSchema = z.object({
  openTaskIds: z.array(id).max(100),
  activeTaskId: id.nullable(),
  // Every page the window can open; a page missing here made saving the layout fail while it was open.
  sidebar: z.enum(['projects', 'explorer', 'search', 'scm', ...GLOBAL_PAGES]),
  collapsed: z.array(z.string().max(200)).max(500).optional(),
})

/** Which tabs, terminals and sidebar state the window restores. */
export const registerUiHandlers: RegisterHandlers = ({ workspace }) => ({
  'ui.get': {
    args: z.tuple([]),
    run: () => {
      const ws = workspaceUiSchema.parse(
        workspace.getAppState('workspace', { openTaskIds: [], activeTaskId: null, sidebar: 'projects' }),
      )
      const tasks: Record<string, TaskUiState> = {}
      for (const t of ws.openTaskIds) {
        try {
          tasks[t] = workspace.getTaskUi(t)
          if (!isWorkspaceContext(t)) {
            const task = workspace.getTask(t)
            const context = task.workspaceId ? `worktree:${task.workspaceId}` : `project:${task.projectId}`
            tasks[context] = workspace.getTaskUi(context)
          }
        } catch {
          /* task removed */
        }
      }
      // Restore checkout preferences even when that project was closed at shutdown.
      for (const project of workspace.listProjects()) {
        const context = `project:${project.id}`
        tasks[context] ??= workspace.getTaskUi(context)
      }
      for (const isolated of workspace.listWorkspaces()) {
        const context = `worktree:${isolated.id}`
        tasks[context] ??= workspace.getTaskUi(context)
      }
      return { workspace: ws, tasks }
    },
  },
  'ui.setWorkspace': {
    args: z.tuple([workspaceUiSchema]),
    run: (ui: WorkspaceUiState) => workspace.setAppState('workspace', ui),
  },
  'ui.setTask': {
    args: z.tuple([id, taskUiSchema]),
    run: (taskId: string, ui: TaskUiState) => workspace.setTaskUi(taskId, ui),
  },
})
