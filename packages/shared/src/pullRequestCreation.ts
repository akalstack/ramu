// What both apps show of a pull request the host is creating, and what a reopened dialog starts from.
import type { PullRequestCreation, PullRequestDraft, PullRequestInput } from './types'

/** The newest one a thread asked for, from one repository when that is given. */
export function creationFor(
  creations: readonly PullRequestCreation[],
  taskId: string,
  repoId?: string,
): PullRequestCreation | null {
  return creations.findLast((entry) => entry.taskId === taskId && (!repoId || entry.repoId === repoId)) ?? null
}

interface Words {
  title: string
  note: string | null
  values: Record<string, string | number>
}

/** English catalog keys for the row: what is happening, or what came of it. A failure's own words are `error`. */
export function creationWords(creation: PullRequestCreation): Words {
  const values = { 0: creation.number ?? '' }
  if (creation.state === 'running')
    return {
      title: 'Creating pull request…',
      note: creation.step === 'publishing' ? 'Publishing the branch' : 'Asking the service to open it',
      values,
    }
  if (creation.state === 'failed') return { title: 'Pull request not created', note: null, values }
  return {
    title: creation.existed ? 'Pull request #{0} was already open' : 'Pull request #{0} created',
    note: null,
    values,
  }
}

/**
 * What the dialog opens with: the draft just read, under everything the person typed last time where a try failed.
 * The branch and commit are always the fresh draft's, since those are what it shows now.
 */
export function dialogInput(draft: PullRequestDraft, kept?: PullRequestInput): PullRequestInput {
  return {
    title: kept?.title ?? draft.title,
    body: kept?.body ?? draft.body,
    base: kept?.base ?? draft.base,
    draft: kept?.draft ?? false,
    ...(draft.branch ? { branch: kept?.branch ?? draft.branch } : {}),
    ...(draft.head ? { head: draft.head } : {}),
    ...(draft.from ? { from: draft.from } : {}),
  }
}
