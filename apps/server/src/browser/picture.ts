import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

/** Keeps a picture the person asked for where they can open it, beside others of its thread, and never replaces one. */
export async function savePicture(threadId: string, jpeg: string): Promise<string> {
  const folder = join(homedir(), 'Ramu-screenshots', basename(threadId))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, `page-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`)
  await writeFile(path, Buffer.from(jpeg, 'base64'), { flag: 'wx', mode: 0o600 })
  return path
}
