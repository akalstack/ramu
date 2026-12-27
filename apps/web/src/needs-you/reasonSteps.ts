import { retryThread } from '@ramu/shared/chat/threadActions'
import { pullRequestNeedsReviewer } from '@ramu/shared/pullRequests'
import type { TaskPullRequest } from '@ramu/shared/types'
import { showPullRequest } from '../git/PullRequestsPage'
import { invokeOn } from '../ipc'
import type { useWorkspace } from '../workspace/workspace'

// The steps a Needs you row and a thread's own line both offer, so each does the same thing wherever it is pressed.

export const retryFailed = (hostId: string, taskId: string) =>
  retryThread(invokeOn as unknown as Parameters<typeof retryThread>[0], { hostId, taskId })

/** Continues a goal that stopped at its turn limit, with a fresh count. */
export const continueGoal = (hostId: string, sessionId: string) =>
  invokeOn(hostId, 'agent.goal.control', sessionId, 'resume')

/** Merges the base branch in, or hands its conflicts to an agent. */
export const resolveConflicts = (hostId: string, taskId: string, pr: TaskPullRequest) =>
  invokeOn(hostId, 'forge.updateBranch', taskId, pr.repoId, pr.url)

/** Opens the pull request's review: at its reviewers when it has none, else at what was drafted for it. */
export const openReview = (ws: ReturnType<typeof useWorkspace>, pr: TaskPullRequest) =>
  showPullRequest(ws, pr.url, pr.state !== 'open', pullRequestNeedsReviewer(pr))
