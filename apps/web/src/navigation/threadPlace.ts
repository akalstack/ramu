/**
 * The thread ⌘1–⌘9 open: the one at that place (1-based) in the sidebar as it shows them, with ⌘9 the last, as editor
 * tabs number theirs. With no sidebar on screen, `fallback` gives the same threads by when they were last active.
 */
export function threadAtPlace(shown: readonly string[], fallback: () => readonly string[], place: number) {
  const ids = shown.length ? shown : fallback()
  return place === 9 ? ids.at(-1) : ids[place - 1]
}
