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
