import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, parse } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** The trash of the computer itself: the person's Trash in Finder, or the desktop's on Linux. */
export interface SystemTrash {
  /**
   * Moves each path to the trash of the disk it is on and says where it is now, in the given order; null for one that
   * could not go, which stays where it was. Nothing is ever deleted instead.
   */
  put(paths: string[]): Promise<(string | null)[]>
  /** Called after a path came back from the trash, to remove what the trash noted about it. */
  taken(stored: string): Promise<void>
}

/**
 * Asked of macOS rather than moved by hand, so Put Back in Finder works and each disk uses its own Trash. The place it
 * answers can be read and renamed by this user without the permission that listing `~/.Trash` needs.
 */
const MAC_SCRIPT = `ObjC.import('Foundation')
function run(paths) {
  return JSON.stringify(paths.map((path) => {
    const to = $()
    const moved = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(path), to, $())
    return moved && to.path ? to.path.js : null
  }))
}`

export function macTrash(
  execute: (args: string[]) => Promise<string> = async (args) =>
    (await run('/usr/bin/osascript', args, { timeout: 120_000, maxBuffer: 4_000_000 })).stdout,
): SystemTrash {
  return {
    put: async (paths) => {
      const said = JSON.parse(await execute(['-l', 'JavaScript', '-e', MAC_SCRIPT, ...paths])) as unknown[]
      return paths.map((_, index) => (typeof said[index] === 'string' ? (said[index] as string) : null))
    },
    taken: async () => {},
  }
}

const device = async (path: string) => (await stat(path)).dev

/** The top folder of the disk a path is on. */
async function diskTop(path: string): Promise<string> {
  let top = dirname(path)
  const on = await device(top)
  while (top !== parse(top).root && (await device(dirname(top))) === on) top = dirname(top)
  return top
}

const localTime = (at: Date) => {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
}

/** The freedesktop.org trash: `files` holds what was trashed and `info` where each came from. */
export function linuxTrash(home: string, uid: number, topOf: (path: string) => Promise<string> = diskTop): SystemTrash {
  const folderFor = async (path: string): Promise<{ trash: string; origin: string }> => {
    await mkdir(home, { recursive: true, mode: 0o700 })
    if ((await device(home)) === (await device(dirname(path)))) return { trash: home, origin: path }
    const top = await topOf(path)
    const origin = path.slice(top.endsWith('/') ? top.length : top.length + 1)
    // One shared by everyone counts only when it is a real folder that stops others from removing what is in it.
    const shared = await lstat(join(top, '.Trash')).catch(() => null)
    const trash =
      shared?.isDirectory() && shared.mode & 0o1000 ? join(top, '.Trash', String(uid)) : join(top, `.Trash-${uid}`)
    await mkdir(trash, { recursive: true, mode: 0o700 })
    return { trash, origin }
  }
  const put = async (path: string): Promise<string | null> => {
    const { trash, origin } = await folderFor(path)
    await mkdir(join(trash, 'files'), { recursive: true, mode: 0o700 })
    await mkdir(join(trash, 'info'), { recursive: true, mode: 0o700 })
    const note = `[Trash Info]\nPath=${origin.split('/').map(encodeURIComponent).join('/')}\nDeletionDate=${localTime(new Date())}\n`
    for (let copy = 1; copy <= 1000; copy++) {
      const name = copy === 1 ? basename(path) : `${basename(path)}.${copy}`
      const info = join(trash, 'info', `${name}.trashinfo`)
      // Making its note first claims the name, as every program using this trash does.
      const claimed = await open(info, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') return null
        throw error
      })
      if (!claimed) continue
      const stored = join(trash, 'files', name)
      try {
        await claimed.writeFile(note)
        // A leftover without a note: a rename would replace it.
        if (await lstat(stored).catch(() => null)) continue
        await rename(path, stored)
        return stored
      } catch (error) {
        await rm(info, { force: true })
        throw error
      } finally {
        await claimed.close()
      }
    }
    return null
  }
  return {
    put: async (paths) => {
      const places: (string | null)[] = []
      for (const path of paths) places.push(await put(path).catch(() => null))
      return places
    },
    taken: (stored) => rm(join(dirname(dirname(stored)), 'info', `${basename(stored)}.trashinfo`), { force: true }),
  }
}

/**
 * This computer's trash, or null where Ramu keeps its own: a Linux server without a desktop has nobody to empty one, and
 * Windows deletes for good, without a word, what its Recycle Bin does not take.
 */
export function systemTrash(platform = process.platform, env = process.env): SystemTrash | null {
  if (platform === 'darwin') return macTrash()
  if (platform !== 'linux') return null
  const home = join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'Trash')
  const desktop = env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION || existsSync(home)
  return desktop ? linuxTrash(home, process.getuid!()) : null
}
