import { outsideRepository } from './pullRequests'
import type { PullRequestSummary, TaskPullRequest } from './types'

/** Who a pull request's conflicts were handed to, while that thread still works on them. */
export interface ConflictWorker {
  taskId: string
  title: string
}

/** What updating a pull request's branch came to. */
export interface UpdateBranchResult {
  /** `service` and `checkout` merged the base in; `thread` handed the conflicts to `taskId`. */
  where: 'service' | 'checkout' | 'thread'
  taskId: string | null
  /** The thread's title, with `where: 'thread'`. */
  title?: string
  /** How many files conflict; 0 when a thread was asked to merge a folder Ramu left alone. */
  conflicts: number
  pushed: boolean
}

/** Whether a thread's pull request can have its conflicts resolved from its row: its own work, with nobody at it yet. */
export const offersConflictWork = (pr: TaskPullRequest): boolean =>
  pr.state === 'open' &&
  pr.stage === 'conflicts' &&
  pr.role !== 'reviewer' &&
  !pr.resolving &&
  !outsideRepository(pr.repoId)

type ConflictedPullRequest = Pick<PullRequestSummary, 'number' | 'title' | 'url' | 'headBranch' | 'baseBranch'>

/** The message that hands a pull request's conflicts to an agent. */
export function conflictWorkPrompt(input: {
  pr: ConflictedPullRequest
  remote: string
  /** The folder with the branch; absent for a new thread, which starts in its own. */
  folder?: string
  /** The conflicted files; absent when Ramu did not try, because the folder is in use. */
  files?: readonly string[]
  /** Whether the merge is stopped in `folder`, waiting for its conflicts to be resolved. */
  stopped: boolean
  /** The branch Ramu made for the folder, which goes with it once the work is pushed. */
  own?: string
}): string {
  const { pr, remote, folder, files, stopped, own } = input
  const base = `${remote}/${pr.baseBranch}`
  const place = folder ? `in ${folder}` : 'here'
  const steps = [
    stopped
      ? `Resolve each conflict ${place}, keeping the intent of both sides, and commit the merge.`
      : `Work ${place}. Commit or finish what is in progress there, run \`git fetch ${remote} ${pr.baseBranch}\` and \`git merge ${base}\`, then resolve each conflict, keeping the intent of both sides.`,
    'Run the relevant checks.',
    `Push with \`git push ${remote} HEAD:${pr.headBranch}\`. Never force-push.`,
    ...(own && folder
      ? [
          `Remove the folder Ramu made for this, from another checkout of the repository: \`git worktree remove --force "${folder}"\`, then \`git branch -D ${own}\`.`,
        ]
      : []),
  ]
  return [
    `Resolve the merge conflicts of pull request #${pr.number} “${pr.title}” (${pr.url}). Its branch ${pr.headBranch} conflicts with ${pr.baseBranch}.`,
    ...(files?.length
      ? [
          '',
          stopped
            ? `Ramu merged ${pr.baseBranch} into it ${place}, and the merge is stopped there on conflicts in:`
            : `Merging ${pr.baseBranch} into it conflicts in:`,
          ...files.map((file) => `- ${file}`),
        ]
      : []),
    '',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    '',
    'If a conflict needs a decision only the person can make, stop and ask instead of guessing.',
  ].join('\n')
}
