// What a pull request's page reads from GitHub (its review threads, description and latest events) goes out as one
// GraphQL request. The page asks for each separately and at the same moment; asks that arrive together share it.
import type { PullRequestThread, PullRequestTimelineEvent } from '@ramu/shared/types'
import { TIMELINE_LENGTH } from './adapter'
import { githubGraphql } from './github'
import {
  THREADS_FIELDS,
  parseReviewThreads,
  pullRequestTarget,
  restOfThreads,
  type RawThreadsPullRequest,
} from './githubPulls'
import { TIMELINE_FIELDS, timelineEvent, type TimelineNode } from './githubTimeline'

const VIEW_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $last: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      body
      ${THREADS_FIELDS}
      ${TIMELINE_FIELDS}
    }
  }
}`

type ViewPullRequest = RawThreadsPullRequest & { body: string | null; timelineItems: { nodes: TimelineNode[] } }

/**
 * How long after one ask another joins its request. The page's asks arrive within this; a read after a write the person
 * made comes later and goes out fresh, so it never gets the answer from before the write.
 */
const SHARED_FOR_MS = 500
const reads = new Map<string, { at: number; read: Promise<ViewPullRequest> }>()

function readView(cwd: string, url: string): Promise<ViewPullRequest> {
  const key = `${cwd}\n${url}`
  const recent = reads.get(key)
  if (recent && Date.now() - recent.at < SHARED_FOR_MS) return recent.read
  const read = (async () => {
    const target = await pullRequestTarget(cwd, url)
    const raw = await githubGraphql<{ repository: { pullRequest: ViewPullRequest | null } }>(cwd, VIEW_QUERY, {
      ...target,
      last: TIMELINE_LENGTH,
    })
    const pr = raw.repository.pullRequest
    if (!pr) throw new Error(`Pull request #${target.number} was not found with this account.`)
    await restOfThreads(cwd, target, pr)
    return pr
  })()
  reads.set(key, { at: Date.now(), read })
  const done = () => {
    if (reads.get(key)?.read === read) reads.delete(key)
  }
  read.then(done, done)
  return read
}

export async function reviewThreads(cwd: string, url: string): Promise<PullRequestThread[]> {
  return parseReviewThreads(await readView(cwd, url))
}

/** The pull request's description, for its page and the first message of a thread opened on it. */
export async function pullRequestBody(cwd: string, url: string): Promise<string> {
  return (await readView(cwd, url)).body ?? ''
}

export async function pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]> {
  return (await readView(cwd, url)).timelineItems.nodes.flatMap((node) => {
    const event = timelineEvent(node)
    return event ? [event] : []
  })
}
