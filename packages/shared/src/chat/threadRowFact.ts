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

/** How much of a branch's end always shows when the middle of a long one is cut. */
const BRANCH_TAIL = 14

/**
 * A branch split for cutting in the middle: the `head` gives way first and the `tail`, its distinctive end, stays
 * whole. `feat/login-redirect` keeps `login-redirect`; a long last part keeps its last characters.
 */
export function splitBranch(branch: string): { head: string; tail: string } {
  const slash = branch.lastIndexOf('/')
  const cut = slash >= 0 && branch.length - slash - 1 <= BRANCH_TAIL ? slash + 1 : branch.length - BRANCH_TAIL
  if (cut <= 0) return { head: '', tail: branch }
  return { head: branch.slice(0, cut), tail: branch.slice(cut) }
}
