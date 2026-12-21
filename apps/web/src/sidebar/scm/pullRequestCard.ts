import type { PullRequestInfo } from '@ramu/shared/types'

/** What makes the pull request card open by itself: a failing check, or reviewers asking for changes. */
export function pullRequestNeedsAttention(pr: Pick<PullRequestInfo, 'checks' | 'reviewDecision'>): boolean {
  return pr.checks.some((check) => check.state === 'failure') || pr.reviewDecision === 'changes-requested'
}

/** The saved choice wins; with none, the card is open only while something needs the person. */
export function pullRequestCardOpen(saved: string | null, attention: boolean): boolean {
  return saved === 'open' ? true : saved === 'closed' ? false : attention
}
