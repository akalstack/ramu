/** Long enough for a tool writing many files to count as one change. */
const FOLDER_REFRESH_MS = 150

/**
 * Reads each changed folder once for a burst of changes, however many files changed in it. The wait runs from the first
 * change, so a tool that keeps writing cannot put the read off. What still waits is read at once when it stops.
 */
export function createFolderRefresh(read: (dir: string) => void) {
  const changed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    const dirs = [...changed]
    changed.clear()
    for (const dir of dirs) read(dir)
  }
  return {
    changed(dir: string) {
      changed.add(dir)
      timer ??= setTimeout(flush, FOLDER_REFRESH_MS)
    },
    stop: flush,
  }
}
