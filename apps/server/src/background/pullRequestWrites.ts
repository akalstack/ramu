import { randomUUID } from 'node:crypto'
import type {
  ChecksRerun,
  ForgeService,
  MergeWait,
  PullRequestCapability,
  PullRequestRole,
  PullRequestThread,
  PullRequestWrite,
  PullRequestWriteCard,
  PullRequestWriteItem,
  AgentSessionInfo,
  RepositoryBinding,
  ReviewCommentDraft,
  ReviewVerdict,
} from '@ramu/shared/types'
import {
  PULL_REQUEST_REACTIONS,
  supportsPullRequest,
  unsupportedPullRequestText,
  VERDICT_CAPABILITY,
} from '@ramu/shared/pullRequestSupport'
import { mergeHoldNote, mergeNoteText, onHold } from '@ramu/shared/mergeWait'
import { parseForgeRemote } from '@ramu/shared/forgeRemote'
import { withRealServer } from '../workspace/forge/sshHosts'
import { pullRequestRole, roleRefusal } from '@ramu/shared/pullRequestRoles'
import { PROJECT_PREFIX, type Workspace } from '../workspace/workspace'
import type { RepositoryReach } from '../workspace/agentRepositories'
import type { AgentService } from '../agent'
import { coversPath } from '../agent/covers'
import * as forge from '../workspace/forge'
import { MergeRefused, type MergeWaits } from './mergeWaits'
import { rerunText, type ChecksReruns } from './checksReruns'
import { WAIT_EXPIRY } from './pullRequestWaits'
import type { PullRequestWorkLink } from './pullRequestWatches'
import { git } from '../workspace/git'

const KEY = 'pull-request-writes'
/** Cards kept per host; the oldest settled ones go first. */
const MAX_CARDS = 200

/** Where a pull request lives for one thread: the checkout whose account reads and writes it. */
export interface PullRequestPlace {
  /** What owns the checkout: the thread, or a repository whose own folder is used from elsewhere. */
  taskId: string
  cwd: string
  repoId: string
  repoName: string
  url: string
  number: number
  title: string
  service: ForgeService
  /** Who opened it, where the service says. */
  author: string | null
  /** The account this checkout reads and writes it as. */
  account: string | null
  /** The person's side: their own pull request, or someone else's they review. */
  role: PullRequestRole
}

const NO_REPOSITORY =
  'There is no Git repository here to find pull requests in. Give the pull request’s full link, or name a repository; repository_list lists them.'

const usable = (bindings: RepositoryBinding[]) => bindings.filter(({ folderOnly, notGit }) => !folderOnly && !notGit)

/** The hosting services' repositories a checkout has as remotes. */
const remotesOf = async (cwd: string) => {
  const lines = (await git(cwd, ['remote', '-v']).catch(() => '')).split('\n')
  const urls = await Promise.all(lines.map((line) => withRealServer(line.split(/\s+/)[1] ?? '')))
  return urls.flatMap((url) => parseForgeRemote(url) ?? [])
}

/** The checkout with a remote naming the pull request's repository. */
async function matching(bindings: RepositoryBinding[], url: string): Promise<RepositoryBinding | null> {
  let link: URL
  try {
    link = new URL(url)
  } catch {
    throw new Error('Give a pull request link or its number.')
  }
  const path = decodeURIComponent(link.pathname).toLowerCase()
  for (const binding of bindings) {
    if (
      (await remotesOf(binding.cwd)).some(
        (remote) =>
          link.host.toLowerCase().endsWith(remote.origin.replace(/:\d+$/, '').replace(/^ssh\./, '')) &&
          path.includes(`/${remote.owner.toLowerCase()}/${remote.repo.toLowerCase()}/`),
      )
    )
      return binding
  }
  return null
}

/** How long an identical write counts as a retry of the earlier one rather than something new. */
const RETRY_WINDOW = 30 * 60_000

/** The capability a write needs, so a service that lacks it is refused before anything is sent. */
export function capabilityOf(write: PullRequestWrite): PullRequestCapability[] {
  switch (write.kind) {
    case 'comment':
      return ['comment']
    case 'reply':
    case 'replies':
      return ['reply']
    case 'line-comment':
      return ['line-comment', ...(write.comment.suggestion !== undefined ? (['suggestion'] as const) : [])]
    case 'review':
      return [
        ...(write.verdict === 'comment' ? [] : [VERDICT_CAPABILITY[write.verdict]]),
        ...(write.comments.some((comment) => comment.suggestion !== undefined) ? (['suggestion'] as const) : []),
      ]
    case 'thread-status':
      return [write.status === 'active' ? 'unresolve' : write.status === 'resolved' ? 'resolve' : 'thread-status']
    case 'edit-comment':
      return ['edit-comment']
    case 'delete-comment':
      return ['delete-comment']
    case 'react':
      return ['reactions']
    case 'reviewers':
      return [
        ...(write.add.length ? (['reviewers'] as const) : []),
        ...(write.remove.length ? (['remove-reviewers'] as const) : []),
      ]
    case 'withdraw-review':
      return ['withdraw-review']
    case 'update':
      return [
        ...(write.update.labels ? (['labels'] as const) : []),
        ...(write.update.assignees ? (['assignees'] as const) : []),
        ...(write.update.base !== undefined ? (['base-branch'] as const) : []),
        ...(write.update.milestone !== undefined ? (['milestone'] as const) : []),
      ]
    case 'action':
      // Merge when checks pass works everywhere: Ramu holds the merge where the service will not.
      return write.action.kind === 'draft' ? ['draft'] : []
    case 'rerun-checks':
      return ['rerun-checks']
  }
}

