import { explorerAncestors, parentFolder } from '@ramu/shared/workspace/explorer'

/** A folder in the Explorer: a repository and a path inside it, where '' is the repository's root. */
export interface ExplorerFolder {
  repoId: string
  path: string
}

export interface ExplorerNavigation {
  /** The open folder; null is the top, which lists the repositories when a checkout has several. */
  folder: ExplorerFolder | null
  /** Where each visited folder was scrolled to, by `explorerFolderKey`. */
  offsets: Record<string, number>
  at: number
}
const PREFIX = ':explorer-navigation:'
const MAX_SCOPES = 12
const MAX_FOLDERS = 80
const MAX_OFFSET = 10_000_000
const keyOf = (host: string, context: string) => `${host}${PREFIX}${encodeURIComponent(context)}`

/** Names a folder for remembered scroll offsets; '' is the top. Distinct for any repository id and path. */
export const explorerFolderKey = (folder: ExplorerFolder | null): string =>
  folder ? JSON.stringify([folder.repoId, folder.path]) : ''

const relativePath = (path: unknown): path is string =>
  typeof path === 'string' && (path === '' || explorerAncestors(path).length > 0)

function parseFolder(value: unknown): ExplorerFolder | null {
  if (!value || typeof value !== 'object') return null
  const { repoId, path } = value as Record<string, unknown>
  if (typeof repoId !== 'string' || !repoId || repoId.length > 256 || !relativePath(path)) return null
  return { repoId, path }
}

function parseOffsets(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, number] =>
      entry[0].length <= 4096 && typeof entry[1] === 'number' && Number.isFinite(entry[1]),
  )
  // The latest folders come last, so the oldest are the ones dropped.
  return Object.fromEntries(
    entries.slice(-MAX_FOLDERS).map(([key, offset]) => [key, Math.max(0, Math.min(offset, MAX_OFFSET))]),
  )
}

/** An older saved tree (`{ expanded, offset }`) has no open folder, so it lands at the top. */
function parse(value: unknown): ExplorerNavigation | null {
  if (typeof value !== 'string' || value.length > 100_000) return null
  try {
    const data: unknown = JSON.parse(value)
    if (!data || typeof data !== 'object') return null
    const { folder, offsets, at } = data as Record<string, unknown>
    if (typeof at !== 'number' || !Number.isFinite(at)) return null
    return { folder: parseFolder(folder), offsets: parseOffsets(offsets), at }
  } catch {
    return null
  }
}

/** Navigation only: no directory listings, file contents, search text or mutation intent. */
export function readExplorerNavigation(
  drafts: Record<string, string>,
  host: string,
  context: string,
): ExplorerNavigation {
  return parse(drafts[keyOf(host, context)]) ?? { folder: null, offsets: {}, at: 0 }
}

export function rememberExplorerNavigation(
  drafts: Record<string, string>,
  host: string,
  context: string,
  navigation: Omit<ExplorerNavigation, 'at'>,
  now = Date.now(),
): Record<string, string> {
  if (!Number.isFinite(now)) return drafts
  const key = keyOf(host, context)
  const value = parse(JSON.stringify({ ...navigation, at: now }))
  if (!value) return drafts
  const next = { ...drafts, [key]: JSON.stringify(value) }
  const entries = Object.entries(next)
    .filter(([name]) => name.includes(PREFIX))
    .map(([name, text]) => ({ name, at: parse(text)?.at ?? -Infinity }))
    .sort((a, b) => b.at - a.at)
  for (const entry of entries.slice(MAX_SCOPES)) delete next[entry.name]
  return next
}

/** Records a folder's scroll offset as the most recent one, so the bound drops the folders visited longest ago. */
export function withOffset(offsets: Record<string, number>, key: string, offset: number): Record<string, number> {
  const next = { ...offsets }
  delete next[key]
  next[key] = Math.max(0, Math.min(Number.isFinite(offset) ? offset : 0, MAX_OFFSET))
  return parseOffsets(next)
}

/**
 * The folder to open for a checkout's repositories: the saved one while its repository is still bound, else the top.
 * With one repository the top is that repository's root; with several it is the list of repositories (null).
 */
export function restoreExplorerFolder(saved: ExplorerFolder | null, repoIds: readonly string[]): ExplorerFolder | null {
  if (saved && repoIds.includes(saved.repoId)) return saved
  const only = repoIds.length === 1 ? repoIds[0] : undefined
  return only === undefined ? null : { repoId: only, path: '' }
}

/** The folder one step up, null for the repository list, or undefined at the top, which has none. */
export function explorerParent(folder: ExplorerFolder | null, multiRoot: boolean): ExplorerFolder | null | undefined {
  if (!folder) return undefined
  if (folder.path) return { repoId: folder.repoId, path: parentFolder(folder.path) }
  return multiRoot ? null : undefined
}

/** The folder a search result or link lands in: a folder opens itself, a file opens the folder holding it. */
export const explorerFolderOf = (repoId: string, path: string, kind: 'file' | 'dir'): ExplorerFolder => ({
  repoId,
  path: kind === 'dir' ? path : parentFolder(path),
})

export type ExplorerCrumb = { folder: ExplorerFolder | null; name: string }

/**
 * Every folder from the top down to `folder`, each one a step the breadcrumb bar can jump to. With several
 * repositories the first step is their list (`topName`); with one it is the repository's root.
 */
export function explorerCrumbs(
  folder: ExplorerFolder | null,
  names: { repoName: string; topName: string; multiRoot: boolean },
): ExplorerCrumb[] {
  const top: ExplorerCrumb[] = names.multiRoot ? [{ folder: null, name: names.topName }] : []
  if (!folder) return top
  const parts = folder.path ? folder.path.split('/') : []
  return [
    ...top,
    { folder: { repoId: folder.repoId, path: '' }, name: names.repoName },
    ...parts.map((name, index) => ({
      folder: { repoId: folder.repoId, path: parts.slice(0, index + 1).join('/') },
      name,
    })),
  ]
}
