import { open, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { CACHE_NAMES, type StorageItem } from '@ramu/shared/storage'
import { git } from '../workspace/git'
import * as gitCli from '../workspace/git'

/** Entries read before a folder counts as too large to be sure of. */
const ENTRY_LIMIT = 50_000
const KEY_FILE = /\.(?:key|p8|p12|pfx|jks|keystore|ppk|kdbx)$|^id_(?:rsa|dsa|ecdsa|ed25519)$/i
/** Installed packages bring certificates of their own, which are no one's only copy. */
const INSTALLED = new Set(['site-packages', 'Pods', 'vendor'])

/** Whether a repository holds changes, commits or a stash that no remote and no other checkout has. */
async function holdsWork(cwd: string, clone: boolean): Promise<boolean> {
  try {
    if ((await gitCli.status(cwd)).entries.length) return true
    const head = await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')
    // Another checkout keeps the branches and stashes of a worktree.
    if (!clone) return !!head.trim() && (await gitCli.unsavedCommits(cwd)) > 0
    if ((await git(cwd, ['rev-parse', '--verify', '--quiet', 'refs/stash']).catch(() => '')).trim()) return true
    const only = await git(cwd, [
      'rev-list',
      '--count',
      ...(head.trim() ? ['HEAD'] : []),
      '--branches',
      '--not',
      '--remotes',
    ])
    return Number(only.trim()) > 0
  } catch {
    // One Git cannot read may still hold the only copy.
    return true
  }
}

/** A `.pem` file is as often a public certificate, so its start decides. */
async function holdsPrivateKey(path: string): Promise<boolean> {
  const file = await open(path, 'r').catch(() => null)
  if (!file) return true
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0)
    return buffer.toString('latin1', 0, bytesRead).includes('PRIVATE KEY')
  } finally {
    await file.close()
  }
}

/**
 * What in a folder may be the only copy of something: a Git repository whose work is nowhere else, or a key file.
 * Links are not followed, and folders an install or a build makes again are not read. Null when nothing is.
 */
export async function onlyCopy(root: string, limit = ENTRY_LIMIT): Promise<StorageItem['only'] | null> {
  const folders = [root]
  let seen = 0
  while (folders.length) {
    const folder = folders.shift()!
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    const repository = entries.find((entry) => entry.name === '.git')
    if (repository) {
      if (await holdsWork(folder, repository.isDirectory()))
        return { why: 'repository', name: relative(root, folder) || '.git' }
      // Everything Git tracks there is elsewhere too, and what it ignores was made from it.
      continue
    }
    for (const entry of entries) {
      if (++seen > limit) return { why: 'unchecked', name: '' }
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (!CACHE_NAMES.has(entry.name) && !INSTALLED.has(entry.name)) folders.push(path)
      } else if (
        entry.isFile() &&
        (KEY_FILE.test(entry.name) || (/\.pem$/i.test(entry.name) && (await holdsPrivateKey(path))))
      )
        return { why: 'key', name: relative(root, path) }
    }
  }
  return null
}
