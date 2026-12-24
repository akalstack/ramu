import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { folderName, type RecentRepository } from '@ramu/shared/workspace/hostFolders'

/** Where people keep their code, below the home folder; the home folder itself is looked at too. */
const CODE_FOLDERS = [
  'Projects',
  'projects',
  'code',
  'Code',
  'Developer',
  'dev',
  'src',
  'repos',
  'git',
  'GitHub',
  'work',
]
/** How deep below each code folder repositories are looked for, such as `~/Projects/org/repo`. */
const DEPTH = 3
const VISITS = 1500
const RESULTS = 30
const SKIP = new Set(['node_modules', 'Library', 'Applications', 'vendor', 'target', 'dist', 'build', 'Pods'])
/** Editors whose recent folders are kept in a small JSON file, cheap to read. Grok Build's app keeps Cursor's folder. */
const EDITORS = ['Code', 'Cursor', 'Windsurf', 'VSCodium']

const mtime = (path: string) =>
  stat(path).then(
    (info) => info.mtimeMs,
    () => 0,
  )

/** When the repository was last worked in: its index changes on edits Git sees, its HEAD log on commits and checkouts. */
async function lastWorked(repo: string): Promise<number> {
  const git = join(repo, '.git')
  const times = await Promise.all([join(git, 'index'), join(git, 'logs', 'HEAD'), join(git, 'HEAD'), git].map(mtime))
  return Math.max(...times)
}

function editorStorage(home: string, platform: NodeJS.Platform, editor: string): string {
  if (platform === 'darwin')
    return join(home, 'Library', 'Application Support', editor, 'User/globalStorage/storage.json')
  if (platform === 'win32')
    return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), editor, 'User/globalStorage/storage.json')
  return join(home, '.config', editor, 'User/globalStorage/storage.json')
}

/** Folders VS Code and its forks opened lately, from their window and profile state. */
async function editorFolders(home: string, platform: NodeJS.Platform): Promise<string[]> {
  const found = await Promise.all(
    EDITORS.map(async (editor) => {
      const text = await readFile(editorStorage(home, platform, editor), 'utf8').catch(() => '')
      if (!text) return []
      try {
        const state = JSON.parse(text) as {
          profileAssociations?: { workspaces?: Record<string, unknown> }
          backupWorkspaces?: { folders?: { folderUri?: string }[] }
          windowsState?: { lastActiveWindow?: { folder?: string }; openedWindows?: { folder?: string }[] }
        }
        const uris = [
          ...Object.keys(state.profileAssociations?.workspaces ?? {}),
          ...(state.backupWorkspaces?.folders ?? []).map((entry) => entry.folderUri),
          state.windowsState?.lastActiveWindow?.folder,
          ...(state.windowsState?.openedWindows ?? []).map((entry) => entry.folder),
        ]
        return uris.flatMap((uri) => {
          if (!uri?.startsWith('file://')) return []
          try {
            return [fileURLToPath(uri)]
          } catch {
            return []
          }
        })
      } catch {
        return []
      }
    }),
  )
  return found.flat()
}

/**
 * Git repositories on the host the person worked in lately, newest first, for one-click adding during setup: the ones
 * VS Code-style editors opened, and those in the home folder and the usual code folders a few levels down. Folders
 * already added (`known`) are left out. The walk stops at its deadline, so a slow disk cannot hold setup up.
 */
export async function recentRepositories(
  home: string,
  known: readonly string[],
  { platform = process.platform, deadlineMs = 3_000 }: { platform?: NodeJS.Platform; deadlineMs?: number } = {},
): Promise<RecentRepository[]> {
  const stopAt = Date.now() + deadlineMs
  const skip = new Set(known)
  const repos = new Set<string>()
  const isRepo = (path: string) => mtime(join(path, '.git')).then((at) => at > 0)
  for (const folder of await editorFolders(home, platform))
    if (!skip.has(folder) && (await isRepo(folder))) repos.add(folder)
  const queue = [{ path: home, depth: 1 }, ...CODE_FOLDERS.map((name) => ({ path: join(home, name), depth: 0 }))]
  const seen = new Set(queue.map((entry) => entry.path))
  let visits = 0
  while (queue.length && visits < VISITS && Date.now() < stopAt) {
    const batch = queue.splice(0, 16)
    await Promise.all(
      batch.map(async ({ path, depth }) => {
        visits++
        const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue
          const child = join(path, entry.name)
          if (seen.has(child)) continue
          seen.add(child)
          if (await isRepo(child)) {
            if (!skip.has(child)) repos.add(child)
          } else if (depth + 1 < DEPTH) queue.push({ path: child, depth: depth + 1 })
        }
      }),
    )
  }
  // `~/code` and `~/Code` are one folder on a case-insensitive disk, and links lead to the same checkout.
  const real = new Set(await Promise.all([...repos].map((path) => realpath(path).catch(() => path))))
  const knownReal = new Set(await Promise.all([...skip].map((path) => realpath(path).catch(() => path))))
  const dated = await Promise.all(
    [...real]
      .filter((path) => !knownReal.has(path))
      .map(async (path) => ({ path, modifiedAt: await lastWorked(path) })),
  )
  return dated
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .slice(0, RESULTS)
    .map(({ path, modifiedAt }) => ({ name: folderName(path), path, modifiedAt }))
}
