/**
 * Where a project works, told the same way on every device: its own folder and its host; `contextEntries` has
 * the repositories and folders it works with. It works across repositories through its threads and has no checkout of its own.
 */

/**
 * A project's own folder on its host. `unmade` has none yet, or gave back an empty one: the next message, terminal or
 * file makes it. `missing` was there and is not any more; `away` is on a drive that is not connected.
 */
export interface OwnFolder {
  /** Where it is, or would be. Null while nothing has needed it. */
  path: string | null
  state: 'ready' | 'unmade' | 'missing' | 'away'
}

/**
 * Whether a project's header on the phone, or the details of a project or thread, name the host: only when there is another it could be, or while it cannot be reached,
 * since that is what work waits on.
 */
export const projectNamesHost = (hosts: number, online = true): boolean => hosts > 1 || !online

/** What to tell the person about a project's folder, or null while it needs nothing from them. */
export function ownFolderNotice(folder: OwnFolder | null | undefined): { text: string; values: { 0: string } } | null {
  if (!folder?.path) return null
  if (folder.state === 'away')
    return {
      text: 'The drive with the project folder is not connected. Connect it before you send a message: {0}',
      values: { 0: folder.path },
    }
  if (folder.state === 'missing')
    return {
      text: 'The project folder is not where it was. Put it back, or your next message makes a new, empty one: {0}',
      values: { 0: folder.path },
    }
  return null
}
