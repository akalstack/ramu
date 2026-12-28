import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, readdir, readlink, realpath, statfs } from 'node:fs/promises'
import { basename, dirname, join, parse, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { StorageDisk } from '@ramu/shared/storage'
import type { WatchedDisk } from './roomWatch'

const run = promisify(execFile)

/** A drive that does not answer in this long, as a network share whose server is gone, counts as not connected. */
const ANSWER_MS = 2000
/** Drives come and go rarely; the table of them is read again once this old. */
const TABLE_FRESH_MS = 5000

/** A place in the file tree another volume starts at, as the system lists them without asking the volume. */
export interface Mount {
  path: string
  /** Volumes with the same one share their free space: a partition, or an APFS container with all its volumes. */
  id: string
  network: boolean
}

/** A disk as far as it can be read; `space` is null while it is not connected or does not answer. */
export interface DiskReading {
  id: string
  name?: string
  /** The disk the system is on. */
  system: boolean
  space: StorageDisk | null
}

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

/** `mount` on macOS: `/dev/disk5s1 on /Volumes/Drive (apfs, local, journaled)`. */
export const parseMacMounts = (text: string): Mount[] =>
  text.split('\n').flatMap((line) => {
    const match = /^(.+?) on (\/.*) \(([^()]+)\)$/.exec(line)
    if (!match) return []
    const [, device, path, about] = match as unknown as [string, string, string, string]
    const options = about.split(', ')
    if (options[0] === 'autofs' || options[0] === 'devfs') return []
    const container = options[0] === 'apfs' ? /^\/dev\/(disk\d+)s/.exec(device)?.[1] : undefined
    return [{ path, id: container ?? device, network: !options.includes('local') }]
  })

const NETWORK_TYPES = /^(?:nfs\d?|cifs|smb\w*|sshfs|fuse\.(?:sshfs|rclone|s3fs|davfs)|afs|ceph|glusterfs|9p|davfs)$/
/** File systems that hold no one's files, or lie over a folder that has a disk of its own. */
const VIRTUAL_TYPES = /^(?:proc|sysfs|cgroup2?|devpts|autofs|mqueue|debugfs|tracefs|securityfs|pstore|bpf|nsfs)$/

/** `/proc/self/mounts` on Linux: device, folder and type, with spaces in a folder as `\040`. */
export const parseLinuxMounts = (text: string): Mount[] =>
  text.split('\n').flatMap((line) => {
    const [device, folder, type] = line.split(' ')
    if (!device || !folder || !type || VIRTUAL_TYPES.test(type)) return []
    const path = folder.replace(/\\([0-7]{3})/g, (_, code: string) => String.fromCharCode(parseInt(code, 8)))
    // The datasets of one ZFS pool share its free space. Anything without a device of its own is told by its folder.
    const id = type === 'zfs' ? `zfs:${device.split('/')[0]}` : device.startsWith('/dev/') ? device : `${type}:${path}`
    return [{ path, id, network: NETWORK_TYPES.test(type) }]
  })

async function readMounts(platform: NodeJS.Platform): Promise<Mount[]> {
  // Both answer from what the kernel knows and never wait for a drive.
  if (platform === 'darwin')
    return parseMacMounts((await run('/sbin/mount', [], { timeout: 3000, maxBuffer: 4_000_000 })).stdout)
  if (platform === 'linux') return parseLinuxMounts(await readFile('/proc/self/mounts', 'utf8'))
  return []
}

/** The system disk's name on macOS, where `/Volumes` holds a link to `/` by it. */
async function macSystemName(): Promise<string | undefined> {
  for (const name of await readdir('/Volumes').catch(() => [] as string[]))
    if ((await readlink(join('/Volumes', name)).catch(() => '')) === '/') return name
  return undefined
}

const within = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`)

export interface DiskSources {
  platform?: NodeJS.Platform
  mounts?(): Promise<Mount[]>
  space?(path: string): Promise<StorageDisk | null>
  systemName?(): Promise<string | undefined>
  now?(): number
  answerMs?: number
}

/**
 * The disks folders are on. Which disk that is comes from the system's own table, so a drive that is unplugged or a
 * network share that hangs is known without touching it, and no reading waits longer than a moment for one.
 */
export class Disks {
  private table: { at: number; mounts: Mount[] } | null = null
  private name: Promise<string | undefined> | null = null
  /** Readings of drives that have not answered yet, so a hanging one is asked once and not again and again. */
  private readonly asked = new Map<string, Promise<StorageDisk | null>>()
  /** Mounts whose last reading did not come. */
  private readonly silent = new Set<string>()

  constructor(private readonly sources: DiskSources = {}) {}

  private get platform() {
    return this.sources.platform ?? process.platform
  }

  private async mounts(): Promise<Mount[]> {
    const now = this.sources.now?.() ?? Date.now()
    if (!this.table || now - this.table.at >= TABLE_FRESH_MS) {
      const read = this.sources.mounts ?? (() => readMounts(this.platform))
      // A table that cannot be read says nothing new: the last one stands.
      this.table = { at: now, mounts: await read().catch(() => this.table?.mounts ?? []) }
    }
    return this.table.mounts
  }

  /** The folder of a drive that is not mounted now, from a path into it: `/Volumes/Drive/code` with no Drive there. */
  private missing(path: string, mounts: readonly Mount[]): string | null {
    if (this.platform === 'win32') {
      const { root } = parse(path)
      return root && !root.startsWith('\\\\') && !existsSync(root) ? root : null
    }
    let place = path
    while (dirname(place) !== place && !MOUNTS.test(dirname(place))) place = dirname(place)
    if (dirname(place) === place || mounts.some((mount) => mount.path === place)) return null
    // `/media/me` holds drives, and is itself no drive.
    if (MOUNTS.test(place)) return null
    return existsSync(place) ? null : place
  }

  private mountOf(path: string, mounts: readonly Mount[]): Mount {
    const found = mounts
      .filter((mount) => within(path, mount.path))
      .reduce<Mount | null>((best, mount) => (best && best.path.length > mount.path.length ? best : mount), null)
    if (found) return found
    const { root } = parse(path)
    return { path: root, id: root.toLowerCase(), network: root.startsWith('\\\\') }
  }

  /** Races a drive's answer against a moment's wait; a drive still not answering is not asked a second time. */
  private async answer(mount: Mount): Promise<StorageDisk | null> {
    let asked = this.asked.get(mount.path)
    if (!asked) {
      asked = (this.sources.space ?? readDisk)(mount.path)
        .catch(() => null)
        .finally(() => this.asked.delete(mount.path))
      this.asked.set(mount.path, asked)
    }
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), this.sources.answerMs ?? ANSWER_MS)
      timer.unref?.()
    })
    const space = await Promise.race([asked, late])
    clearTimeout(timer)
    if (space) this.silent.delete(mount.path)
    else this.silent.add(mount.path)
    return space
  }

  /** Whether a folder is on a drive known to be gone or silent, so nothing should read it now. */
  away(folder: string): boolean {
    const path = resolve(folder)
    const mounts = this.table?.mounts ?? []
    return this.missing(path, mounts) !== null || this.silent.has(this.mountOf(path, mounts).path)
  }

  /** The disk a folder is on, by its nearest parent that exists: a worktree about to be made has no folder yet. */
  async of(folder: string): Promise<DiskReading> {
    const mounts = await this.mounts()
    let path = resolve(folder)
    const gone = this.missing(path, mounts)
    if (gone) return { id: `missing:${gone}`, name: this.nameOf(gone), system: false, space: null }
    // A drive is asked how full it is first: one that does not answer is not read any further.
    let mount = this.mountOf(path, mounts)
    let space = await this.answer(mount)
    if (space) {
      while (!existsSync(path) && dirname(path) !== path) path = dirname(path)
      // A folder may be a link to another disk.
      const real = this.mountOf(await realpath(path).catch(() => path), mounts)
      if (real.path !== mount.path) {
        mount = real
        space = await this.answer(mount)
      }
    }
    const { root } = parse(this.platform === 'win32' ? process.execPath : '/')
    const system = mount.id === this.mountOf(root, mounts).id
    const name = system ? await this.systemName() : this.nameOf(mount.path)
    return { id: mount.id, ...(name ? { name } : {}), system, space }
  }

  private nameOf(mount: string) {
    return diskName(mount, this.platform) ?? (basename(mount) || mount)
  }

  private systemName(): Promise<string | undefined> {
    this.name ??= this.sources.systemName
      ? this.sources.systemName()
      : this.platform === 'darwin'
        ? macSystemName()
        : Promise.resolve(this.platform === 'win32' ? parse(process.execPath).root.replace(/\\+$/, '') : undefined)
    return this.name
  }
}

/** The host's disks, one reader for everything that asks, so a drive that hangs is asked once. */
export const hostDisks = new Disks()

/** The disk a folder is on, for the line of work waiting for room; null when it cannot be read. */
export async function diskOf(folder: string, disks = hostDisks): Promise<WatchedDisk | null> {
  const { space, ...disk } = await disks.of(folder)
  return space ? { ...disk, space } : null
}
