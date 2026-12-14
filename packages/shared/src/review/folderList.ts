export type FolderRow<F> = { folder: string; file?: undefined } | { folder?: undefined; file: F }

/**
 * A flat list of changed files read by folder: folders in the order their first file came, each heading its files.
 * A file at the top level has no heading unless another folder is listed before it.
 */
export function folderRows<F>(files: readonly F[], folderOf: (file: F) => string): FolderRow<F>[] {
  const folders = new Map<string, F[]>()
  for (const file of files) {
    const folder = folderOf(file)
    const group = folders.get(folder)
    if (group) group.push(file)
    else folders.set(folder, [file])
  }
  const rows: FolderRow<F>[] = []
  for (const [folder, group] of folders) {
    if (folder || rows.length) rows.push({ folder })
    for (const file of group) rows.push({ file })
  }
  return rows
}

/** A path's folder, without the trailing slash; empty at the top level. */
export const folderOfPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
