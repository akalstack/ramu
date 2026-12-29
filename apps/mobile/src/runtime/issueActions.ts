import type { IssueRow, IssueThreadLink } from '@ramu/shared/issues'
import type { IssueHome } from '@ramu/shared/issueStart'
import type { MobileProject } from './types'

/** One way to work on an issue. */
export type IssueWork =
  /** Work already on it; `first` is the one to go on with. */
  | { kind: 'open'; link: IssueThreadLink; first: boolean }
  | { kind: 'project'; again: boolean }
  | { kind: 'thread' | 'plan'; host: string; project: MobileProject; again: boolean }
  | { kind: 'edit-brief' }
  | { kind: 'copy-prompt' }
  /** A thread in a repository picked next; `other` when the issue's own is known. */
  | { kind: 'repository'; other: boolean }

/**
 * Every way to work on an issue, as on the desktop, the main one first: the project or thread already on it, else Start
 * project, else a thread. A thread starts only in a repository known to be the issue's, or one picked next.
 */
export function issueWork({
  row,
  projectHost,
  home,
  first,
}: {
  row: IssueRow
  /** Where a project starts from an issue; null when no host can. */
  projectHost: string | null
  home: IssueHome<MobileProject>
  first: IssueThreadLink | undefined
}): IssueWork[] {
  const place =
    home.kind === 'here'
      ? { host: projectHost ?? row.host, project: home.project }
      : home.kind === 'elsewhere' && !projectHost
        ? { host: home.host, project: home.project }
        : null
  const again = !!first
  const repository = { kind: 'repository' as const, other: !!place }
  return [
    ...(first
      ? [first, ...row.issue.threads.filter((link) => link !== first)].map((link) => ({
          kind: 'open' as const,
          link,
          first: link === first,
        }))
      : []),
    ...(projectHost ? [{ kind: 'project' as const, again }] : []),
    ...(place
      ? [
          { kind: 'thread' as const, ...place, again: again && !projectHost },
          { kind: 'plan' as const, ...place, again },
        ]
      : []),
    // With nowhere known to start, picking the repository is the way on, so it leads.
    ...(projectHost || place ? [] : [repository]),
    ...(projectHost ? [{ kind: 'edit-brief' as const }] : []),
    { kind: 'copy-prompt' },
    ...(projectHost || place ? [repository] : []),
  ]
}