/** The service's refusal for a write it cannot do, in words the agent repeats; null when it can. */
export function unsupportedWrite(service: ForgeService, write: PullRequestWrite): string | null {
  // A suggested change replaces lines of the pull request's own version; the base's lines cannot take one.
  const comments = write.kind === 'line-comment' ? [write.comment] : write.kind === 'review' ? write.comments : []
  if (comments.some((comment) => comment.suggestion !== undefined && comment.side === 'old'))
    return 'A suggested change goes on the new version of a line, not the old one.'
  const missing = capabilityOf(write).find((capability) => !supportsPullRequest(service, capability))
  if (missing) return unsupportedPullRequestText(service, missing)
  if (write.kind === 'react' && !PULL_REQUEST_REACTIONS[service].includes(write.reaction))
    return `${service === 'azure' ? 'Azure DevOps' : service} has no “${write.reaction}” reaction. Use one of: ${PULL_REQUEST_REACTIONS[service].join(', ')}.`
  return null
}

/**
 * Judgments the reviewer's team relies on, and most cannot be undone: these wait for the person in every mode.
 * Everything else posts at once in Full access.
 */
export function isDecision(write: PullRequestWrite): boolean {
  if (write.kind === 'review') return write.verdict !== 'comment'
  if (write.kind === 'withdraw-review') return true
  if (write.kind === 'update') return write.update.base !== undefined
  if (write.kind === 'action') return ['merge', 'auto-merge', 'close'].includes(write.action.kind)
  return false
}

/** Writes the service can take back after they posted, and how. */
const UNDOABLE = new Set<PullRequestWrite['kind']>([
  'comment',
  'reply',
  'line-comment',
  'thread-status',
  'react',
  'reviewers',
])

/** Writes that can change whose turn a review thread is. */
const ANSWERS = new Set<PullRequestWrite['kind']>(['comment', 'reply', 'replies', 'thread-status'])

/** Writes that change what a pull request's rows say: who is asked, what they answered, its title and labels. */
export const CHANGES_ROW: ReadonlySet<PullRequestWrite['kind']> = new Set<PullRequestWrite['kind']>([
  'reviewers',
  'review',
  'withdraw-review',
  'update',
])

/**
 * What only someone at work on their own pull request does, so the thread that did it has it as its work. Plain
 * comments, reactions, edits of comments, and closing or reopening are also made in passing.
 */
export function isAuthorsWork(write: PullRequestWrite): boolean {
  if (write.kind === 'action')
    return ['merge', 'auto-merge', 'ready', 'draft', 'update-branch'].includes(write.action.kind)
  return ['reply', 'replies', 'thread-status', 'update', 'reviewers', 'rerun-checks'].includes(write.kind)
}

/** Sends one write to the service. Returns the id of a posted comment, so Undo can delete it, or a batch's ids. */
export async function performWrite(
  cwd: string,
  url: string,
  write: PullRequestWrite,
): Promise<string | string[] | undefined> {
  switch (write.kind) {
    case 'comment':
      return forge.commentOnPullRequest(cwd, url, write.body)
    case 'reply':
      return forge.replyToThread(cwd, url, write.threadId, write.body)
    case 'replies':
      return forge.replyBatch(cwd, url, write.replies)
    case 'line-comment':
      return forge.lineComment(cwd, url, write.comment)
    case 'review':
      await forge.submitReview(cwd, url, { verdict: write.verdict, body: write.body, comments: write.comments })
      return undefined
    case 'thread-status':
      await forge.setThreadStatus(cwd, url, write.threadId, write.status)
      return undefined
    case 'edit-comment':
      await forge.editComment(cwd, url, write.commentId, write.body)
      return undefined
    case 'delete-comment':
      await forge.deleteComment(cwd, url, write.commentId)
      return undefined
    case 'react':
      await forge.reactToComment(cwd, url, write.commentId, write.reaction, write.remove)
      return undefined
    case 'reviewers':
      if (write.add.length) await forge.requestReviews(cwd, url, write.add)
      if (write.remove.length) await forge.removeReviewers(cwd, url, write.remove)
      return undefined
    case 'withdraw-review':
      await forge.withdrawReview(cwd, url)
      return undefined
    case 'update':
      await forge.updatePullRequest(cwd, url, write.update)
      return undefined
    case 'action':
      await forge.pullRequestAction(cwd, url, write.action)
      return undefined
    case 'rerun-checks':
      // `ChecksReruns` does it: some failed runs can only start again later.
      throw new Error('Re-running checks is unavailable on this host.')
  }
}

/** The write that takes a posted one back. */
export function undoOf(item: PullRequestWriteItem): PullRequestWrite | null {
  const write = item.write
  switch (write.kind) {
    case 'comment':
    case 'reply':
    case 'line-comment':
      return item.postedId ? { kind: 'delete-comment', commentId: item.postedId } : null
    case 'thread-status':
      return { ...write, status: write.status === 'active' ? 'resolved' : 'active' }
    case 'react':
      return { ...write, remove: !write.remove }
    case 'reviewers':
      return { kind: 'reviewers', add: write.remove, remove: write.add }
    default:
      return null
  }
}

