// Stacked pull requests: a pull request whose base branch is the head branch of another pull request in the same
// repository is built on it. Read from a repository's pull request list alone, so the desktop, the phone and the host
// find the same stacks without another call to the service.
import { forgeProblemText } from './forgeScopes'
import type {
  PullRequestStack,
  PullRequestStackLayer,
  PullRequestStackOperation,
  PullRequestStackRebase,
  PullRequestStackStep,
  PullRequestSummary,
} from './types'

/** Branch names that are a repository's trunk by convention, used when the host has not said which one is. */
const TRUNK_NAMES = /^(main|master|trunk|develop|development|dev|production|staging|release|releases?\/.+|release-.+)$/

/** Whether `branch` is a trunk the stack lands on rather than a layer: the named default branch, or a usual name. */
function isTrunk(branch: string, trunk?: string | null): boolean {
  return branch === trunk || TRUNK_NAMES.test(branch)
}

const STATE_ORDER: Record<PullRequestSummary['state'], number> = { open: 0, merged: 1, closed: 2 }

const layerOf = (pr: PullRequestSummary): PullRequestStackLayer => ({
  number: pr.number,
  title: pr.title,
  url: pr.url,
  state: pr.state,
  draft: pr.draft,
  checks: pr.checks,
  baseBranch: pr.baseBranch,
  headBranch: pr.headBranch,
  fork: pr.fork,
  ...(pr.headCommit ? { headCommit: pr.headCommit } : {}),
})

/** The rows of one repository's list, indexed by the branches that link them. */
function indexed(rows: readonly PullRequestSummary[]) {
  const byHead = new Map<string, PullRequestSummary[]>()
  const byBase = new Map<string, PullRequestSummary[]>()
  for (const row of rows) {
    // A fork's head branch lives in the fork, so nothing in this repository can be based on it.
    if (!row.fork) byHead.set(row.headBranch, [...(byHead.get(row.headBranch) ?? []), row])
    if (row.state === 'open') byBase.set(row.baseBranch, [...(byBase.get(row.baseBranch) ?? []), row])
  }
  // An open pull request is the layer below before a merged one, and a merged one before one closed unmerged; among
  // equals the latest change, since a branch name can be reused after its pull request is done.
  const rank = (a: PullRequestSummary, b: PullRequestSummary) =>
    STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.updatedAt - a.updatedAt
  for (const list of byHead.values()) list.sort(rank)
  for (const list of byBase.values()) list.sort((a, b) => a.number - b.number)
  return { byHead, byBase }
}

type Index = ReturnType<typeof indexed>

function stackIn(index: Index, pr: PullRequestSummary, trunk: string | null | undefined): PullRequestStack | null {
  const seen = new Set<string>([pr.url])
  const below: PullRequestSummary[] = []
  let bottom = pr
  // Down: only an open layer's base still matters. A merged or closed one is where the open layers above sit, and
  // what is under it has landed or gone.
  while (bottom.state === 'open' && !isTrunk(bottom.baseBranch, trunk)) {
    const parent = index.byHead.get(bottom.baseBranch)?.find((row) => row.url !== bottom.url)
    if (!parent || seen.has(parent.url)) break
    seen.add(parent.url)
    below.unshift(parent)
    bottom = parent
  }
  const above: PullRequestSummary[] = []
  let top = pr
  let branchesAbove = 0
  // Up: the open pull requests based on the top's branch. The strip follows the stack while it is one line.
  while (!top.fork) {
    const children = (index.byBase.get(top.headBranch) ?? []).filter((row) => !seen.has(row.url))
    if (children.length !== 1) {
      branchesAbove = children.length
      break
    }
    const child = children[0]!
    seen.add(child.url)
    above.push(child)
    top = child
  }
  const layers = [...below, pr, ...above]
  if (layers.length < 2) return null
  const first = layers[0]!
  const missing =
    first.state === 'open' && trunk && !isTrunk(first.baseBranch, trunk) && !index.byHead.has(first.baseBranch)
      ? first.baseBranch
      : null
  return {
    layers: layers.map(layerOf),
    current: below.length,
    missing,
    branchesAbove: branchesAbove > 1 ? branchesAbove : 0,
  }
}

/**
 * The stack `url` belongs to in one repository's list, bottom first; null when nothing is built on it and it is built
 * on nothing. `trunk`, the repository's default branch where known, is never a layer, so a release pull request from
 * it does not make every pull request into it a stack.
 */
export function pullRequestStack(
  rows: readonly PullRequestSummary[],
  url: string,
  trunk?: string | null,
): PullRequestStack | null {
  const pr = rows.find((row) => row.url === url)
  return pr ? stackIn(indexed(rows), pr, trunk) : null
}

/** Each open pull request's place in its stack (`position` of `total`, from the bottom), for a list's badge. */
export function stackPlaces(
  rows: readonly PullRequestSummary[],
  trunk?: string | null,
): Map<string, { position: number; total: number }> {
  const index = indexed(rows)
  const places = new Map<string, { position: number; total: number }>()
  for (const row of rows) {
    if (row.state !== 'open') continue
    // Only a pull request with something under or over it can be in a stack.
    if (!index.byBase.has(row.headBranch) && (isTrunk(row.baseBranch, trunk) || !index.byHead.has(row.baseBranch)))
      continue
    const stack = stackIn(index, row, trunk)
    if (stack) places.set(row.url, { position: stack.current + 1, total: stack.layers.length })
  }
  return places
}

