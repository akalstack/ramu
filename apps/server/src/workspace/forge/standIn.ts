import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { git } from '../git'

/**
 * A Git folder that holds nothing but an `origin` remote, so a repository no project holds is read and acted on
 * through the same service adapters as a checkout: each finds its repository and account from the remote. Nothing is
 * fetched into it; one folder per repository, a few kilobytes each, kept under `folder`.
 */
export async function standInCheckout(folder: string, remote: string): Promise<string> {
  const dir = join(folder, createHash('sha256').update(remote).digest('hex').slice(0, 24))
  if (!existsSync(join(dir, '.git'))) {
    await mkdir(dir, { recursive: true })
    // No template: no sample hooks or description, only what Git needs to read a remote.
    await git(dir, ['init', '--quiet', '--template=', dir])
  }
  const current = await git(dir, ['remote', 'get-url', 'origin']).catch(() => null)
  if (current?.trim() !== remote)
    await git(dir, current === null ? ['remote', 'add', 'origin', remote] : ['remote', 'set-url', 'origin', remote])
  return dir
}
