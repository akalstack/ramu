/**
 * The one fact a thread row's second line shows after its project, the same on the desktop and the phone: its pull
 * request when it has one, otherwise its branch, otherwise nothing. Rows keep two lines whatever a thread carries, so
 * a list keeps one rhythm.
 */
type ThreadRowFact<PullRequest> =
  { kind: 'pull-request'; pullRequest: PullRequest } | { kind: 'branch'; branch: string } | null

export function threadRowFact<PullRequest extends { number: number }>(thread: {
  pullRequest?: PullRequest | null
  branch?: string | null
}): ThreadRowFact<PullRequest> {
  if (thread.pullRequest) return { kind: 'pull-request', pullRequest: thread.pullRequest }
  const branch = thread.branch?.trim()
  return branch ? { kind: 'branch', branch } : null
}

/**
 * Whether a thread row ends its second line in its state word (Working, Approval, Needs input, Failed), the same on the
 * desktop and the phone. An idle thread says nothing, and a finished one's check and coloured time already say it.
 */
export function showsStateWord<Status extends { kind: string }>(status: Status | null | undefined): status is Status {
  return !!status && status.kind !== 'finished'
}
