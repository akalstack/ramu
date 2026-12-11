import { forgeProblemText } from './forgeScopes'
import type { MergedPullRequest, PullRequestRevert } from './types'

/** The title every service's own Revert button gives: `Revert “<title>”`. */
export function revertTitle(title: string): string {
  return `Revert “${title.trim()}”`.slice(0, 250)
}

/** The revert pull request's description, linking back to the one it reverts. */
export function revertBody(merged: Pick<MergedPullRequest, 'number' | 'url' | 'mergeCommit' | 'baseBranch'>): string {
  return `Reverts ${merged.url}\n\nThis undoes what #${merged.number} put on \`${merged.baseBranch}\` (${merged.mergeCommit.slice(0, 12)}).`
}

/** The first message of the thread that finishes a revert Git could not apply on its own. */
export function revertConflictPrompt(input: {
  merged: MergedPullRequest
  title: string
  body: string
  branch: string
  files: readonly string[]
  command: string
}): string {
  const { merged } = input
  return [
    `Revert the merged pull request #${merged.number} “${merged.title}” (${merged.url}).`,
    '',
    `This worktree is on the new branch \`${input.branch}\`, made from \`${merged.baseBranch}\` as it is now. Ramu tried \`${input.command}\` and it conflicted in:`,
    ...input.files.map((file) => `- ${file}`),
    '',
    `1. Run \`${input.command}\` here and resolve those conflicts, keeping what ${merged.baseBranch} gained since the merge and taking out only what #${merged.number} added.`,
    '2. Run the relevant tests.',
    `3. Commit with the message “${input.title}”, then open the pull request with pull_request_open: title “${input.title}”, base \`${merged.baseBranch}\`, and this body:`,
    '',
    input.body,
  ].join('\n')
}

/** What the person is told after asking for a revert, as an English copy key and its values. */
export function revertOutcomeText(outcome: PullRequestRevert): [string, Record<string, string>] {
  if (outcome.kind === 'opened') return ['Opened the revert #{0}.', { '0': String(outcome.number) }]
  if (outcome.kind === 'conflicts')
    return outcome.files.length === 1
      ? [
          'The revert conflicts in {0}. A new thread resolves it and opens the pull request.',
          { '0': outcome.files[0]! },
        ]
      : [
          'The revert conflicts in {0} files. A new thread resolves them and opens the pull request.',
          { '0': String(outcome.files.length) },
        ]
  const { title, values } = forgeProblemText(outcome.problem)
  return [title, values]
}
