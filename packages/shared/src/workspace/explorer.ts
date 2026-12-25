import type { DirEntry, RepositoryBinding, WorktreeWorkspace } from '../types'
export const explorerKey = (host: string, context: string, repo: string, path: string) =>
  JSON.stringify([host, context, repo, path])
/**
 * What an open file's text is read from, for telling when to read it again: a repository's checkout (another worktree
 * of it holds another copy), or a thread's own folder wherever it is, since a chat's folder renamed after the chat holds
 * the same files and an edit not saved yet must stay.
 */
export const fileSource = (binding: Pick<RepositoryBinding, 'taskId' | 'repoId' | 'cwd' | 'folderOnly'>): string =>
  binding.folderOnly ? JSON.stringify([binding.taskId, binding.repoId]) : binding.cwd
export const sortEntries = (entries: DirEntry[]) =>
  [...entries].sort((a, b) => (a.kind === b.kind ? a.path.localeCompare(b.path) : a.kind === 'dir' ? -1 : 1))
export function projectExplorerContext(host: string, projectId: string): string {
  const prefix = `${host}:`
  if (!projectId.startsWith(prefix) || projectId.length === prefix.length)
    throw new Error('Repository belongs to another host')
  return `project:${projectId.slice(prefix.length)}`
}

/**
 * Workspace IDs are server-local, so a catalog joins only projects from its own host. Another host's project has none
 * here: a screen can hold one for a moment while its host or project changes, and that must not fail the screen.
 */
export function projectWorkspaces(
  host: string,
  projectId: string,
  workspaces: WorktreeWorkspace[],
): WorktreeWorkspace[] {
  const prefix = `${host}:`
  if (!projectId.startsWith(prefix) || projectId.length === prefix.length) return []
  const rawProject = projectId.slice(prefix.length)
  return workspaces.filter((workspace) => workspace.projectId === rawProject)
}
/** The folder holding a relative path, '' for one at the root: the folder a change reloads, or the one up from it. */
export const parentFolder = (path: string): string => {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/** The root and strict ancestors needed to reveal a relative file path. Invalid deep links cannot widen scope. */
export function explorerAncestors(path: string): string[] {
  if (
    !path ||
    path.length > 4096 ||
    path.includes('\\') ||
    path.includes(String.fromCharCode(0)) ||
    path.startsWith('/') ||
    /^[A-Za-z]:/.test(path)
  )
    return []
  const parts = path.split('/')
  if (parts.length > 81 || parts.some((part) => !part || part === '.' || part === '..')) return []
  return ['', ...parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))]
}

export const EXPLORER_SEARCH_LIMIT = 200

/** Case-insensitive path match over the bounded quick-open index. Same-named files in different repositories stay distinct; the result never exceeds the limit. */
export function searchExplorerFiles<T extends { repoId: string; path: string }>(
  files: T[],
  query: string,
  limit = EXPLORER_SEARCH_LIMIT,
): T[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const matches: T[] = []
  for (const file of files) {
    if (!file.path.toLowerCase().includes(needle)) continue
    matches.push(file)
    if (matches.length >= limit) break
  }
  return matches
}
