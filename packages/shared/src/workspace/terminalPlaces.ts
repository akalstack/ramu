import { threadsOf } from '../chat/threadSummary'
import { AUTO_PROJECT, NO_PROJECT, type Project, type RepositoryBinding, type Task } from '../types/workspace'
import type { ViewDescriptor } from '../types/ui'

type TerminalView = Extract<ViewDescriptor, { kind: 'terminal' }>

/** One folder a new terminal can open in. */
export interface TerminalPlace {
  key: string
  name: string
  /** `name` is Ramu's own words, to be translated, rather than a repository's name. */
  own?: boolean
  /** Where it is on the host; absent while a project's folder does not exist yet. */
  path?: string
  /** Its folder is not on the host now, so nothing can open there. */
  missing?: boolean
  /** What the terminal's view carries to open here. */
  view: Pick<TerminalView, 'taskId' | 'repoId' | 'title'>
}

/** The repository id a project's own folder goes by in the file views. */
export const OWN_FOLDER_REPO = 'general'

/**
 * What a folder in a file view is called: a conversation's own is its Project folder and a thread's without a
 * repository its Thread folder, both to be translated; any other goes by its own name.
 */
export const folderName = (
  binding: Pick<RepositoryBinding, 'repoId' | 'repoName'>,
  conversation: boolean,
): { name: string; own: boolean } =>
  binding.repoId === OWN_FOLDER_REPO
    ? { name: conversation ? 'Project folder' : 'Thread folder', own: true }
    : { name: binding.repoName, own: false }

type PlaceTask = Pick<Task, 'id' | 'status' | 'startedFrom' | 'reportsTo' | 'projectId' | 'lastActiveAt'>

/** The repositories a project's threads work in, the one worked in last first. */
export function repositoriesOfThreads(chatId: string, tasks: readonly PlaceTask[]): string[] {
  const threads = threadsOf(chatId, tasks).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  return [...new Set(threads.map((task) => task.projectId))].filter((id) => id !== NO_PROJECT && id !== AUTO_PROJECT)
}

/**
 * Where a terminal can open, the default first. A long-lived conversation has its own folder, then every repository on
 * its host, those its threads work in before the rest. A thread has its worktree or checkout, then each of its
 * repositories when it has several.
 */
export function terminalPlaces({
  taskId,
  conversation,
  tasks,
  projects,
  bindings,
}: {
  taskId: string
  conversation: boolean
  tasks: readonly PlaceTask[]
  projects: readonly Pick<Project, 'id' | 'name' | 'root' | 'reachable'>[]
  bindings: readonly RepositoryBinding[]
}): TerminalPlace[] {
  if (conversation) {
    const used = repositoriesOfThreads(taskId, tasks)
    const rank = (id: string) => (used.includes(id) ? used.indexOf(id) : used.length)
    const folder = bindings.find((binding) => binding.repoId === OWN_FOLDER_REPO)?.cwd
    return [
      { key: 'own', name: 'Project folder', own: true, ...(folder ? { path: folder } : {}), view: {} },
      ...projects
        .filter((project) => project.id !== NO_PROJECT && project.id !== AUTO_PROJECT)
        .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
        .map((project) => ({
          key: project.id,
          name: project.name,
          ...(project.root ? { path: project.root } : {}),
          ...(project.reachable === false ? { missing: true } : {}),
          view: { taskId: `project:${project.id}`, title: project.name },
        })),
    ]
  }
  const ready = bindings.filter((binding) => binding.setupState === 'ready')
  const isWorktree = ready[0]?.mode === 'worktree'
  const ownFolder = ready.some((binding) => binding.repoId === OWN_FOLDER_REPO)
  const own: TerminalPlace = {
    key: 'own',
    name: ownFolder ? 'Thread folder' : isWorktree ? 'Worktree' : 'Current checkout',
    own: true,
    view: {},
  }
  const only = ready.length === 1 ? ready[0] : undefined
  // The repository itself: the thread's folder can be the one around its worktree.
  if (only) return [{ ...own, path: only.cwd, view: ownFolder ? {} : { repoId: only.repoId } }]
  if (!ready.length) return [own]
  return [
    own,
    ...ready.map((binding) => ({
      key: binding.repoId,
      name: binding.repoName,
      path: binding.cwd,
      view: { repoId: binding.repoId },
    })),
  ]
}

/** Where a terminal runs, by name, when it is not its thread's default folder; undefined there. */
export function terminalPlaceName(
  view: Pick<TerminalView, 'taskId' | 'repoId' | 'title'>,
  bindings: readonly Pick<RepositoryBinding, 'repoId' | 'repoName'>[],
): string | undefined {
  if (view.title) return view.title
  if (!view.repoId || bindings.length < 2) return undefined
  return bindings.find((binding) => binding.repoId === view.repoId)?.repoName
}
