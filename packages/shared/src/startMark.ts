// The big mark on a start screen says who the person is talking to: Ramu in a thread with no project, and the project
// in a thread started in one.

export type StartMark =
  | { kind: 'ramu' }
  /** A project's generated mark: the first letter or digit of its name. */
  | { kind: 'initial'; letter: string }
  /** A project whose name has no letter or digit to show. */
  | { kind: 'folder' }

export function startMark(place: { kind: 'thread'; project: { name: string } | null }): StartMark {
  if (!place.project) return { kind: 'ramu' }
  const letter = place.project.name.match(/[\p{L}\p{N}]/u)?.[0]
  return letter ? { kind: 'initial', letter: letter.toLocaleUpperCase() } : { kind: 'folder' }
}
