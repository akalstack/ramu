import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { HOST_FILES_REPO, localFileLink } from '@ramu/shared/workspace/fileLinks'
import { scratchpadRepoId } from '@ramu/shared/workspace/scratchpad'
import { currentFolderPath } from './chatFolderNames'
import { listFolderFiles, resolveInRoot } from './files'
import { listFiles } from './git'
import { currentRepositoryPath, FORMER_FOLDERS, type FormerFolder } from './repositoryFolder'
import type { Workspace } from './workspace'

type FileLinkMatch = { repoId: string; path: string; line?: number; column?: number; kind?: 'file' | 'folder' }
type Bindings = ReturnType<Workspace['fileBindings']>
/** Lists a checkout's files, shared across the links of one batch so a checkout is listed once. */
type ListFiles = (binding: Bindings[number]) => Promise<string[]>

/** How many places an ambiguous link names at most; past that, a person would search instead of choosing. */
const MAX_LINK_MATCHES = 10

const listCheckout: ListFiles = (binding) =>
  binding.folderOnly ? listFolderFiles(binding.cwd) : listFiles(binding.cwd)

/** The one place a link in chat names, or null when it names none or more than one. */
export async function resolveFileLink(
  workspace: Workspace,
  taskId: string,
  href: string,
  options: { folders?: boolean } = {},
  withheld: string[] = [],
) {
  const matches = await fileLinkMatches(workspace, taskId, href, options, withheld)
  return matches.length === 1 ? matches[0]! : null
}

/**
 * Every place each link names, in order: none when it names nothing this thread can open, several when it matches more
 * than one. Checkouts are listed once for the whole batch.
 */
export async function resolveFileLinks(
  workspace: Workspace,
  taskId: string,
  hrefs: string[],
  options: { folders?: boolean } = {},
  withheld: string[] = [],
) {
  const listings = new Map<string, Promise<string[]>>()
  const list: ListFiles = (binding) => {
    let listing = listings.get(binding.cwd)
    if (!listing) listings.set(binding.cwd, (listing = listCheckout(binding)))
    return listing
  }
  return Promise.all(hrefs.map((href) => fileLinkMatches(workspace, taskId, href, options, withheld, list)))
}

async function fileLinkMatches(
  workspace: Workspace,
  taskId: string,
  href: string,
  options: { folders?: boolean },
  withheld: string[],
  list: ListFiles = listCheckout,
): Promise<FileLinkMatch[]> {
  const written = localFileLink(href)
  if (!written) return []
  // A path from the home folder, as agents and shells write it, is that folder on this host.
  const home = /^~[\\/]/.test(written.path) ? { ...written, path: join(homedir(), written.path.slice(2)) } : written
  // A path into the chat's folder written before the folder took the chat's title leads to where it is now.
  const former = workspace.getAppState<FormerFolder[]>(FORMER_FOLDERS, [])
  const target = isAbsolute(home.path)
    ? { ...home, path: currentRepositoryPath(former, currentFolderPath(workspace, taskId, home.path)) }
    : home
  const bindings = workspace.explorerBindings(taskId),
    scope = workspace.readScope(taskId)
  const candidates = isAbsolute(target.path)
    ? [target.path]
    : [
        ...[...new Set([scope.cwd, ...bindings.map((binding) => binding.cwd)])].map((cwd) => resolve(cwd, target.path)),
        // Composer mentions start with the repository's name, which is no folder in its checkout.
        ...bindings
          .filter((binding) => binding.repoName && target.path.startsWith(`${binding.repoName}/`))
          .map((binding) => resolve(binding.cwd, target.path.slice(binding.repoName.length + 1))),
        // A mention from before the repository's folder was renamed starts with its old name.
        ...former
          .filter(({ from }) => target.path.startsWith(`${basename(from)}/`))
          .map(({ from }) => currentRepositoryPath(former, resolve(dirname(from), target.path))),
      ]
  // A file the agent wrote to its scratchpad opens there, though the scratchpad is withheld from host files below. The
  // match names the thread, since the views it opens in may belong to a checkout other threads share.
  const scratchpad = workspace.scratchpadBinding(taskId, scratchpadRepoId(taskId))
  const searched = scratchpad ? [...bindings, scratchpad] : bindings
  const matches = new Map<string, FileLinkMatch>()
  for (const candidate of candidates)
    for (const binding of searched) {
      if (binding.setupState !== 'ready') continue
      const path = relative(binding.cwd, candidate)
      try {
        const absolute = await resolveInRoot(binding.cwd, path)
        const info = await stat(absolute)
        if (info.isDirectory() && options.folders)
          matches.set(absolute, { repoId: binding.repoId, path: path.replace(/\\/g, '/'), kind: 'folder' })
        if (!info.isFile()) continue
        matches.set(absolute, {
          repoId: binding.repoId,
          path: path.replace(/\\/g, '/'),
          line: target.line,
          column: target.column,
        })
      } catch {
        /* Missing files and references outside this chat's folders are not editor targets. */
      }
    }
  if (matches.size) return [...matches.values()].slice(0, MAX_LINK_MATCHES)
  // A file beside the repositories, such as a draft in the project folder, or one the agent wrote elsewhere on the host.
  const outside = await hostFile(
    isAbsolute(target.path) ? target.path : resolve(scope.cwd, target.path),
    target,
    [...workspace.managedFolders(), ...withheld],
    options.folders === true,
  )
  if (outside) return [outside]
  return isAbsolute(target.path) || /^\.{1,2}[\\/]/.test(target.path)
    ? []
    : endingWith(bindings, target, options.folders === true, list)
}

