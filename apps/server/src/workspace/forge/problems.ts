import { FORGE_SCOPES, FORGE_SERVICE_NAME, missingScopes, scopeFor } from '@ramu/shared/forgeScopes'
import type { ForgeFeature, ForgeProblem, ForgeService, PullRequestPerson } from '@ramu/shared/types'
import { GithubApiError } from './githubApi'
import { ForgeError } from './github'

/** GitHub names the scope a GraphQL field lacks: "requires one of the following scopes: ['read:org']". */
const NAMED_SCOPE = /following scopes?: \[?'([^']+)'/i
/** Wording GitHub's GraphQL API and `gh` use for a refused token, where no HTTP status is left to read. */
const REFUSED =
  /\bHTTP 40[13]\b|INSUFFICIENT_SCOPES|required scopes|not accessible by (?:integration|personal access token)|must have (?:push|admin|read) access/i
const RATE_LIMITED = /rate limit/i

function statusOf(error: unknown): number | null {
  if (error instanceof ForgeError) return error.status
  if (error instanceof GithubApiError) return error.status
  return null
}

/**
 * What a failed read means for the person: a 401 or 403 (or GitHub's words for one) is a permission the token lacks,
 * named; anything else, a network failure, a timeout, a 5xx or a rate limit, may pass, so it is offered again.
 */
export function forgeProblem(
  host: ForgeService,
  what: ForgeFeature,
  error: unknown,
  where: { place?: string; origin?: string } = {},
): ForgeProblem {
  const message = error instanceof Error ? error.message : String(error)
  const status = statusOf(error)
  const refused = status === 401 || status === 403 || (status !== 404 && REFUSED.test(message))
  if (!refused || RATE_LIMITED.test(message)) return { kind: 'unavailable', host, what }
  const named =
    host === 'github'
      ? NAMED_SCOPE.exec(message)?.[1]
      : error instanceof ForgeError
        ? error.scopes?.required[0]
        : undefined
  return {
    kind: 'missing-permission',
    host,
    scope: named ?? scopeFor(host, what),
    what,
    ...(where.place ? { place: where.place } : {}),
    ...(where.origin ? { origin: where.origin } : {}),
  }
}

/**
 * Runs one read for a list that can be shown without it. A failure is recorded as a problem and gives `null`, so the
 * caller shows the rest with a note in its place instead of an empty list or a failed screen.
 */
export async function attempt<T>(
  problems: ForgeProblem[],
  host: ForgeService,
  what: ForgeFeature,
  read: () => Promise<T>,
  where?: { place?: string; origin?: string },
): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    problems.push(forgeProblem(host, what, error, where))
    return null
  }
}

/** A person found on a recent pull request, with when they last took part there. */
export interface RecentPerson extends PullRequestPerson {
  at: number
}

/** How many of the latest pull requests the people fallback reads. */
export const RECENT_PULL_REQUESTS = 50
const RECENT_TTL = 10 * 60_000
const recent = new Map<string, { at: number; value: Promise<RecentPerson[]> }>()

/**
 * The authors, reviewers and participants of a repository's latest pull requests, most recent first, read once per
 * repository and kept for a while. It needs only pull request read access, so it stands in when the service will not
 * list its members. A failed read is not kept, so the next picker tries again.
 */
export function recentPeople<T extends RecentPerson>(key: string, read: () => Promise<T[]>): Promise<T[]> {
  const now = Date.now()
  const kept = recent.get(key)
  if (kept && now - kept.at < RECENT_TTL) return kept.value as Promise<T[]>
  const value = read().then(byRecency)
  recent.set(key, { at: now, value })
  value.catch(() => {
    if (recent.get(key)?.value === value) recent.delete(key)
  })
  return value
}

/** Forgets the people fallbacks, for tests. */
export function forgetRecentPeople(): void {
  recent.clear()
}

/** One entry per login, at the latest time it was seen, newest first. */
function byRecency<T extends RecentPerson>(people: readonly T[]): T[] {
  const latest = new Map<string, T>()
  for (const person of people) {
    const key = person.login.toLowerCase()
    const seen = latest.get(key)
    if (!seen || person.at > seen.at) latest.set(key, person)
  }
  return [...latest.values()].sort((a, b) => b.at - a.at)
}

/** The fallback's people as a picker lists them: without the time, the author of `url` and bots left out. */
export function asCandidates(people: readonly RecentPerson[], author?: string | null): PullRequestPerson[] {
  const skip = author?.toLowerCase()
  return people.flatMap(({ login, name, avatarUrl }) =>
    login.toLowerCase() === skip
      ? []
      : [{ login, ...(name && name !== login ? { name } : {}), ...(avatarUrl ? { avatarUrl } : {}) }],
  )
}

/**
 * The scopes a token lacks, found by one small read per scope that needs it. Only a refusal counts: a read that failed
 * for another reason says nothing about the token, so a check on a bad network never reports scopes as missing. Where
 * the service names the scopes a refusal needed and the token holds, those are taken as said.
 */
export async function missingByProbe(
  host: ForgeService,
  probes: readonly { scope: string; read: () => Promise<unknown> }[],
): Promise<string[]> {
  const failures = await Promise.all(
    probes.map(({ read }) =>
      read().then(
        () => null,
        (error: unknown) => error,
      ),
    ),
  )
  const missing = new Set<string>()
  failures.forEach((error, index) => {
    if (error === null || forgeProblem(host, 'account', error).kind !== 'missing-permission') return
    const said = error instanceof ForgeError ? error.scopes : null
    for (const scope of said?.required ?? [probes[index]!.scope]) missing.add(scope)
    for (const scope of said?.granted ? missingScopes(host, said.granted) : []) missing.add(scope)
  })
  const order = FORGE_SCOPES[host].map((entry) => entry.scope)
  const rank = (scope: string) => (order.includes(scope) ? order.indexOf(scope) : order.length)
  return [...missing].sort((a, b) => rank(a) - rank(b))
}

/** A failed read said in a sentence an agent reads in its prompt, naming the missing permission when there is one. */
export function problemSentence(problem: ForgeProblem): string {
  const host = FORGE_SERVICE_NAME[problem.host]
  return problem.kind === 'missing-permission'
    ? `Ramu could not read it: the ${host} token is missing ${problem.scope}.`
    : `Ramu could not read it: ${host} did not answer. It may work on a later try.`
}
