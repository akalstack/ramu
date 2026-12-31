import { memorySize } from './resources'

/** What becomes of a project's own folder when the project is deleted, and the folders waiting in the trash. */

/** What the person chose for the folder; a caller that says nothing gets `trash`. */
export type FolderChoice = 'trash' | 'keep'

/**
 * Why a folder stays whatever is chosen: a repository is in it, it is in a project's Context, another open thread or
 * a running command works in it, it is not a folder Ramu made, or its drive is not connected.
 */
export type FolderKept = 'repository' | 'context' | 'thread' | 'command' | 'place' | 'away'

/** A project's own folder, as the person decides about it. */
export interface ProjectFolder {
  /** `files` asks the person; `none` has nothing to ask about: no folder, or an empty one, which just goes. */
  state: 'files' | 'none' | 'kept'
  path: string
  name: string
  files: number
  bytes: number
  /** Counting stopped early, so there is more than `files` and `bytes` say. */
  more?: boolean
  kept?: FolderKept
  /** The repository, project, thread or command that keeps it. */
  by?: string
  /** Days the trash is kept; 0 keeps it until it is emptied, as the computer's own always is. */
  trashDays: number
}

/** What happened to the folder of a deleted project. */
export interface FolderOutcome {
  path: string
  name: string
  state: 'trashed' | 'kept' | 'failed'
  /** The trash step that brings it back. */
  stepId?: string
  kept?: FolderKept
  by?: string
  error?: string
}

/** Folders in the trash that can go back where they were: one deleted project's, or leftovers removed together. */
export interface TrashedFolder {
  stepId: string
  /** The folder's name; the first one's when there are several. */
  name: string
  path: string
  count: number
  at: number
  /** When the trash lets go of it; null keeps it until the trash is emptied. */
  goesAt: number | null
}

/** What restoring did: `taken` changed nothing, since something else is at `path` now. */
export interface RestoredFolder {
  state: 'restored' | 'taken'
  path: string
}

type Say = (text: string, values?: Record<string, string | number>) => string

const KEPT_TEXT: Record<FolderKept, readonly [named: string, plain: string]> = {
  repository: ['the repository {0} is in it', 'a repository is in it'],
  context: ['it is in the Context of {0}', 'a folder of its Context is in it'],
  thread: ['{0} works in it', 'another thread works in it'],
  command: ['{0} is running in it', 'a command is running in it'],
  place: ['Ramu did not make it', 'Ramu did not make it'],
  away: ['its drive is not connected', 'its drive is not connected'],
}

/** "Its folder “Taxes” stays: …". `say` translates. */
export function keptText({ name, kept, by }: Pick<FolderOutcome, 'name' | 'kept' | 'by'>, say: Say): string {
  const [named, plain] = KEPT_TEXT[kept ?? 'place']
  return say('Its folder “{0}” stays: {1}.', { 0: name, 1: by ? say(named, { 0: by }) : say(plain) })
}

/** How much the folder holds, such as "3 files, 2 MB" or "more than 5000 files, 1.2 GB". */
export function folderSizeText({ files, bytes, more }: Pick<ProjectFolder, 'files' | 'bytes' | 'more'>, say: Say) {
  const values = { 0: files, 1: memorySize(bytes) }
  return more
    ? say('more than {0} files, {1}', values)
    : files === 1
      ? say('1 file, {1}', values)
      : say('{0} files, {1}', values)
}

/** How long the folder can be brought back. */
export const trashKeepText = (days: number, say: Say): string =>
  days === 1
    ? say('You can restore it from Storage for 1 day.')
    : days
      ? say('You can restore it from Storage for {0} days.', { 0: days })
      : say('You can restore it from Storage until the trash is emptied.')

/** What a restore says once it ended. */
export const restoredText = ({ state, path }: RestoredFolder, say: Say): string =>
  state === 'restored'
    ? say('Folder restored to {0}', { 0: path })
    : say('Not restored: something else is at {0} now. Move or rename it first.', { 0: path })

/** What the person is told of a folder that is not where they expect it after a delete; null when all is as chosen. */
export function folderProblem(outcome: FolderOutcome | null | undefined, chosen: FolderChoice | undefined, say: Say) {
  if (outcome?.state === 'failed')
    return say('The folder could not be moved to the trash and is still at {0}: {1}', {
      0: outcome.path,
      1: outcome.error ?? '',
    })
  return outcome?.state === 'kept' && outcome.kept && chosen === 'trash' ? keptText(outcome, say) : null
}
