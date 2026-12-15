import { fuzzy } from '@ramu/shared/fuzzy'
import { matchesPullRequestRow, type MergedPullRequestRow } from '@ramu/shared/pullRequests'
import { pageLabel, searchSettings } from '@ramu/shared/settingsSearch'

export type SearchPlace = { key: string; label: string; pathname: string }

/** Places whose name, in the person's language or in English, matches what they typed; best first. */
export function findPlaces<P extends SearchPlace>(
  places: readonly P[],
  query: string,
  say: (text: string) => string,
  limit = 5,
): P[] {
  const q = query.trim()
  if (q.length < 2) return []
  return places
    .flatMap((place) => {
      const match = fuzzy(q, say(place.label)) ?? fuzzy(q, place.label)
      return match ? [{ place, score: match.score }] : []
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ place }) => place)
}

/** Settings rows matching what was typed, each with the screen that shows it lit up. */
export function findSettings<H>(
  query: string,
  say: (text: string) => string,
  href: (section: string, target: string) => H,
  limit = 5,
) {
  if (query.trim().length < 2) return []
  return searchSettings(query, say, pageLabel)
    .flatMap((result) =>
      result.kind === 'page'
        ? [
            {
              key: result.key,
              title: result.title,
              hits: result.hits,
              page: say(result.label),
              href: href(result.section, result.target),
            },
          ]
        : [],
    )
    .slice(0, limit)
}

/** Pull requests this phone last read on any host, by title, number, branch or repository. */
export function findPullRequests(rows: readonly MergedPullRequestRow[], query: string, limit = 5) {
  if (query.trim().length < 2) return []
  return rows.filter((row) => matchesPullRequestRow(row, query)).slice(0, limit)
}

/**
 * The thread whose files Search looks in: the one worked in most recently, as the desktop's ⌘K looks in the thread on
 * screen. Only a thread on a computer that answers now, and not archived.
 */
export function fileSearchThread<
  C extends { computerId: string; status: string; pending?: unknown; lastActiveAt: number },
>(chats: readonly C[], online: ReadonlySet<string>): C | undefined {
  let best: C | undefined
  for (const chat of chats)
    if (!chat.pending && chat.status !== 'archived' && online.has(chat.computerId))
      if (!best || chat.lastActiveAt > best.lastActiveAt) best = chat
  return best
}

/** A file Search found, with its name first and the folder it is in. */
export function foundFiles(files: readonly { repoId: string; path: string }[], query: string, limit = 5) {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const found: { repoId: string; path: string; name: string; folder: string; score: number }[] = []
  for (const file of files) {
    const at = file.path.lastIndexOf('/')
    const name = file.path.slice(at + 1)
    const lower = name.toLowerCase()
    // A match in the name beats one only in the folder; a name that starts with it beats one that holds it.
    const score = lower.startsWith(q) ? 3 : lower.includes(q) ? 2 : file.path.toLowerCase().includes(q) ? 1 : 0
    if (score)
      found.push({ repoId: file.repoId, path: file.path, name, folder: at < 0 ? '' : file.path.slice(0, at), score })
  }
  return found
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
    .slice(0, limit)
    .map(({ score: _score, ...file }) => file)
}
