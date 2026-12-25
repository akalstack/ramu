type Translate = (text: string, values?: Record<string, string | number>) => string

/** Why a copy cannot go yet: work under way in it, or work that only it holds. */
export type RepositoryHold = 'working' | 'changes' | 'commits' | 'unreadable'

/** An isolated workspace that keeps its own copy of a repository, and what stops that copy from being removed. */
export interface RepositoryUse {
  /** The isolated workspace, sent back to say which copies the person saw and agreed to remove. */
  id: string
  name: string
  /** Every thread that works in it, archived and done ones included; none for a workspace no thread uses any more. */
  threads: { id: string; title: string }[]
  /** The branch checked out in the copy, which stays in the repository. */
  branch: string | null
  hold: RepositoryHold | null
}

const HOLD_TEXT: Record<RepositoryHold, string> = {
  working: 'Working now. Stop it or let it finish.',
  changes: 'Has uncommitted changes in this repository. Commit or discard them.',
  commits: 'Has commits on no branch. Create a branch for them.',
  unreadable: 'Git could not read its copy.',
}

/** One line of the review: a thread, or by its own name a workspace no thread uses any more. */
interface RepositoryUseRow {
  key: string
  threadId: string | null
  title: string
  reason: string
  use: RepositoryUse
}

/** What the desktop and the phone say before a repository that threads still use is disconnected. */
export function repositoryRemovalReview(uses: readonly RepositoryUse[], t: Translate) {
  const held = uses.some((use) => use.hold)
  return {
    /** Something must be settled first, so the one action is to look again. */
    held,
    intro: t('These threads have their own copy of it:'),
    rows: uses.flatMap((use): RepositoryUseRow[] => {
      const reason = use.hold
        ? t(HOLD_TEXT[use.hold])
        : use.branch
          ? t('Branch {0} stays', { 0: use.branch })
          : t('Ready to disconnect')
      return use.threads.length
        ? use.threads.map((thread) => ({ key: thread.id, threadId: thread.id, title: thread.title, reason, use }))
        : [{ key: use.id, threadId: null, title: use.name, reason, use }]
    }),
    outcome: held
      ? t('Nothing is removed until every thread here is ready.')
      : t(
          'Only their copies of this repository are removed. Its folder and branches stay on the host, and the threads keep their other repositories.',
        ),
  }
}
