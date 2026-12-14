// The commits a current-checkout thread made itself. Such a thread shares the project's checkout with the person and
// other threads, and may switch its branch, so the checkout's HEAD says nothing about which commits are the thread's.
// Each turn's commits are read from the checkout's HEAD reflog when the turn ends.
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
/** Enough for any one thread; older commits are long merged or abandoned. */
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