/** One line naming a write, for the agent's result and the approval sentence. */
export function describeWrite(write: PullRequestWrite): string {
  switch (write.kind) {
    case 'comment':
      return 'a comment on the pull request'
    case 'reply':
      return 'a reply in a review thread'
    case 'replies':
      return `${write.replies.length} replies in review threads, sent together`
    case 'line-comment':
      return `a comment on ${write.comment.path}:${write.comment.line}`
    case 'review':
      return write.verdict === 'approve'
        ? 'an approval'
        : write.verdict === 'request-changes'
          ? 'a review requesting changes'
          : 'a review'
    case 'thread-status':
      return write.status === 'active' ? 'reopening a thread' : 'resolving a thread'
    case 'edit-comment':
      return 'an edit to a comment'
    case 'delete-comment':
      return 'deleting a comment'
    case 'react':
      return write.remove ? 'removing a reaction' : 'a reaction'
    case 'reviewers':
      return 'a change of reviewers'
    case 'withdraw-review':
      return 'withdrawing the account’s review'
    case 'update':
      return write.update.base !== undefined ? 'changing the base branch' : 'a change to the pull request'
    case 'action':
      return {
        merge:
          write.action.kind === 'merge' && write.action.withoutReview ? 'merging it without a review' : 'merging it',
        'auto-merge': 'merging it once checks pass',
        close: 'closing it',
        reopen: 'reopening it',
        ready: 'marking it ready for review',
        draft: 'turning it back into a draft',
        'update-branch': 'updating its branch',
      }[write.action.kind]
    case 'rerun-checks':
      return 'running failed checks again'
  }
}

/** So an agent never reports a merge Ramu still holds as made. */
const heldNote = (wait: MergeWait) => {
  const who = wait.by === 'service' ? 'The hosting service' : 'Ramu'
  const hold = onHold(wait)
  if (!hold)
    return wait.missingReview
      ? `Not merged yet: only a review is missing. ${mergeNoteText(wait.note)} ${who} merges it once it is given. The person can cancel, or merge without it from the card; do not merge it another way.`
      : `Not merged yet. ${who} merges it once the checks pass and the person can cancel. ${mergeNoteText(wait.note)}`
  const more = [
    hold.worker ? `The thread “${hold.worker.title}” is working on it.` : '',
    hold.reason === 'moved' ? 'The person has to agree to the new commits.' : '',
  ]
  return [
    `Not merged yet: the merge is on hold. ${mergeNoteText(mergeHoldNote(hold))}.`,
    ...more,
    `${who} merges it by itself once that is put right and every required check passes, so never ask for the merge again.`,
  ]
    .filter(Boolean)
    .join(' ')
}

/** What asking to re-run came to, so an agent never reports a re-run that waits or was not needed as started. */
const rerunNote = (rerun: ChecksRerun) =>
  rerun.state === 'waiting'
    ? 'Not re-run yet: a failed run is still going. Ramu re-runs its failed jobs once it ends, so do not wait or ask again; the person can cancel.'
    : rerunText(rerun)

/** What the identity check is told is about to happen. */
const POSTING = 'Posting on this pull request'

/** What to tell an agent about an item instead of that it was posted. */
const itemNote = (item: PullRequestWriteItem): string | undefined =>
  item.merge?.state === 'waiting' ? heldNote(item.merge) : item.rerun ? rerunNote(item.rerun) : undefined

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** How an agent's write went. */
interface Requested {
  state: PullRequestWriteItem['state']
  what: string
  error?: string
  /** What to say instead of "posted", such as while Ramu holds the merge. */
  held?: string
  cardId: string
  role: PullRequestRole
  duplicate?: boolean
  /** What it changed for the thread: the pull request is now linked to it, or linked and followed. */
  work?: PullRequestWorkLink
}

/**
 * What agents ask to post on pull requests. Each write lands in a card in the thread and waits for the person outside
 * Full access, and a posted comment is recorded at once so it is never posted
 * twice. The person's own Post, Undo and Dismiss go through the same calls.
 */
export class PullRequestWrites {
  constructor(
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly changed: () => void,
    /** The identity check before Ramu acts as an account; throws when the account belongs to another identity. */
    private readonly guard: (taskId: string, cwd: string, action: string) => Promise<void>,
  ) {}

  /** Set by the server: merges go through it, so a merge the service will not hold is held by Ramu. */
  merges: MergeWaits | null = null

  /** Set by the server: runs failed checks again, or keeps the ask until their run ends. */
  reruns: ChecksReruns | null = null

  /** A re-run changed: the card items that asked for it say so. */
  rerunChanged(rerun: ChecksRerun): void {
    for (const card of this.list())
      for (const item of card.items)
        if (item.rerun?.id === rerun.id && item.state !== 'dismissed') this.update(card.id, item.id, rerunItem(rerun))
  }

  /** Follows failed re-runs from before Ramu did, so their rows clear too. Older ones than a week are left. */
  followFailedReruns(now = Date.now()): void {
    for (const card of this.list())
      for (const item of card.items) {
        if (item.write.kind !== 'rerun-checks' || item.state !== 'failed' || item.rerun) continue
        if (now - item.at > WAIT_EXPIRY) continue
        try {
          const rerun = this.reruns?.follow({ repoId: card.repoId, ...this.cwdOf(card) }, card.url, item.error ?? '')
          if (rerun) this.update(card.id, item.id, { rerun })
        } catch {
          // The thread or its checkout is gone; nothing to read the checks with.
        }
      }
  }

