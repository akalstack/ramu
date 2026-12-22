import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Several copies of Ramu on one computer can share `~/.ramu`, so what a copy did not make, or has no record of, may be
 * another copy's working files: it is never taken to be left over. A copy is named by its data folder.
 */
export type Claim = 'mine' | 'other' | 'unknown'

export function ownerName(userData: string): string {
  if (!userData) return ''
  try {
    return realpathSync(userData)
  } catch {
    return resolve(userData)
  }
}

/** Names the copy that made something. The first name written stays. */
export function writeOwner(file: string, owner: string): void {
  if (!owner) return
  try {
    writeFileSync(file, owner, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') console.warn(`Could not mark ${file}:`, error)
  }
}

export function claimOf(file: string, owner: string): Claim {
  try {
    return readFileSync(file, 'utf8') === owner ? 'mine' : 'other'
  } catch (error) {
    // A mark that is there but cannot be read is not proof of anything, so what it marks stays.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'unknown' : 'other'
  }
}
