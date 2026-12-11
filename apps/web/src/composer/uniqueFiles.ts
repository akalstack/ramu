/**
 * The files of one drop, paste or pick, each once. Dragging a macOS screenshot's floating thumbnail hands Chromium the
 * same file several times over, renamed "Shot (1).png", "Shot (2).png" and so on; uploading each one attached the
 * picture four times. A file on disk is the same file when its path is; one without a path (pasted bytes) is the same
 * when its name, before Chromium's " (n)" suffix, its size, type and modified time are.
 */
export function uniqueFiles(files: readonly File[], pathOf: (file: File) => string): File[] {
  const seen = new Set<string>()
  return files.filter((file) => {
    const key =
      pathOf(file) ||
      JSON.stringify([file.name.replace(/ \(\d+\)(?=\.[^.]*$|$)/, ''), file.size, file.type, file.lastModified])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