  /** A held merge changed: the card items that asked for it say so. */
  held(wait: MergeWait): void {
    for (const card of this.list())
      for (const item of card.items) if (item.merge?.id === wait.id) this.update(card.id, item.id, itemFor(wait))
  }

  /** Set by the server: a review went out from a thread, which then follows the author's answers. */
  reviewed: (sessionId: string, cwd: string, repoId: string, url: string, verdict?: ReviewVerdict) => void = () => {}

  /** Set by the server: something was written in the conversations of the person's own pull request. */
  answered: (repoId: string, cwd: string, url: string) => void = () => {}
  /** Told that a pull request was changed in what its rows say, such as who is asked to review it. */
  rowChanged: (cwd: string, url: string) => void = () => {}

  /** Set by the server: a thread did an author's work on a pull request, which is then linked to it. */
  worked: (sessionId: string, cwd: string, repoId: string, url: string) => Promise<PullRequestWorkLink | null> =
    async () => null

  /** Links the thread to the pull request its write went to. Never fails the write, which is already out. */
  private async linkWork(
    {
      sessionId,
      cwd,
      repoId,
      url,
      role,
    }: Pick<PullRequestWriteCard, 'sessionId' | 'repoId' | 'url' | 'role'> & {
      cwd: string
    },
    items: readonly Pick<PullRequestWriteItem, 'write' | 'state'>[],
  ): Promise<PullRequestWorkLink | null> {
    if (role !== 'author' || !items.some((item) => item.state === 'posted' && isAuthorsWork(item.write))) return null
    return this.worked(sessionId, cwd, repoId, url).catch((error: unknown) => {
      console.error('Could not link the pull request to its thread:', error)
      return null
    })
  }

  /** The author's writes threads posted before those linked anything, newest first, one for each pull request. */
  pastWork(): Pick<PullRequestWriteCard, 'sessionId' | 'repoId' | 'url'>[] {
    const done = this.list()
      .filter(
        ({ role, items }) =>
          role === 'author' && items.some((item) => item.state === 'posted' && isAuthorsWork(item.write)),
      )
      .toReversed()
    return [...new Map(done.map((card) => [`${card.sessionId} ${card.url}`, card])).values()]
  }

  /** Writes on their way out, so the same one asked for again meanwhile joins the first. */
  private readonly going = new Map<string, Promise<Requested>>()

  list(): PullRequestWriteCard[] {
    return this.workspace.getAppState<PullRequestWriteCard[]>(KEY, [])
  }

  get(cardId: string): PullRequestWriteCard | null {
    return this.list().find((card) => card.id === cardId) ?? null
  }

  /** A card as it reads now: who works on what holds its merge changes without the merge being looked at. */
  shown(cardId: string): PullRequestWriteCard | null {
    const card = this.get(cardId)
    if (!card) return null
    const items = card.items.map((item) => {
      const now = item.merge?.state === 'waiting' ? this.merges?.current(item.merge.url) : null
      return now && now.id === item.merge?.id ? { ...item, merge: now } : item
    })
    return { ...card, items }
  }

  private save(card: PullRequestWriteCard): PullRequestWriteCard {
    const others = this.list().filter((entry) => entry.id !== card.id)
    this.workspace.setAppState(KEY, [...others, card].slice(-MAX_CARDS))
    this.changed()
    return card
  }

  /**
   * Set by the server: the pull requests linked to a thread, so a tool may leave the pull request out when the thread
   * works on exactly one.
   */
  linked: (taskId: string) => string[] = () => []

  /** Set by the server: which repositories a session may work on, beyond its thread's own. */
  reach: ((session: AgentSessionInfo) => RepositoryReach) | null = null

  /**
   * The checkouts a session's pull request tools work on: its thread's own, or those of the repositories in a
   * project's Context. A repository it names is the thread's checkout of it, else that repository's own folder.
   */
  checkouts(sessionId: string, repository?: string): RepositoryBinding[] {
    const session = this.agents.get(sessionId)
    const own = usable(this.workspace.listBindings(session.taskId)).filter(({ cwd }) => coversPath(session.covers, cwd))
    const reach = this.reach?.(session)
    const name = repository?.trim()
    if (!name) return own.length || !reach ? own : reach.usual.flatMap(({ id }) => this.folders(id))
    const called = (list: RepositoryBinding[]) =>
      list.filter(({ repoId, repoName }) => repoId === name || repoName.toLowerCase() === name.toLowerCase())
    const mine = called(own)
    if (mine.length || !reach) return mine
    const { id } = reach.named(name)
    const found = id === reach.own?.id ? own : this.folders(id)
    const exact = called(found)
    return exact.length ? exact : found
  }

  /** The one checkout a change goes to; says which to name when there are several. */
  checkout(sessionId: string, repository?: string): RepositoryBinding {
    const found = this.checkouts(sessionId, repository)
    if (found.length === 1) return found[0]!
    const choices = found.length ? found : this.checkouts(sessionId)
    throw new Error(
      choices.length
        ? `Pass repository, one of: ${choices.map(({ repoName }) => repoName).join(', ')}.`
        : NO_REPOSITORY,
    )
  }

  private folders(projectId: string): RepositoryBinding[] {
    return usable(this.workspace.listBindings(`${PROJECT_PREFIX}${projectId}`))
  }

