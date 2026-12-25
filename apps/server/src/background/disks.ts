import { existsSync } from 'node:fs'
import { stat, statfs } from 'node:fs/promises'
import { basename, dirname, parse, resolve } from 'node:path'
import type { StorageDisk } from '@ramu/shared/storage'
import type { WatchedDisk } from './roomWatch'

export async function readDisk(path: string): Promise<StorageDisk | null> {
  const disk = await statfs(path).catch(() => null)
  return disk ? { freeBytes: disk.bavail * disk.bsize, totalBytes: disk.blocks * disk.bsize } : null
}

/** Where people find disks other than the system's own: each folder in one of these is a disk by that name. */
const MOUNTS = /^\/(?:Volumes|mnt|media|media\/[^/]+|run\/media\/[^/]+)$/

/** A disk's name as the person knows it, from the folder it is mounted at; undefined for the system's own. */
export function diskName(
  mount: string,
  platform = process.platform,
  system = parse(process.execPath).root,
): string | undefined {
  if (platform === 'win32') return mount.toLowerCase() === system.toLowerCase() ? undefined : mount.replace(/\\+$/, '')
  return MOUNTS.test(dirname(mount)) ? basename(mount) : undefined
}

/** The disk a folder is on, by its nearest parent that exists: a worktree about to be made has no folder yet. */
export async function diskOf(folder: string): Promise<WatchedDisk | null> {
  let path = resolve(folder)
  while (!existsSync(path) && dirname(path) !== path) path = dirname(path)
  const space = await readDisk(path)
  const id = (await stat(path).catch(() => null))?.dev
  if (!space || id === undefined) return null
  let mount = path
  while (dirname(mount) !== mount && (await stat(dirname(mount)).catch(() => null))?.dev === id) mount = dirname(mount)
  const name = diskName(mount)
  return { id: String(id), ...(name ? { name } : {}), space }
}
