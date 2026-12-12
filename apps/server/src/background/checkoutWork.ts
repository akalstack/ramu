// The commits a current-checkout thread made itself. Such a thread shares the project's checkout with the person and
// other threads, and may switch its branch, so the checkout's HEAD at delivery says nothing about which commits are
// the thread's. Each turn's commits are read from the checkout's HEAD reflog when the turn ends.
import type { RepositoryBinding } from '@ramu/shared/types'
import { currentBranch, git, headOid, publishRemote } from '../workspace/git'

/** The workspace calls this file needs, so tests can hand it a plain object. */
export interface CheckoutWorkStore {
  listBindings(taskId: string): RepositoryBinding[]
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

export interface OwnCommit {
  oid: string
  /** The branch the checkout was on when the thread committed it; null when detached. */
  branch: string | null
}

interface CheckoutRecord {
  commits: OwnCommit[]
  /** Branches the thread checked out during its turns, in order. */
  branches: string[]
  /** The turn now running: when it started (in seconds, as the reflog counts) and where the checkout was. */
  open?: { since: number; head: string | null; branch: string | null }
}

const KEY = 'checkout-work:'
/** Enough for any one thread; older commits are long landed or abandoned. */
const KEPT = 500
const keyOf = (taskId: string, repoId: string) => `${KEY}${taskId}:${repoId}`

const currentBindings = (store: CheckoutWorkStore, taskId: string) =>
  store.listBindings(taskId).filter((binding) => binding.mode === 'current' && !binding.folderOnly && !binding.notGit)

/** Turn starts and ends of one thread run one after another, so an end never reads a start not yet written. */
const chains = new Map<string, Promise<unknown>>()
const serial = (taskId: string, work: () => Promise<void>) => {
  const next = (chains.get(taskId) ?? Promise.resolve()).then(work, work)
  const settled = next.catch((error: unknown) => console.error('Reading a thread’s checkout commits:', error))
  chains.set(taskId, settled)
  void settled.finally(() => {
    if (chains.get(taskId) === settled) chains.delete(taskId)
  })
  return settled
}

/** A turn of the thread started: notes where each of its current checkouts is, once per turn. */
export function checkoutTurnStarted(store: CheckoutWorkStore, taskId: string, at = Date.now()): Promise<void> {
  const since = Math.floor(at / 1000)
  return serial(taskId, async () => {
    for (const binding of currentBindings(store, taskId)) {
      const key = keyOf(taskId, binding.repoId)
      const record = store.getAppState<CheckoutRecord | null>(key, null) ?? { commits: [], branches: [] }
      if (record.open) continue
      const [head, branch] = await Promise.all([
        headOid(binding.cwd).catch(() => null),
        currentBranch(binding.cwd).catch(() => null),
      ])
      store.setAppState(key, { ...record, open: { since, head, branch } } satisfies CheckoutRecord)
    }
  })
}

/** A turn of the thread ended: keeps the commits it made in each current checkout. */
export function checkoutTurnEnded(store: CheckoutWorkStore, taskId: string): Promise<void> {
  return serial(taskId, async () => {
    for (const binding of currentBindings(store, taskId)) {
      const key = keyOf(taskId, binding.repoId)
      const record = store.getAppState<CheckoutRecord | null>(key, null)
      if (!record?.open) continue
      const turn = await turnWork(binding.cwd, record.open).catch(() => ({ commits: [], branches: [] }))
      store.setAppState(key, {
        commits: merge(record.commits, turn.commits),
        branches: [...record.branches, ...turn.branches].slice(-KEPT),
      } satisfies CheckoutRecord)
    }
  })
}

/**
 * The commits the thread made in a current checkout, the turn now running included; null when Ramu never followed a
 * turn of it there (a thread from before Ramu kept this), so it cannot tell.
 */
export async function ownCheckoutCommits(
  store: CheckoutWorkStore,
  taskId: string,
  binding: Pick<RepositoryBinding, 'repoId' | 'cwd'>,
): Promise<OwnCommit[] | null> {
  const record = store.getAppState<CheckoutRecord | null>(keyOf(taskId, binding.repoId), null)
  if (!record) return null
  if (!record.open) return record.commits
  const turn = await turnWork(binding.cwd, record.open).catch(() => ({ commits: [] }))
  return merge(record.commits, turn.commits)
}

const merge = (kept: OwnCommit[], added: OwnCommit[]) => {
  const seen = new Set(added.map((commit) => commit.oid))
  return [...kept.filter((commit) => !seen.has(commit.oid)), ...added].slice(-KEPT)
}

/** Reflog actions that make a new commit at HEAD. A fast-forward or a reset only moves HEAD to an existing one. */
const MAKES_COMMIT =
  /^(commit( \([^)]*\))?|cherry-pick|revert|rebase( -i)? \((pick|reword|edit|squash|fixup)\)|merge [^:]*: Merge made by)/

