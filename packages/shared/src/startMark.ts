// The big mark on a start screen says who the person is talking to: Ramu in its own chat and in a thread with no
// project, the project in a thread started in one, and a topic its own icon.

export type StartMark =
  | { kind: 'ramu' }
  /** A project's generated mark: the first letter or digit of its name. */
  | { kind: 'initial'; letter: string }
  /** A project whose name has no letter or digit to show. */
  | { kind: 'folder' }
  /** A topic: its emoji, or null for the plain # mark. */
  | { kind: 'topic'; icon: string | null }

export function startMark(
  place: { kind: 'chat'; topic: { icon?: string } | null } | { kind: 'thread'; project: { name: string } | null },
): StartMark {
  if (place.kind === 'chat')
    return place.topic ? { kind: 'topic', icon: place.topic.icon?.trim() || null } : { kind: 'ramu' }
  if (!place.project) return { kind: 'ramu' }
  const letter = place.project.name.match(/[\p{L}\p{N}]/u)?.[0]
  return letter ? { kind: 'initial', letter: letter.toLocaleUpperCase() } : { kind: 'folder' }
}