async function hostFile(
  absolute: string,
  target: { line?: number; column?: number },
  withheld: string[],
  folders = false,
) {
  // The host-files root is `/`; a Windows path on another drive has no relative form under it.
  if (sep !== '/' || withheldPath(absolute, withheld)) return null
  try {
    const info = await stat(absolute)
    // A folder elsewhere on the host, such as a repository the agent just cloned, is still somewhere to go.
    if (info.isDirectory() && folders)
      return { repoId: HOST_FILES_REPO, path: relative('/', absolute), kind: 'folder' as const }
    if (!info.isFile()) return null
  } catch {
    return null
  }
  return { repoId: HOST_FILES_REPO, path: relative('/', absolute), line: target.line, column: target.column }
}

/**
 * Whether a file outside the thread's folders lies, after symlinks, in a folder Ramu keeps to itself: other threads'
 * worktrees and chat folders, or the host's own data with its credentials. A file that does not exist yet is judged by
 * its folder.
 */
export function withheldPath(absolute: string, roots: string[]): boolean {
  const real = (path: string): string | null => {
    try {
      return realpathSync(path)
    } catch {
      const parent = dirname(path)
      if (parent === path) return null
      const folder = real(parent)
      return folder && join(folder, basename(path))
    }
  }
  const target = real(absolute)
  if (!target) return true
  return roots.some((root) => {
    const base = real(root)
    if (!base) return false
    const rel = relative(base, target)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })
}

/**
 * Agents often write a path from somewhere inside the project rather than its root (`mobile/README.md` for
 * `apps/mobile/README.md`, `releases/x.md` under `docs/`). When the path is not found as written, the one file (or
 * folder) in this thread's checkouts whose path ends with it is the one meant. When several do, each is a match for
 * the person to choose from.
 */
async function endingWith(
  bindings: Bindings,
  target: { path: string; line?: number; column?: number },
  folders: boolean,
  list: ListFiles,
): Promise<FileLinkMatch[]> {
  const wanted = target.path.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!wanted.includes('/') && !folders) return []
  const found = new Map<string, FileLinkMatch>()
  for (const binding of bindings) {
    if (binding.setupState !== 'ready') continue
    let paths: string[]
    try {
      paths = await list(binding)
    } catch {
      continue
    }
    for (const path of paths) {
      if (path === wanted || path.endsWith(`/${wanted}`))
        found.set(`${binding.repoId}:${path}`, {
          repoId: binding.repoId,
          path,
          line: target.line,
          column: target.column,
        })
      else if (folders) {
        const at = `/${path}`.indexOf(`/${wanted}/`)
        if (at >= 0) {
          const folder = path.slice(0, at + wanted.length)
          found.set(`${binding.repoId}:${folder}/`, { repoId: binding.repoId, path: folder, kind: 'folder' })
        }
      }
      if (found.size >= MAX_LINK_MATCHES) return [...found.values()]
    }
  }
  return [...found.values()]
}
