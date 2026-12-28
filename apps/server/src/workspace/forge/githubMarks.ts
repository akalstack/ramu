import { targetGroups, type PullRequestMarks, type PullRequestTarget } from './adapter'
import { readAccess } from './github'
import { graphql, pullNumber, type ApiAccess } from './githubApi'

/** GitHub answers a query about this many in about a second, for one point of its hourly limit. */
const TOGETHER = 25
/** A server that does not know part of the query is asked again after this long. */
const UNKNOWN_FOR = 60 * 60_000

/**
 * All a status is made of. A re-run can end with the same counts, so the check suites say when they last changed; their
 * number and the commit's own statuses do the same for checks that come from elsewhere.
 */
const PART = `state title isDraft mergeable mergeStateStatus reviewDecision headRefOid baseRefName updatedAt
  autoMergeRequest { enabledAt }
  commits(last: 1) { nodes { commit {
    checkSuites(last: 30) { totalCount nodes { databaseId status conclusion updatedAt } }
    status { contexts { context state createdAt } }
    statusCheckRollup { state contexts(first: 1) {
      checkRunCountsByState { state count } statusContextCountsByState { state count }
    } }
  } } }`

const unknown = new Map<string, number>()

type Answer = { data?: Record<string, Record<string, unknown> | null> | null }

async function ask(access: ApiAccess, targets: Map<string, PullRequestTarget[]>, marks: PullRequestMarks) {
  const repositories = new Map<string, { number: number; same: PullRequestTarget[] }[]>()
  for (const [id, same] of targets) {
    const [repository, number] = id.split('#') as [string, string]
    repositories.set(repository, [...(repositories.get(repository) ?? []), { number: Number(number), same }])
  }
  const asked = [...repositories].map(([name, pulls], index) => ({ name, pulls, index }))
  const variables: Record<string, string> = {}
  const parts = asked.map(({ name, pulls, index }) => {
    ;[variables[`o${index}`], variables[`n${index}`]] = name.split('/') as [string, string]
    const each = pulls.map(({ number }) => `p${number}: pullRequest(number: ${number}) { ...pr }`).join(' ')
    return `r${index}: repository(owner: $o${index}, name: $n${index}) { ${each} }`
  })
  const names = Object.keys(variables).map((name) => `$${name}: String!`)
  const query = `query(${names.join(', ')}) { ${parts.join(' ')} } fragment pr on PullRequest { ${PART} }`
  const answer = await graphql<Answer>(access, query, variables, undefined, { partial: true })
  for (const { pulls, index } of asked)
    for (const { number, same } of pulls) {
      const found = answer.data?.[`r${index}`]?.[`p${number}`]
      if (found) for (const target of same) marks.set(target, { mark: JSON.stringify(found), checks: true })
    }
}

/** GitHub's marks, checks included. A failed or refused query leaves its pull requests out. */
export async function pullRequestMarks(targets: PullRequestTarget[]): Promise<PullRequestMarks> {
  const marks: PullRequestMarks = new Map()
  const found: { target: PullRequestTarget; access: ApiAccess; id: string }[] = []
  for (const target of targets) {
    const access = await readAccess(target.cwd)
    const number = pullNumber(target.url)
    if (access && number && Date.now() >= (unknown.get(access.origin) ?? 0))
      found.push({ target, access, id: `${access.owner}/${access.repo}#${number}` })
  }
  const groups = targetGroups(found, (a) => `${a.origin}\0${a.token}`, TOGETHER)
  await Promise.all(
    groups.map(({ access, targets: own }) =>
      ask(access, own, marks).catch((error: unknown) => {
        // An older GitHub Enterprise Server names the field it lacks.
        if (/doesn't exist on type/i.test(String(error))) unknown.set(access.origin, Date.now() + UNKNOWN_FOR)
      }),
    ),
  )
  return marks
}
