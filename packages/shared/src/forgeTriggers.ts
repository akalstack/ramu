// Routines started by a new issue or pull request on the project's GitHub repositories, found by the host looking at
// them every minute or two. Pure, so the desktop and the phone start the rule the same way.
import type { ForgeEvent, ForgeTrigger } from './types'

/** The events in the order the editors offer them. */
export const FORGE_EVENTS: ForgeEvent[] = ['issue-opened', 'pull-request-opened']

/** A new rule as the editors start it: any label, drafts skipped, items the person opened included. */
export function forgeRule(event: ForgeEvent): ForgeTrigger {
  return { kind: 'forge', event, labels: [], skipOwn: false, skipDrafts: true }
}

/**
 * A name and first prompt for each event, filled in only where the person has not written their own. English; the
 * editors translate the name.
 */
export const FORGE_STARTERS: Record<ForgeEvent, { name: string; prompt: string }> = {
  'issue-opened': {
    name: 'Work on new issues',
    prompt:
      'A new issue was opened. Read it, find the cause in this repository, make the change on a new branch, and open a pull request that references the issue. Ask me if the issue is unclear.',
  },
  'pull-request-opened': {
    name: 'Review new pull requests',
    prompt:
      'A new pull request was opened. Check out its branch, read the change, run the relevant tests, and tell me what needs fixing before it can merge. Do not push or merge.',
  },
}
