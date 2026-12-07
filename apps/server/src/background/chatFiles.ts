import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { AgentEvent } from '@ramu/shared/types'

/** The most files the chat's Changes list shows as made by it. */
export const MADE_FILES_MAX = 30

/** Paths a tool call wrote: Claude's Write names `file_path`; other providers' edits name their locations. */
function writtenPaths(event: AgentEvent): string[] {
  if (event.kind !== 'tool-use') return []
  if (event.name === 'Write' && event.input) {
    try {
      const input = JSON.parse(event.input) as { file_path?: unknown }
      return typeof input.file_path === 'string' ? [input.file_path] : []
    } catch {
      return []
    }
  }
  return event.toolKind === 'edit' ? (event.locations ?? []).map((location) => location.path) : []
}

/**
 * The files Ramu's chat (or a topic) wrote in the Ramu folder, newest first, relative to it: what its Changes list
 * shows beside its trash and backup steps. Files outside the folder, in Ramu's trash, or gone since are left out.
 */
export function filesMade(
  events: AgentEvent[],
  root: string,
  exists: (path: string) => boolean = existsSync,
): string[] {
  const seen = new Set<string>()
  const made: string[] = []
  for (const event of [...events].reverse()) {
    for (const path of writtenPaths(event)) {
      const absolute = resolve(root, path)
      const inside = relative(root, absolute)
      if (!inside || inside.startsWith('..') || isAbsolute(inside) || inside.split(sep)[0] === '.trash') continue
      if (seen.has(inside)) continue
      seen.add(inside)
      if (exists(absolute)) made.push(inside)
      if (made.length >= MADE_FILES_MAX) return made
    }
  }
  return made
}
