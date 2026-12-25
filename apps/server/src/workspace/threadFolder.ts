import { lstat, readdir, readlink, rmdir, unlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { providerAdapter } from '../providers/adapters'

// A thread's agent runs in the folder above its worktrees, and an agent that finds skills only in the folder it runs in
// gets Ramu's linked there. The links outlive the worktrees, so the folder is not empty once they are gone.

/** Where Ramu keeps the skills it links, inside a copy's data folder. */
export const skillExportRoot = (userData: string) => join(userData, 'skills', 'export')

const real = async (path: string) => (await lstat(path).catch(() => null))?.isDirectory() === true
const entriesOf = (path: string) => readdir(path).catch(() => null)

/** The skill folders agents scan in `folder`, such as `.gemini/skills`. */
const skillFolders = (folder: string) =>
  AGENT_PROVIDERS.flatMap((provider) => providerAdapter(provider).skillsLaunch?.('', folder).linkDirs ?? [])

/** What a folder holds besides the skill links Ramu put there; null when it cannot be read. */
export async function ownEntries(folder: string, exportRoot: string): Promise<string[] | null> {
  const names = await entriesOf(folder)
  if (!names) return null
  const linked = await linkFolders(folder, exportRoot)
  return names.filter((name) => !linked.some((dir) => relative(folder, dir).split(sep)[0] === name))
}

/** The skill folders in `folder` that hold nothing but links into `exportRoot`, the way there included. */
async function linkFolders(folder: string, exportRoot: string): Promise<string[]> {
  const found: string[] = []
  for (const dir of skillFolders(folder)) {
    const parent = dirname(dir)
    if (!(await real(parent)) || !(await real(dir))) continue
    if ((await entriesOf(parent))?.length !== 1) continue
    const names = (await entriesOf(dir)) ?? ['unread']
    const ours = await Promise.all(names.map((name) => isOurs(join(dir, name), exportRoot)))
    if (ours.every(Boolean)) found.push(dir)
  }
  return found
}

async function isOurs(path: string, exportRoot: string) {
  const target = await readlink(path).catch(() => null)
  return target !== null && resolve(dirname(path), target).startsWith(`${resolve(exportRoot)}${sep}`)
}

/**
 * Takes Ramu's skill links out of a thread's folder nothing else is left in, so it can go as an empty one. One holding
 * anything else, a link of the person's or of another copy of Ramu included, stays exactly as it is.
 */
export async function dropSkillLinks(folder: string, exportRoot: string): Promise<void> {
  if ((await ownEntries(folder, exportRoot))?.length !== 0) return
  for (const dir of await linkFolders(folder, exportRoot)) {
    // `unlink` never follows a link, and `rmdir` refuses a folder something was put in meanwhile.
    for (const name of (await entriesOf(dir)) ?? []) await unlink(join(dir, name)).catch(() => {})
    await rmdir(dir).catch(() => {})
    await rmdir(dirname(dir)).catch(() => {})
  }
}
