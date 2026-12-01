/**
 * Where checking a file as viewed leads: the next file down not viewed yet, then the first one skipped above it. Null
 * when every other file is viewed, so the page stays where it is.
 */
export function nextUnviewed(
  files: readonly { id: string }[],
  viewed: ReadonlySet<string>,
  from: string,
): string | null {
  const at = files.findIndex((file) => file.id === from)
  const rest = [...files.slice(at + 1), ...files.slice(0, Math.max(0, at))]
  return rest.find((file) => file.id !== from && !viewed.has(file.id))?.id ?? null
}
