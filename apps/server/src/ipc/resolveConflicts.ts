import { ramuMessage, withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { conflictWorkPrompt, type UpdateBranchResult } from '@ramu/shared/pullRequestConflicts'
import type { CreateTaskInput, PullRequestSummary } from '@ramu/shared/types'
import { conflictsAbout } from '../background/pullRequestWork'
import { folderOf, mergeBaseApart, mergeBaseIn, remoteOf, type MergeBaseOutcome } from '../workspace/forge/mergeBase'
import { abortOperation } from '../workspace/git'
import { lockCheckoutAndRepo, lockRepo } from './helpers'
import type { HandlerContext } from './types'

/** Work on a pull request no thread is there for: what the new one starts with. */
export interface ThreadHandover {
  prompt: string
  title: string
  checkout: NonNullable<CreateTaskInput['checkout']>
  projectId: string
  /** How many files conflict. */
  files: number
  /** Records the thread that took them, so a second press finds it. */
  started: (taskId: string) => void
}

interface Receiver {
  taskId: string
  title: string
  sessionId: string
}

/**
 * Merges the base branch into a pull request the service cannot merge itself, and pushes when that goes through. Real
 * conflicts go to an agent: the thread on the pull request, or the one whose worktree has its branch. The branch's own
 * folder is used when nobody is at work in it; otherwise the merge happens in a worktree apart. Without a thread to
 * give them to, the conflicts come back for a new one.
 */
export async function resolveConflicts(
  ctx: HandlerContext,
  input: {
    /** The thread or project the pull request was opened from. */
    taskId: string
    repoId: string
    cwd: string
    pr: PullRequestSummary
    /** The ref the service keeps the pull request's head under, where it has one. */
    fetchRef: string | null
  },
): Promise<UpdateBranchResult | { start: ThreadHandover }> {
  const { repoId, cwd, pr } = input
  const folder = await folderOf(cwd, pr.headBranch)
  const receiver = receiverOf(ctx, input, folder)
  const free = !!folder && !ctx.agents.activeWriter([folder])
  let outcome: MergeBaseOutcome | null = null
  if (folder && free)
    outcome = await lockCheckoutAndRepo(ctx, folder, repoId, async () => {
      const merged = await mergeBaseIn(folder, pr)
      // Nobody is there to finish it, so the folder goes back to how it was.
      if (merged?.kind === 'conflicts' && !receiver) await abortOperation(folder)
      return merged
    }).finally(() => void ctx.watchers.git.invalidate(folder))
  if (!outcome && folder && receiver)
    // Its folder is in use, often by the thread itself: it merges there once its own work is out of the way.
    return tell(ctx, receiver, pr, { cwd: folder, branch: pr.headBranch }, 0, {
      pr,
      remote: await remoteOf(folder, pr.headBranch),
      folder,
      stopped: false,
    })
  outcome ??= await lockRepo(ctx, repoId, () =>
    mergeBaseApart(cwd, pr, receiver ? ctx.workspace.scratchpads.ensure(receiver.taskId) : undefined),
  )
  if (outcome.kind === 'pushed') return { where: 'checkout', taskId: null, conflicts: 0, pushed: true }
  const { files, remote, branch } = outcome
  if (receiver && outcome.folder)
    return tell(ctx, receiver, pr, { cwd: outcome.folder, branch: branch ?? pr.headBranch }, files.length, {
      pr,
      remote,
      folder: outcome.folder,
      files,
      stopped: true,
      own: branch,
    })
  // Git gives a branch to one folder at a time: a new thread takes the pull request under another name then.
  if (folder && !input.fetchRef)
    throw new Error(
      `The branch ${pr.headBranch} is checked out in ${folder}. Resolve the conflicts there, or switch it.`,
    )
  return {
    start: {
      prompt: conflictWorkPrompt({ pr, remote, files, stopped: false }),
      title: `Resolve conflicts in #${pr.number}`,
      checkout:
        folder && input.fetchRef
          ? { repoId, branch: `pr/${pr.number}`, fetchRef: input.fetchRef }
          : { repoId, branch: pr.headBranch },
      projectId: ctx.workspace.getRepository(repoId).projectId,
      files: files.length,
      started: (taskId) => ctx.conflictWork?.began(taskId, pr),
    },
  }
}

/** The thread to hand the work to: the newest one working on the pull request, or the one its branch belongs to. */
export function receiverOf(
  ctx: HandlerContext,
  { taskId, repoId, pr }: { taskId: string; repoId: string; pr: PullRequestSummary },
  folder: string | null,
): Receiver | null {
  const { workspace, agents, pullRequestIndex } = ctx
  const receiver = (id: string): Receiver | null => {
    const task = workspace.findTask(id)
    if (!task || task.status === 'archived') return null
    const session = agents.list(id).findLast((entry) => !entry.parentId)
    return session ? { taskId: id, title: task.title, sessionId: session.id } : null
  }
  for (const id of [...(pullRequestIndex?.threadsFor(pr.url) ?? [])].reverse()) {
    const task = workspace.findTask(id)
    // A thread reviewing someone else's pull request does not change it.
    if (task && pullRequestIndex?.linksOf(task).find((link) => link.url === pr.url)?.role === 'reviewer') continue
    const found = receiver(id)
    if (found) return found
  }
  if (!folder) return null
  const holds = (id: string) =>
    workspace.listBindings(id).some((binding) => binding.repoId === repoId && binding.cwd === folder)
  if (workspace.hasTask(taskId) && holds(taskId)) return receiver(taskId)
  // A repository's own folder is every thread's; a worktree is its thread's alone.
  const owner = workspace
    .listTasks()
    .find((task) => workspace.listBindings(task.id).some((entry) => entry.mode === 'worktree' && entry.cwd === folder))
  return owner ? receiver(owner.id) : null
}

function tell(
  ctx: HandlerContext,
  receiver: Receiver,
  pr: PullRequestSummary,
  checkout: { cwd: string; branch: string },
  conflicts: number,
  prompt: Parameters<typeof conflictWorkPrompt>[0],
): UpdateBranchResult {
  const text = withHiddenContext(
    [`Pull request feedback for ${pr.url}.`, conflictWorkPrompt(prompt)].join('\n\n'),
    `Before editing, verify that ${checkout.cwd} is still on branch ${checkout.branch}.`,
  )
  ctx.agents.enqueueBackground(
    receiver.sessionId,
    text,
    checkout,
    ramuMessage('Merge conflict on {0}', { '0': pr.url }),
    false,
    conflictsAbout(pr.headBranch),
    // The person asked for it, so Ramu never takes it back by itself.
    true,
  )
  ctx.conflictWork?.began(receiver.taskId, pr)
  return { where: 'thread', taskId: receiver.taskId, title: receiver.title, conflicts, pushed: false }
}