/** The open layers a rebase or merge works on, bottom first; a fork's layer cannot be pushed to from here. */
function openLayers(stack: PullRequestStack): PullRequestStackLayer[] {
  return stack.layers.filter((layer) => layer.state === 'open')
}

/**
 * Whether Rebase stack has work to do: an open layer sits on a merged or closed one, or the host found an open layer
 * whose branch no longer contains the layer below.
 */
export function stackNeedsRebase(stack: PullRequestStack, stale: readonly number[] = []): boolean {
  if (stale.length) return true
  return stack.layers.some(
    (layer, index) => layer.state === 'open' && index > 0 && stack.layers[index - 1]!.state !== 'open',
  )
}

/** Whether Merge stack can start: at least two open layers, the bottom one targeting what the stack lands on. */
export function stackMergeable(stack: PullRequestStack): boolean {
  const open = openLayers(stack)
  if (open.length < 2) return false
  const bottom = stack.layers.indexOf(open[0]!)
  // An open bottom layer on a merged one is retargeted first, by Rebase stack.
  return bottom === 0 && !stack.missing && open.every((layer) => !layer.draft)
}

/** A running operation's layer that is moving now, for the in-place indicator on its row. */
export function activeStackLayer(operation: PullRequestStackOperation | null | undefined): number | null {
  if (operation?.state !== 'running') return null
  return operation.layers.find((layer) => ['running', 'checks', 'queued'].includes(layer.step))?.number ?? null
}

/** What a layer's step reads as beside it, as an English copy key; null where the layer's own state says enough. */
export function stackStepText(step: PullRequestStackStep, kind: PullRequestStackOperation['kind']): string | null {
  switch (step) {
    case 'running':
      return kind === 'rebase' ? 'Rebasing…' : 'Merging…'
    case 'checks':
      return 'Waiting for checks…'
    case 'queued':
      return 'In the merge queue…'
    case 'done':
      return kind === 'rebase' ? 'Rebased' : 'Merged'
    case 'up-to-date':
      return 'Up to date'
    case 'failed':
      return 'Stopped here'
    case 'conflicts':
      return 'Conflicts'
    case 'waiting':
      return null
  }
}

/** What the person is told once a stack operation ends, as an English copy key and its values; null while it runs. */
export function stackOperationText(operation: PullRequestStackOperation): [string, Record<string, string>] | null {
  if (operation.state === 'running') return null
  if (operation.reason) return [operation.reason.text, operation.reason.values]
  if (operation.problem) {
    const { title, values } = forgeProblemText(operation.problem)
    return [title, values]
  }
  const count = String(operation.layers.filter((layer) => layer.step === 'done').length)
  if (operation.kind === 'merge') return ['Merged {0} pull requests of the stack.', { '0': count }]
  return count === '0'
    ? ['Every layer is already on the one below.', {}]
    : ['Rebased and pushed {0} layers of the stack.', { '0': count }]
}

/** What the person is told after Rebase stack, as an English copy key and its values. */
export function stackRebaseText(outcome: PullRequestStackRebase): [string, Record<string, string>] {
  if (outcome.kind === 'rebased')
    return outcome.rebased.length
      ? ['Rebased and pushed {0} layers of the stack.', { '0': String(outcome.rebased.length) }]
      : ['Every layer is already on the one below.', {}]
  if (outcome.kind === 'conflicts')
    return [
      outcome.taskId
        ? '#{0} conflicts with the layer below in {1} files. A new thread resolves them; then rebase the stack again.'
        : '#{0} conflicts with the layer below in {1} files.',
      { '0': String(outcome.number), '1': String(outcome.files.length) },
    ]
  const { title, values } = forgeProblemText(outcome.problem)
  return [title, values]
}

/** The first message of the thread that finishes rebasing one layer Git could not rebase on its own. */
export function stackRebasePrompt(input: {
  layer: Pick<PullRequestStackLayer, 'number' | 'title' | 'url' | 'headBranch'>
  onto: string
  upstream: string
  files: readonly string[]
}): string {
  const { layer } = input
  return [
    `Rebase #${layer.number} “${layer.title}” (${layer.url}) onto the layer below it in its stack.`,
    '',
    `This worktree is on \`${layer.headBranch}\`. Ramu ran \`git rebase --onto ${input.onto} ${input.upstream}\` and it conflicted in:`,
    ...input.files.map((file) => `- ${file}`),
    '',
    `1. Fetch, then run \`git rebase --onto ${input.onto} ${input.upstream}\` here and resolve those conflicts, keeping this layer's own change on top of the layer below.`,
    '2. Run the relevant tests.',
    `3. Push with \`git push --force-with-lease origin HEAD:${layer.headBranch}\`.`,
    '4. Then rebase the rest of the stack with pull_request_stack_rebase, which carries the layers above onto this one.',
  ].join('\n')
}
