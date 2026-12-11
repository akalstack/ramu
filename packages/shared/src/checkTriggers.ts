// The "Check failed" routine trigger as the editors on the desktop and the phone show it: its default, the branches it
// offers for a project's repositories, and its status in words. Pure, so both editors and the host agree.
import type { CheckTarget, CheckTrigger, CheckTriggerStatus, ForgeProblem, ForgeService } from './types'
import { english, type Say } from '@ramu/shared/timingWords'

/** A repository of the project on a Git host whose CI Ramu reads, as the editor lists it. */
export interface CheckRepository {
  /** The remote's `owner/repo`, which a rule's targets name. */
  repo: string
  host: ForgeService
  /** The branch the remote calls its default, or null where the checkout does not know it. */
  defaultBranch: string | null
}

/** A new rule as the editors start it: every repository's default branch and the person's open pull requests. */
export const checkRule = (): CheckTrigger => ({ kind: 'checks', targets: [], myPullRequests: true })

/** Most branches one rule watches, so a routine cannot turn into a crawl of every branch. */
export const MAX_CHECK_TARGETS = 20

/** The name and first prompt the editors fill in where the person has not written their own. English. */
export const CHECK_STARTER = {
  name: 'Fix failed checks',
  prompt:
    'A CI run failed. Read the failing jobs and the end of their logs below, find the cause in this project, and make the fix on a new branch from the failed branch. Run the same check locally when you can. If the failure looks flaky or unrelated to the code, say so instead of changing code. Do not push or merge.',
}

/** The host's name as the editors show it. */
export const CHECK_HOST_NAMES: Record<ForgeService, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket Pipelines',
  azure: 'Azure Pipelines',
}

/** Whether the rule watches this branch of `repo`; an empty rule watches every default branch. */
export function watchesBranch(rule: CheckTrigger, repo: string, branch: string | null): boolean {
  if (!rule.targets.length) return branch === null
  return rule.targets.some((target) => target.repo === repo && target.branch === branch)
}

/**
 * The rule with one repository's default branch, or a named branch, ticked or unticked. Ticking off the last default
 * of an empty rule spells out the other repositories, so unticking one never silently watches nothing else.
 */
export function toggleTarget(
  rule: CheckTrigger,
  repos: readonly CheckRepository[],
  target: CheckTarget,
  on: boolean,
): CheckTrigger {
  const current: CheckTarget[] = rule.targets.length
    ? rule.targets
    : repos.map((entry) => ({ repo: entry.repo, branch: null }))
  const same = (entry: CheckTarget) => entry.repo === target.repo && entry.branch === target.branch
  const rest = current.filter((entry) => !same(entry))
  const targets = (on ? [...rest, target] : rest).slice(0, MAX_CHECK_TARGETS)
  // Back to every default branch: kept empty so a repository added to the project later is watched too.
  const allDefaults =
    targets.length === repos.length &&
    targets.every((entry) => entry.branch === null) &&
    repos.every((entry) => targets.some((t) => t.repo === entry.repo))
  return { ...rule, targets: allDefaults ? [] : targets }
}

/** The branches a rule names beyond the default ones, for the editor's list of extra branches. */
export const namedBranches = (rule: CheckTrigger) => rule.targets.filter((target) => target.branch !== null)

/** How the lists and editors name the rule. */
export function describeChecks(rule: CheckTrigger, say: Say = english): string {
  const named = namedBranches(rule).map((target) => `${target.repo}@${target.branch}`)
  if (!rule.targets.length)
    return rule.myPullRequests
      ? say('When a check fails on the default branch or my pull requests')
      : say('When a check fails on the default branch')
  if (named.length && named.length === rule.targets.length)
    return rule.myPullRequests
      ? say('When a check fails on {0} or my pull requests', { 0: named.join(', ') })
      : say('When a check fails on {0}', { 0: named.join(', ') })
  return say('When a check fails')
}

/**
 * The status in words, an English translation key with its values, for the routine's page on either device; `then`
 * is a second sentence to translate on its own. `problemText` is `forgeProblemText`, passed in so this stays free of
 * the token links it brings.
 */
export function checkStatusText(
  status: CheckTriggerStatus,
  problemText: (problem: ForgeProblem) => { title: string; values: Record<string, string> },
): {
  text: string
  values: Record<string, string>
  then?: string
} {
  const watching = status.watching.map((entry) => `${entry.repo}@${entry.branch}`).join(', ')
  switch (status.state) {
    case 'watching':
      return watching
        ? { text: 'Watching CI on {0}.', values: { 0: watching } }
        : { text: 'No branch to watch yet.', values: {} }
    case 'missing-permission': {
      if (!status.problem) return { text: 'The Git host refused to show its CI runs.', values: {} }
      const { title, values } = problemText(status.problem)
      return { text: title, values, then: 'Ramu asks again in an hour or when you save the routine.' }
    }
    case 'rate-limited':
      return { text: 'The Git host asked Ramu to slow down; it looks less often for a while.', values: {} }
    case 'unavailable':
      return { text: 'The Git host did not answer; Ramu tries again later.', values: {} }
    case 'host-busy':
      return { text: 'Waiting while this computer is under heavy load.', values: {} }
    case 'no-repository':
      return {
        text: 'This project has no repository on GitHub, GitLab, Bitbucket or Azure DevOps, so nothing can start this routine.',
        values: {},
      }
  }
}
