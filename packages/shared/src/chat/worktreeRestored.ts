import type { TranslationValues } from '../i18n'
import type { AgentEvent } from '../types'

interface Copy {
  text: string
  values: TranslationValues
}

/**
 * The one line a thread shows once its missing worktrees were made again, and under it what could not come back, as
 * catalog copy each app translates when it draws.
 */
export function worktreeRestoredLine({ worktrees }: Extract<AgentEvent, { kind: 'worktree-restored' }>): {
  title: Copy
  detail: Copy
} {
  const kept = worktrees.flatMap((worktree) => worktree.kept)
  return {
    title:
      worktrees.length === 1
        ? { text: 'The missing worktree was made again on {0}.', values: { 0: worktrees[0]!.branch } }
        : {
            text: 'The missing worktrees of {0} were made again.',
            values: { 0: worktrees.map((worktree) => worktree.repoName).join(', ') },
          },
    detail: kept.length
      ? {
          text: 'Changes that were not committed are not in it. Ramu kept a copy in Git: {0}',
          values: { 0: kept.join(', ') },
        }
      : { text: 'Changes that were not committed could not be brought back.', values: {} },
  }
}