/** The commits made and the branches checked out in a checkout since `open`, from its HEAD reflog. */
async function turnWork(
  cwd: string,
  open: NonNullable<CheckoutRecord['open']>,
): Promise<{ commits: OwnCommit[]; branches: string[] }> {
  const out = await git(cwd, ['log', '-g', '--date=unix', '--format=%H%x09%gd%x09%gs', 'HEAD', '--']).catch(() => '')
  const entries = parseReflog(out).filter((entry) => entry.at >= open.since)
  let branch = open.branch
  const commits: OwnCommit[] = []
  const branches: string[] = []
  for (const entry of entries.reverse()) {
    const moved = /^checkout: moving from .+ to (.+)$/.exec(entry.action)?.[1]
    const returned = /^rebase(?: -i)? \(finish\): returning to refs\/heads\/(.+)$/.exec(entry.action)?.[1]
    if (moved !== undefined) {
      branch = (await isBranch(cwd, moved)) ? moved : null
      if (branch) branches.push(branch)
    } else if (returned !== undefined) branch = returned
    else if (MAKES_COMMIT.test(entry.action)) commits.push({ oid: entry.oid, branch })
  }
  return { commits, branches }
}

/** HEAD reflog entries, newest first, as `git log -g --date=unix --format=%H%x09%gd%x09%gs` prints them. */
export function parseReflog(text: string): { oid: string; at: number; action: string }[] {
  return text
    .split('\n')
    .map((line) => {
      const [oid, selector, ...action] = line.split('\t')
      const at = Number(/@\{(\d+)\}$/.exec(selector ?? '')?.[1])
      return oid && Number.isFinite(at) ? { oid, at, action: action.join('\t') } : null
    })
    .filter((entry): entry is { oid: string; at: number; action: string } => entry !== null)
}

const isBranch = (cwd: string, name: string) =>
  git(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]).then(
    () => true,
    () => false,
  )

const isAncestor = (cwd: string, older: string, newer: string) =>
  git(cwd, ['merge-base', '--is-ancestor', older, newer]).then(
    () => true,
    () => false,
  )

const verified = async (cwd: string, ref: string) =>
  (await git(cwd, ['rev-parse', '--verify', '--quiet', ref]).catch(() => '')).trim() || null

/** Local branches holding `oid`. */
const branchesWith = async (cwd: string, oid: string) =>
  (await git(cwd, ['for-each-ref', '--contains', oid, '--format=%(refname:short)', 'refs/heads']).catch(() => ''))
    .split('\n')
    .filter(Boolean)

/** Whether any branch or remote-tracking ref still holds `oid`: an amended or rebased-away commit does not. */
const live = async (cwd: string, oid: string) =>
  !!(
    await git(cwd, [
      'for-each-ref',
      '--count=1',
      '--contains',
      oid,
      '--format=%(refname)',
      'refs/heads',
      'refs/remotes',
    ]).catch(() => '')
  ).trim()

/** What Deliver lands for a current-checkout thread. */
export type CheckoutWork =
  /** The work is on the checkout's branch as it is now: land it from the checkout, as for any thread. */
  | { kind: 'checkout' }
  /** The thread's commits are on another branch than the one checked out: land that branch without touching the checkout. */
  | { kind: 'branch'; branch: string }
  /** The thread made no commits and left nothing uncommitted. */
  | { kind: 'nothing' }
  /** Every commit of the thread's is already on the default branch (and the Git host's copy when pushing). */
  | { kind: 'landed'; oid: string; pushed: boolean }
  /** Ramu cannot tell which commits are the thread's, or where they are, so a person decides. */
  | { kind: 'unknown'; reason: string }

/**
 * Where a current-checkout thread's work is, from the commits it made (`own`, null when Ramu never followed it) and the
 * checkout as it is now. Uncommitted changes count as the thread's, on the branch checked out, as they always have.
 */