  /**
   * The pull request a tool names, one way everywhere: its link, its number (after the repository's name where there
   * are several), or nothing for the one pull request linked to the thread.
   */
  async place(sessionId: string, reference?: string): Promise<PullRequestPlace> {
    const session = this.agents.get(sessionId)
    if (!reference?.trim()) {
      const links = this.linked(session.taskId)
      if (links.length !== 1)
        throw new Error(
          links.length
            ? `This thread has ${links.length} linked pull requests. Name one by its link: ${links.join(', ')}.`
            : 'Name the pull request by its link or number; this thread has none linked.',
        )
      reference = links[0]!
    }
    const wanted = reference.trim()
    const named = /^([^#]+)#(\d{1,9})$/.exec(wanted)
    if (named && !wanted.includes('://')) return this.placeIn([this.checkout(sessionId, named[1])], named[2]!)
    const bindings = this.checkouts(sessionId)
    if (/^#?\d{1,9}$/.test(wanted)) return this.placeIn(bindings, wanted)
    const elsewhere = (await matching(bindings, wanted)) ? null : await this.elsewhere(session, wanted)
    return this.placeIn(elsewhere ? [elsewhere] : bindings, wanted)
  }

  /** The folder of another repository on this host that a link names, when the session may work on it. */
  private async elsewhere(session: AgentSessionInfo, url: string): Promise<RepositoryBinding | null> {
    const reach = this.reach?.(session)
    if (!reach) return null
    let refused: unknown
    for (const { id } of this.workspace.listProjects()) {
      const found = await matching(this.folders(id), url)
      if (!found) continue
      try {
        reach.named(id)
        return found
      } catch (error) {
        // Another identity may have the same repository; the one this session may use wins.
        refused ??= error
      }
    }
    if (refused) throw refused
    return null
  }

  /**
   * The pull request a thread's subject names: its link, or `pr:` with its number, after the repository's name where
   * there are several (`pr:app-165`). Null when the subject is about something else.
   */
  async placeOfSubject(taskId: string, subject: string): Promise<PullRequestPlace | null> {
    const words = subject.trim().replace(/^pr:\s*/i, '')
    const bindings = usable(this.workspace.listBindings(taskId))
    if (/^https?:\/\//i.test(words)) return (await matching(bindings, words)) ? this.placeIn(bindings, words) : null
    const named = /^pr:/i.test(subject.trim()) ? /^(?:(.+?)[-#/ ]+)?#?(\d{1,9})$/.exec(words) : null
    if (!named) return null
    const [, repository, number] = named
    const name = repository?.trim().toLowerCase()
    const chosen: RepositoryBinding[] = []
    for (const binding of bindings)
      if (
        !name ||
        binding.repoName.toLowerCase() === name ||
        (await remotesOf(binding.cwd)).some((r) => r.repo.toLowerCase() === name)
      )
        chosen.push(binding)
    return chosen.length === 1 ? this.placeIn(chosen, number!) : null
  }

  /** A pull request of any of a thread's repositories, by its link or number, for linking it to the thread. */
  placeInThread(taskId: string, reference: string): Promise<PullRequestPlace> {
    return this.placeIn(usable(this.workspace.listBindings(taskId)), reference)
  }

  private async placeIn(bindings: RepositoryBinding[], reference: string): Promise<PullRequestPlace> {
    if (!bindings.length) throw new Error(NO_REPOSITORY)
    const number = /^#?(\d{1,9})$/.exec(reference.trim())
    if (number && bindings.length > 1)
      throw new Error(
        `There are several repositories here (${bindings.map(({ repoName }) => repoName).join(', ')}). Give the pull request’s full link, or its number as ${bindings[0]!.repoName}#${number[1]}.`,
      )
    // Azure DevOps's SSH remotes name the project and repository without the `_git` the link has.
    const only = bindings.length === 1 ? bindings[0]! : null
    const binding = number ? only : ((await matching(bindings, reference.trim())) ?? only)
    if (!binding) throw new Error('That pull request is not in a repository of this thread.')
    const { cwd, repoId, repoName, taskId } = binding
    const list = await forge.listPullRequests(cwd, { includeClosed: true })
    let url = reference.trim()
    if (number) {
      const found = list.pullRequests.find((pr) => pr.number === Number(number[1]))
      if (!found) throw new Error(`No pull request #${number[1]} was found in this repository.`)
      url = found.url
    }
    const service = await forge.serviceOf(cwd)
    const status = await forge.pullRequestStatus(cwd, url)
    const pr = status.pullRequest
    if (!pr) throw new Error('That pull request could not be read with this repository’s account.')
    const summary = list.pullRequests.find((entry) => entry.url === pr.url || entry.number === pr.number)
    const account = list.viewer ?? (await forge.repositoryAccount(cwd).catch(() => null))?.login ?? null
    // GitHub's list is a search, which can lag a just-opened pull request; the direct read names its author too.
    const author = summary?.author ?? pr.author ?? null
    return {
      taskId,
      cwd,
      repoId,
      repoName,
      url: pr.url,
      number: pr.number,
      title: pr.title,
      service,
      author,
      account,
      role: summary?.group === 'mine' ? 'author' : pullRequestRole(author, account),
    }
  }

  /** Puts a write in the thread's card for this turn on this pull request, or in a new one shown in the transcript. */
  private add(sessionId: string, place: PullRequestPlace, item: PullRequestWriteItem): PullRequestWriteCard {
    const turnStart = this.agents
      .eventsOfKinds(sessionId, ['user'])
      .reduce((latest, event) => Math.max(latest, event.at ?? 0), 0)
    const existing = this.list()
      .filter((card) => card.sessionId === sessionId && card.url === place.url && card.createdAt >= turnStart)
      .at(-1)
    if (existing) return this.save({ ...existing, items: [...existing.items, item] })
    const card = this.save({
      id: randomUUID(),
      sessionId,
      repoId: place.repoId,
      url: place.url,
      number: place.number,
      title: place.title,
      service: place.service,
      account: place.account,
      role: place.role,
      items: [item],
      createdAt: Date.now(),
    })
    this.agents.pullRequestWritesShown(sessionId, card.id)
    return card
  }

  /**
   * Something Ramu drafted for the person on a thread's pull request, such as a reminder to reviewers: it lands in
   * the thread's card and waits for Post in every access mode, since nobody asked for it to be sent.
   */
  async propose(sessionId: string, reference: string, write: PullRequestWrite): Promise<string> {
    const place = await this.place(sessionId, reference)
    const refusal = unsupportedWrite(place.service, write) ?? roleRefusal(place.role, write)
    if (refusal) throw new Error(refusal)
    return this.add(sessionId, place, newItem(write)).id
  }

  /** The comment ids Ramu posted on a pull request, from every card, so threads can say which words were Ramu's. */
  postedIds(url: string): string[] {
    return this.list()
      .filter((card) => card.url === url)
      .flatMap((card) =>
        card.items.flatMap((item) =>
          item.state === 'posted' ? [...(item.postedId ? [item.postedId] : []), ...(item.postedIds ?? [])] : [],
        ),
      )
  }

  /** The same write asked for again a moment ago on this pull request by this thread: a retry, never a second post. */
  private earlier(sessionId: string, url: string, write: PullRequestWrite) {
    const same = JSON.stringify(write)
    const since = Date.now() - RETRY_WINDOW
    for (const card of this.list().toReversed()) {
      if (card.sessionId !== sessionId || card.url !== url) continue
      const item = card.items.findLast(
        (entry) =>
          entry.at >= since &&
          ['waiting', 'posted'].includes(entry.state) &&
          // Checks can fail again after a re-run, so only one still waiting is the same ask.
          (entry.write.kind !== 'rerun-checks' || entry.state === 'waiting' || entry.rerun?.state === 'waiting') &&
          JSON.stringify(entry.write) === same,
      )
      if (item) return { card, item }
    }
    return null
  }

  /**
   * The write with its thread and comment ids checked against the pull request: a comment's id stands for the thread it
   * is in, and an id the pull request does not have is refused in words naming where ids come from. A reply this account
   * put on the thread word for word a moment ago is reported instead of posted again.
   */
  private async checked(
    place: PullRequestPlace,
    write: PullRequestWrite,
  ): Promise<{ write: PullRequestWrite; already?: string }> {
    if (write.kind !== 'reply' && write.kind !== 'replies' && write.kind !== 'thread-status') return { write }
    const [threads, conversation] = await Promise.all([
      forge.reviewThreads(place.cwd, place.url),
      forge.pullRequestConversation(place.cwd, place.url).catch(() => []),
    ])
    const find = (id: string): PullRequestThread | { id: string } | null => {
      const thread =
        threads.find((entry) => entry.id === id) ??
        threads.find((entry) => entry.comments.some((comment) => comment.id === id))
      if (thread) return thread
      const comment = conversation.find((entry) => entry.threadId === id || entry.id === id)
      return comment?.threadId ? { id: comment.threadId } : null
    }
    const resolve = (id: string) => {
      const found = find(id)
      if (!found)
        throw new Error(
          `Pull request #${place.number} has no review thread or comment ${id}. Use a threadId or commentId from pull_request_threads.`,
        )
      return found
    }
    const mine = (thread: PullRequestThread | { id: string }, body: string) =>
      'comments' in thread
        ? thread.comments.find(
            (comment) =>
              !!place.account &&
              comment.createdAt >= Date.now() - RETRY_WINDOW &&
              comment.author?.toLowerCase() === place.account.toLowerCase() &&
              comment.body.trim() === body.trim(),
          )?.id
        : undefined
    if (write.kind === 'thread-status') return { write: { ...write, threadId: resolve(write.threadId).id } }
    if (write.kind === 'reply') {
      const thread = resolve(write.threadId)
      const already = mine(thread, write.body)
      return { write: { ...write, threadId: thread.id }, ...(already ? { already } : {}) }
    }
    const replies = write.replies.map((reply) => ({ ...reply, thread: resolve(reply.threadId) }))
    if (new Set(replies.map((reply) => reply.thread.id)).size !== replies.length)
      throw new Error('Two replies go to the same thread. Put them into one reply.')
    const fresh = replies.filter((reply) => !mine(reply.thread, reply.body))
    if (!fresh.length) return { write, already: replies.map((reply) => mine(reply.thread, reply.body)!).join(',') }
    return {
      write: { kind: 'replies', replies: fresh.map((reply) => ({ threadId: reply.thread.id, body: reply.body })) },
    }
  }

  /**
   * An agent's write: refused when the service lacks it or it makes no sense from the person's side, posted at once in
   * Full access unless it is a decision or words to people on someone else's pull request, and otherwise left waiting in
   * the card. The same write asked again soon is the earlier one, never a second post. Never throws for a failed post:
   * the card keeps the error, and so does the result.
   */
  async request(sessionId: string, reference: string | undefined, asked: PullRequestWrite): Promise<Requested> {
    const place = await this.place(sessionId, reference)
    const refusal = unsupportedWrite(place.service, asked) ?? roleRefusal(place.role, asked)
    if (refusal) throw new Error(refusal)
    // Asked again while the first is still on its way out: the same post, never a second one.
    const key = JSON.stringify([sessionId, place.url, asked])
    const going = this.going.get(key)
    if (going) return { ...(await going), duplicate: true }
    const post = this.requestOnce(sessionId, place, asked)
    this.going.set(key, post)
    try {
      return await post
    } finally {
      this.going.delete(key)
    }
  }

  private async requestOnce(sessionId: string, place: PullRequestPlace, asked: PullRequestWrite): Promise<Requested> {
    const retry = this.earlier(sessionId, place.url, asked)
    if (retry?.item.state === 'posted')
      return {
        state: 'posted',
        what: describeWrite(asked),
        cardId: retry.card.id,
        role: place.role,
        duplicate: true,
        held: itemNote(retry.item),
      }
    const { write, already } = retry ? { write: retry.item.write } : await this.checked(place, asked)
    if (already) {
      const ids = already.split(',')
      const card = this.add(sessionId, place, {
        ...newItem(write),
        decision: false,
        state: 'posted',
        ...(ids.length === 1 ? { postedId: ids[0] } : { postedIds: ids }),
      })
      return { state: 'posted', what: describeWrite(write), cardId: card.id, role: place.role, duplicate: true }
    }
    // Full access posts every write at once, decisions and words on someone else's pull request included.
    const atOnce = this.agents.get(sessionId).settings.access === 'full'
    const { card, item, work } = retry
      ? { card: atOnce ? await this.post(retry.card.id, [retry.item.id]) : retry.card, item: retry.item, work: null }
      : await this.settle(sessionId, place, newItem(write), atOnce)
    const after = card.items.find((entry) => entry.id === item.id)!
    return {
      state: after.state,
      what: describeWrite(write),
      ...(atOnce ? { held: itemNote(after) } : {}),
      ...(after.error ? { error: after.error } : {}),
      cardId: card.id,
      role: place.role,
      ...(retry ? { duplicate: true } : {}),
      ...(work ? { work } : {}),
    }
  }

  /**
   * Adds a new write to its card. One that posts at once is posted first and added with how it went, so the card never
   * asks the person for something already decided.
   */
  private async settle(sessionId: string, place: PullRequestPlace, item: PullRequestWriteItem, atOnce: boolean) {
    if (!atOnce) return { card: this.add(sessionId, place, item), item, work: null }
    try {
      await this.guard(place.taskId, place.cwd, POSTING)
    } catch (error) {
      // The account belongs to another identity: the write waits in the card until the person sorts that out.
      this.add(sessionId, place, item)
      throw error
    }
    const { change, answered } = await this.perform({ ...place, sessionId }, item.write)
    const card = this.add(sessionId, place, { ...item, ...change })
    if (answered) this.answered(place.repoId, place.cwd, place.url)
    const work = await this.linkWork({ ...place, sessionId }, [{ ...item, ...change }])
    return { card, item, work }
  }

  private cwdOf(card: PullRequestWriteCard): { cwd: string; taskId: string } {
    const { cwd, taskId } = this.workspace.checkoutOf(this.agents.get(card.sessionId).taskId, card.repoId)
    return { cwd, taskId }
  }

  private update(cardId: string, itemId: string, change: Partial<PullRequestWriteItem>): PullRequestWriteCard {
    const card = this.get(cardId)
    if (!card) throw new Error('This card is gone. Ask the agent again.')
    const next = { ...card, items: card.items.map((item) => (item.id === itemId ? { ...item, ...change } : item)) }
    this.save(next)
    return next
  }

  /**
   * Posts the waiting writes named (all of them when none are), in the order they were asked for. The identity check
   * runs first and posts nothing on a mismatch. Each result is recorded as it lands.
   */
  async post(
    cardId: string,
    itemIds?: string[],
    edits: { itemId: string; body: string }[] = [],
  ): Promise<PullRequestWriteCard> {
    const card = this.get(cardId)
    if (!card) throw new Error('This card is gone. Ask the agent again.')
    const { cwd, taskId } = this.cwdOf(card)
    const chosen = card.items.filter(
      (item) => (item.state === 'waiting' || item.state === 'failed') && (!itemIds || itemIds.includes(item.id)),
    )
    if (!chosen.length) return card
    await this.guard(taskId, cwd, POSTING)
    let latest = card
    let answered = false
    for (const item of chosen) {
      const edit = edits.find((entry) => entry.itemId === item.id)
      const write = edit ? withBody(item.write, edit.body) : item.write
      if (edit) this.update(cardId, item.id, { write })
      const done = await this.perform({ ...card, taskId, cwd }, write)
      latest = this.update(cardId, item.id, done.change)
      answered ||= done.answered
    }
    if (answered) this.answered(card.repoId, cwd, card.url)
    await this.linkWork(
      { ...card, cwd },
      latest.items.filter(({ id }) => chosen.some((item) => item.id === id)),
    )
    return latest
  }

  /** Sends one write and says what its item then shows. A refusal is the item's error, never thrown. */
  private async perform(
    at: Pick<PullRequestWriteCard, 'sessionId' | 'repoId' | 'url' | 'role'> & { taskId: string; cwd: string },
    write: PullRequestWrite,
  ): Promise<{ change: Partial<PullRequestWriteItem>; answered: boolean }> {
    const { taskId, repoId, cwd, url } = at
    try {
      let result: string | string[] | undefined
      if (write.kind === 'action' && this.merges) {
        const wait = await this.merges.act({ taskId, repoId, cwd }, url, write.action, { agent: true })
        if (wait) return { change: { ...itemFor(wait), undoable: false }, answered: false }
      } else if (write.kind === 'rerun-checks' && this.reruns) {
        const place = { taskId, repoId, cwd }
        const asked = await this.reruns.act(place, url)
        const rerun = asked.state === 'failed' ? this.reruns.follow(place, url, '', asked) : asked
        return { change: rerunItem(rerun), answered: false }
      } else result = await performWrite(cwd, url, write)
      if (CHANGES_ROW.has(write.kind)) this.rowChanged(cwd, url)
      const postedId = typeof result === 'string' ? result : undefined
      if (write.kind === 'review' && at.role === 'reviewer')
        this.reviewed(at.sessionId, cwd, repoId, url, write.verdict)
      return {
        change: {
          state: 'posted',
          error: undefined,
          retry: undefined,
          merge: undefined,
          ...(postedId ? { postedId } : {}),
          ...(Array.isArray(result) ? { postedIds: result } : {}),
          undoable:
            UNDOABLE.has(write.kind) &&
            (postedId !== undefined || !['comment', 'reply', 'line-comment'].includes(write.kind)),
        },
        answered: at.role === 'author' && ANSWERS.has(write.kind),
      }
    } catch (error) {
      return {
        change: {
          state: 'failed',
          error: errorText(error),
          retry: error instanceof MergeRefused ? error.retry : undefined,
          merge: undefined,
        },
        answered: false,
      }
    }
  }

  /** Takes a posted write back where the service can. */
  async undo(cardId: string, itemId: string): Promise<PullRequestWriteCard> {
    const card = this.get(cardId)
    const item = card?.items.find((entry) => entry.id === itemId)
    if (!card || !item) throw new Error('This card is gone. Ask the agent again.')
    const reverse = item.state === 'posted' && item.undoable ? undoOf(item) : null
    if (!reverse) throw new Error('This cannot be undone from Ramu. Change it on the pull request’s page.')
    const { cwd, taskId } = this.cwdOf(card)
    await this.guard(taskId, cwd, 'Undoing on this pull request')
    await performWrite(cwd, card.url, reverse)
    if (CHANGES_ROW.has(reverse.kind)) this.rowChanged(cwd, card.url)
    return this.update(cardId, itemId, { state: 'undone', undoable: false })
  }

  /** Drops waiting writes without posting them; the agent sees they were dismissed. */
  async dismiss(cardId: string, itemIds?: string[]): Promise<PullRequestWriteCard> {
    // Dismissing a merge stops Ramu holding it, and clears why it stopped on the pull request's page.
    for (const { id, merge, rerun, state } of this.get(cardId)?.items ?? []) {
      const chosen = itemIds ? itemIds.includes(id) : state === 'failed'
      if (chosen && merge && this.merges?.current(merge.url)?.id === merge.id) await this.merges.stop(merge.url)
      if (chosen && rerun && this.reruns?.current(rerun.url)?.id === rerun.id) this.reruns.cancel(rerun.url)
    }
    const card = this.get(cardId)
    if (!card) throw new Error('This card is gone. Ask the agent again.')
    const next = {
      ...card,
      items: card.items.map((item) =>
        (item.state === 'waiting' || item.state === 'failed') && (!itemIds || itemIds.includes(item.id))
          ? { ...item, state: 'dismissed' as const }
          : item,
      ),
    }
    this.save(next)
    return next
  }
}

/** How a card item shows a merge Ramu holds. Older apps read only the state and the error. */
function itemFor(wait: MergeWait): Partial<PullRequestWriteItem> {
  const stopped = wait.state === 'failed'
  return {
    state: stopped ? 'failed' : wait.state === 'cancelled' ? 'dismissed' : 'posted',
    error: stopped ? mergeNoteText(wait.note) : undefined,
    retry: stopped ? wait.retry : undefined,
    merge: wait,
  }
}

/** How a card item shows a re-run. Older apps read only the state and the error. */
function rerunItem(rerun: ChecksRerun): Partial<PullRequestWriteItem> {
  const stopped = rerun.state === 'failed'
  return {
    state: stopped ? 'failed' : rerun.state === 'cancelled' ? 'dismissed' : 'posted',
    error: stopped ? mergeNoteText(rerun.note) : undefined,
    retry: stopped ? rerun.retry : undefined,
    undoable: false,
    rerun,
  }
}

const newItem = (write: PullRequestWrite): PullRequestWriteItem => ({
  id: randomUUID(),
  write,
  decision: isDecision(write),
  state: 'waiting',
  at: Date.now(),
})

/** A write with the person's edited text, for the writes that carry text. */
function withBody(write: PullRequestWrite, body: string): PullRequestWrite {
  const text = body.trim()
  switch (write.kind) {
    case 'comment':
    case 'reply':
    case 'edit-comment':
      return { ...write, body: text }
    case 'review':
      return { ...write, body: text }
    case 'line-comment':
      return { ...write, comment: { ...write.comment, body: text } satisfies Omit<ReviewCommentDraft, 'id'> }
    default:
      return write
  }
}
