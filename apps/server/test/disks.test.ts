import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Disks, diskOf, parseLinuxMounts, parseMacMounts, type Mount } from '../src/background/disks'
import { WorktreeRoots } from '../src/workspace/worktreeRoots'

const GB = 1024 ** 3
let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-disks-')))
  for (const name of ['home', 'drive', 'share']) mkdirSync(join(dir, name))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('reads the mounts of macOS: one id for a whole APFS container, and which are on the network', () => {
  const mounts = parseMacMounts(
    [
      '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
      'devfs on /dev (devfs, local, nobrowse)',
      '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse)',
      'map auto_home on /System/Volumes/Data/home (autofs, automounted, nobrowse)',
      '/dev/disk5s1 on /Volumes/My Drive (2) (apfs, local, nodev, nosuid)',
      '//ana@nas.local/code on /Volumes/code (smbfs, nodev, nosuid)',
    ].join('\n'),
  )
  expect(mounts).toEqual([
    { path: '/', id: 'disk3', network: false },
    { path: '/System/Volumes/Data', id: 'disk3', network: false },
    { path: '/Volumes/My Drive (2)', id: 'disk5', network: false },
    { path: '/Volumes/code', id: '//ana@nas.local/code', network: true },
  ])
})

it('reads the mounts of Linux: folders with spaces, network shares and one id for a ZFS pool', () => {
  const mounts = parseLinuxMounts(
    [
      'proc /proc proc rw 0 0',
      '/dev/sda2 / ext4 rw 0 0',
      '/dev/sdb1 /media/ana/My\\040Drive ext4 rw 0 0',
      'nas:/code /mnt/code nfs4 rw 0 0',
      'tank/home /home zfs rw 0 0',
      'tank/work /work zfs rw 0 0',
    ].join('\n'),
  )
  expect(mounts).toEqual([
    { path: '/', id: '/dev/sda2', network: false },
    { path: '/media/ana/My Drive', id: '/dev/sdb1', network: false },
    { path: '/mnt/code', id: 'nfs4:/mnt/code', network: true },
    { path: '/home', id: 'zfs:tank', network: false },
    { path: '/work', id: 'zfs:tank', network: false },
  ])
})

const table = (): Mount[] => [
  { path: '/', id: 'disk3', network: false },
  { path: join(dir, 'drive'), id: 'disk5', network: false },
  { path: join(dir, 'share'), id: 'nas', network: true },
]
const disks = (space: (path: string) => Promise<{ freeBytes: number; totalBytes: number } | null>) =>
  new Disks({ platform: 'darwin', mounts: async () => table(), space, systemName: async () => 'Mac', answerMs: 20 })

it('tells the disk of a folder that does not exist yet from the nearest one that does', async () => {
  const reader = disks(async (path) => ({ freeBytes: path === '/' ? GB : 2 * GB, totalBytes: 9 * GB }))
  expect(await reader.of(join(dir, 'home', 'new', 'shop'))).toMatchObject({ id: 'disk3', name: 'Mac', system: true })
  const worktree = join(dir, 'drive', '.ramu', 'worktrees', 'shop')
  expect(await reader.of(worktree)).toMatchObject({ id: 'disk5', name: 'drive', system: false })
  expect((await diskOf(worktree, reader))?.space.freeBytes).toBe(2 * GB)
})

it('says a drive that is unplugged is not connected, without reading anything for it', async () => {
  const space = vi.fn(async () => ({ freeBytes: GB, totalBytes: 9 * GB }))
  const reader = disks(space)
  const folder = '/Volumes/Ramu test drive that is not here/code/shop'
  expect(await reader.of(folder)).toEqual({
    id: 'missing:/Volumes/Ramu test drive that is not here',
    name: 'Ramu test drive that is not here',
    system: false,
    space: null,
  })
  expect(space).not.toHaveBeenCalled()
  expect(reader.away(folder)).toBe(true)
  expect(await diskOf(folder, reader)).toBeNull()
})

it('gives up on a network drive that does not answer, asks it once, and notices when it is back', async () => {
  let answer: (value: { freeBytes: number; totalBytes: number }) => void = () => {}
  const space = vi.fn((path: string) =>
    path.endsWith('share')
      ? new Promise<{ freeBytes: number; totalBytes: number }>((done) => (answer = done))
      : Promise.resolve({ freeBytes: GB, totalBytes: 9 * GB }),
  )
  const reader = disks(space)
  const shop = join(dir, 'share', 'shop')
  const read = await Promise.all([reader.of(shop), reader.of(join(dir, 'share', 'blog'))])
  expect(read.map((disk) => disk.space)).toEqual([null, null])
  expect((await reader.of(shop)).space).toBeNull()
  expect(space).toHaveBeenCalledTimes(1)
  expect(reader.away(shop)).toBe(true)
  // No worktrees folder is looked for on it meanwhile, since that would wait for the drive.
  const stat = vi.fn(() => 1)
  const roots = new WorktreeRoots(join(dir, 'home'), true, (path) => (reader.away(path) ? null : stat()))
  expect(roots.all([shop])).toEqual([join(dir, 'home')])
  expect(stat).toHaveBeenCalledTimes(1)

  const back = reader.of(shop)
  answer({ freeBytes: GB, totalBytes: 4 * GB })
  expect((await back).space?.totalBytes).toBe(4 * GB)
  expect(reader.away(shop)).toBe(false)
})