export async function resolveCheckoutWork(input: {
  cwd: string
  root: string
  defaultBranch: string
  own: OwnCommit[] | null
  push: boolean
}): Promise<CheckoutWork> {
  const { cwd, root, defaultBranch } = input
  const checkedOut = await currentBranch(cwd).catch(() => null)
  const dirty = !!(await git(cwd, ['status', '--porcelain']).catch(() => '')).trim()
  const { remote } = await publishRemote(root, defaultBranch).catch(() => ({ remote: null }))
  const remoteMain = input.push && remote ? await verified(root, `refs/remotes/${remote}/${defaultBranch}`) : null
  const targets = [`refs/heads/${defaultBranch}`, ...(remoteMain ? [remoteMain] : [])]
  const onTargets = async (oid: string) => {
    for (const target of targets) if (!(await isAncestor(root, oid, target))) return false
    return true
  }

  if (input.own === null) {
    // A thread Ramu never followed: on another branch it lands as before; on main only work main lacks can be its.
    if (checkedOut && checkedOut !== defaultBranch) return { kind: 'checkout' }
    const head = await headOid(cwd).catch(() => null)
    if (checkedOut && (dirty || (head && !(await onTargets(head))))) return { kind: 'checkout' }
    return {
      kind: 'unknown',
      reason: `Ramu has no record of the commits this thread made in the project's checkout, so it cannot tell which work to land. Check the thread's branch and land it by hand, or deliver it again after its next turn.`,
    }
  }

  const own: OwnCommit[] = []
  for (const commit of input.own) if (await live(root, commit.oid)) own.push(commit)
  const pending: OwnCommit[] = []
  for (const commit of own) if (!(await onTargets(commit.oid))) pending.push(commit)

  if (!pending.length) {
    if (dirty)
      return checkedOut
        ? { kind: 'checkout' }
        : { kind: 'unknown', reason: 'The project’s checkout has uncommitted changes but is not on a branch.' }
    const last = own.at(-1)
    return last ? { kind: 'landed', oid: last.oid, pushed: !!remoteMain } : { kind: 'nothing' }
  }

  // The branches that hold every commit of the thread's main lacks; the newest one names where to look first.
  const newest = pending.at(-1)!
  let holders = await branchesWith(root, newest.oid)
  for (const commit of pending.slice(0, -1)) {
    if (!holders.length) break
    const has = new Set(await branchesWith(root, commit.oid))
    holders = holders.filter((name) => has.has(name))
  }
  const short = (oid: string) => oid.slice(0, 7)
  if (!holders.length)
    return {
      kind: 'unknown',
      reason: `This thread's commits (${pending.map((commit) => short(commit.oid)).join(', ')}) are not all on one branch, so Ramu cannot tell what to land. Put them on one branch, then deliver again.`,
    }
  const branch = holders.includes(defaultBranch)
    ? defaultBranch
    : newest.branch && holders.includes(newest.branch)
      ? newest.branch
      : checkedOut && holders.includes(checkedOut)
        ? checkedOut
        : holders.length === 1
          ? holders[0]!
          : null
  if (!branch)
    return {
      kind: 'unknown',
      reason: `This thread's commits are on several branches (${holders.join(', ')}), so Ramu cannot tell which to land.`,
    }
  if (branch === checkedOut) return { kind: 'checkout' }
  if (dirty)
    return {
      kind: 'unknown',
      reason: `This thread's commits are on ${branch}, but the project's checkout is on ${checkedOut ?? 'no branch'} with uncommitted changes, so Ramu cannot tell whether they belong with them. Commit or set those changes aside, then deliver again.`,
    }
  if (branch === defaultBranch)
    return {
      kind: 'unknown',
      reason: `This thread's commits are on ${defaultBranch} here but not pushed, and the project's checkout is now on ${checkedOut ?? 'no branch'}. Switch it back to ${defaultBranch}, then deliver again.`,
    }
  return { kind: 'branch', branch }
}

/**
 * What a report says of a current-checkout thread's own work: its newest commit still on a branch, whether a remote
 * holds it, and the remote default branch it is already on. Null when Ramu never followed the thread's turns; an empty
 * object when it made no commits.
 */
export async function ownCheckoutFacts(
  store: CheckoutWorkStore,
  taskId: string,
  binding: Pick<RepositoryBinding, 'repoId' | 'cwd'>,
  defaultBranch: string | null,
): Promise<{ commit?: string; pushed?: boolean; landed?: string; count: number } | null> {
  const own = await ownCheckoutCommits(store, taskId, binding)
  if (own === null) return null
  const kept: OwnCommit[] = []
  for (const commit of own) if (await live(binding.cwd, commit.oid)) kept.push(commit)
  const last = kept.at(-1)
  if (!last) return { count: 0 }
  const remotes = (
    await git(binding.cwd, ['for-each-ref', '--contains', last.oid, '--format=%(refname:short)', 'refs/remotes']).catch(
      () => '',
    )
  )
    .split('\n')
    .filter((name) => name && !name.endsWith('/HEAD'))
  const { remote } = defaultBranch
    ? await publishRemote(binding.cwd, defaultBranch).catch(() => ({ remote: null }))
    : { remote: null }
  const landed =
    remote && defaultBranch && remotes.includes(`${remote}/${defaultBranch}`) ? `${remote}/${defaultBranch}` : null
  return {
    commit: last.oid.slice(0, 12),
    pushed: remotes.length > 0,
    ...(landed ? { landed } : {}),
    count: kept.length,
  }
}
