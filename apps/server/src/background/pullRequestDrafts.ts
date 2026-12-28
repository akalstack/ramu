import { randomUUID } from 'node:crypto'
import type {
  PullRequestRole,
  PushRejection,
  ReviewCommentDraft,
  PullRequestDraftBatch,
  ReviewDraftBatch,
  ReviewReplyBatch,
  ReviewReplyDraft,
  PullRequestThread,
  ReviewVerdict,
  SendRepliesInput,
  SendRepliesResult,
} from '@ramu/shared/types'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { outcomeRefusal, REPLY_OUTCOMES, withReplySuggestion } from '@ramu/shared/pullRequestRoles'
import { supportsPullRequest, unsupportedPullRequestText } from '@ramu/shared/pullRequestSupport'
import type { Workspace } from '../workspace/workspace'
import type { AgentService } from '../agent'
import {
  pullRequestStatus,
  replyBatch,
  replyToThread,
  requestReviews,
  resolveThread,
  reviewThreads,
  serviceOf,
  setThreadStatus,
  submitReview,
} from '../workspace/forge'
import { currentBranch, mergeUpstream, push } from '../workspace/git'
import { isNonFastForwardPush, PUSH_REJECTED_TEXT } from '@ramu/shared/pushRejection'
import type { PullRequestPlace } from './pullRequestWrites'

const KEY = 'pull-request-drafts'

/** What the person changed in the drafts card. */
export type DraftEdit =
  | { kind: 'replies'; edits: { threadId: string; outcome: ReviewReplyDraft['outcome']; reply: string }[] }
  | {
      kind: 'review'
      verdict: ReviewVerdict
      body: string
      comments: { id: string; body: string }[]
      replies?: { threadId: string; outcome: ReviewReplyDraft['outcome']; reply: string }[]
    }
const MAX_REPLY = 8_000
const MAX_COMMENTS = 100

/**
 * A revised review's comments: each one given replaces the draft comment with its id, or else the one on the same
 * line, and is added otherwise, so the person's edits to the rest stay.
 */
function mergeComments(
  current: ReviewCommentDraft[],
  given: (Omit<ReviewCommentDraft, 'id'> & { id?: string })[],
  remove: string[],
): ReviewCommentDraft[] {
  const next = current.filter((comment) => !remove.includes(comment.id))
  for (const { id, ...comment } of given) {
    const at = next.findIndex(
      (entry) => (id !== undefined && entry.id === id) || (entry.path === comment.path && entry.line === comment.line),
    )
    if (at >= 0) next[at] = { id: next[at]!.id, ...comment }
    else next.push({ id: randomUUID(), ...comment })
  }
  return next
}

/** Drafted replies with the person's edits, leaving posted ones as they went out. */
function withReplyEdits(
  drafts: ReviewReplyDraft[] | undefined,
  edits: { threadId: string; outcome: ReviewReplyDraft['outcome']; reply: string }[] | undefined,
): ReviewReplyDraft[] | undefined {
  if (!drafts || !edits?.length) return drafts
  return drafts.map((draft) => {
    const edit = edits.find((entry) => entry.threadId === draft.threadId)
    return edit && draft.postedId == null
      ? { ...draft, outcome: edit.outcome, reply: edit.reply.trim().slice(0, MAX_REPLY) }
      : draft
  })
}

/** How a pull request is named in every pull request tool: its link, its number, or nothing for the linked one. */
const pullRequestInput = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .optional()
  .describe(
    'The pull request’s link (enough on its own), its number, or repository#number; leave it out for the one linked to this thread.',
  )

/**
 * What agents draft for pull requests: replies to review threads (as the author on the person's own pull request, or as
 * the reviewer answering the author on someone else's) and reviews of someone else's. Nothing reaches the hosting
 * service until the person sends it.
 */
export class PullRequestDrafts {
  constructor(
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly changed: () => void,
    /** The account a repository's pull requests are read as, so the person's own comments are never "reviewers". */
    private readonly viewer: (repoId: string) => string | null = () => null,
  ) {}

  /** Set by the server: finds a thread's pull request the way every pull request tool names one. */
  locate: (sessionId: string, reference?: string) => Promise<PullRequestPlace> = () =>
    Promise.reject(new Error('Pull requests are unavailable on this host.'))

  /** Set by the server: a review went out from a thread, which then follows the author's answers. */
  reviewed: (sessionId: string, cwd: string, repoId: string, url: string, verdict?: ReviewVerdict) => void = () => {}

  /** Set by the server: replies went out, and these are the threads with them in place. */
  answered: (repoId: string, url: string, threads: PullRequestThread[], author: string) => void = () => {}

  /** People to ask for review again: everyone trusted who commented in the round, except the person and bots. */
  reviewersOf(repoId: string, threads: PullRequestThread[]): string[] {
    const viewer = this.viewer(repoId)?.toLowerCase()
    const names = threads.flatMap((thread) =>
      thread.comments
        .filter(
          (comment) => comment.trusted && !comment.bot && comment.author && comment.author.toLowerCase() !== viewer,
        )
        .map((comment) => comment.author!),
    )
    return [...new Set(names)]
  }

  /** The thread's open round for a pull request, started from the service's open threads when there is none yet. */
  /** The author's open round for a pull request, started from the service's open threads when there is none yet. */
  private async repliesFor(sessionId: string, place: PullRequestPlace): Promise<ReviewReplyBatch> {
    const batch = this.get(place.url)
    if (batch?.kind === 'replies' && batch.sessionId === sessionId) return batch
    const status = await pullRequestStatus(place.cwd, place.url)
    const threads = (await reviewThreads(place.cwd, place.url)).filter((thread) => !thread.resolved)
    return this.authorRound({
      url: place.url,
      number: place.number,
      repoId: place.repoId,
      branch: status.pullRequest?.headBranch ?? '',
      sessionId,
      threads,
      reviewers: this.reviewersOf(place.repoId, threads),
    })
  }

  private reviewFor(sessionId: string, place: PullRequestPlace): ReviewDraftBatch {
    const batch = this.get(place.url)
    if (batch?.kind === 'review' && batch.sessionId === sessionId) return batch
    return this.beginReview({ url: place.url, number: place.number, repoId: place.repoId, sessionId })
  }

  /** The comment ids posted from reply rounds still kept, so threads can say which words were Ramu's. */
  postedIds(url: string): string[] {
    const batch = this.get(url)
    return batch?.kind === 'replies' ? batch.drafts.flatMap((draft) => (draft.postedId ? [draft.postedId] : [])) : []
  }

  list(): PullRequestDraftBatch[] {
    return this.workspace.getAppState<PullRequestDraftBatch[]>(KEY, [])
  }

  get(url: string): PullRequestDraftBatch | null {
    return this.list().find((batch) => batch.url === url) ?? null
  }

  private save(batches: PullRequestDraftBatch[]): void {
    this.workspace.setAppState(KEY, batches)
    this.changed()
  }

  private upsert(batch: PullRequestDraftBatch): void {
    this.save([...this.list().filter((entry) => entry.id !== batch.id && entry.url !== batch.url), batch])
  }

  discard(batchId: string): void {
    this.save(this.list().filter((batch) => batch.id !== batchId))
  }

  /**
   * The person's edits in the card, kept on the host so they survive the agent revising other drafts and so the agent
   * sees them when asked to change a reply.
   */
  edit(batchId: string, change: DraftEdit): void {
    const batch = this.list().find((entry) => entry.id === batchId)
    if (!batch) throw new Error('These drafts were already sent or replaced. Refresh and try again.')
    if (change.kind === 'replies' && batch.kind === 'replies')
      this.upsert({
        ...batch,
        drafts: batch.drafts.map((draft) => {
          const edit = change.edits.find((entry) => entry.threadId === draft.threadId)
          return edit && !draft.postedId
            ? { ...draft, outcome: edit.outcome, reply: edit.reply.trim().slice(0, MAX_REPLY) }
            : draft
        }),
      })
    else if (change.kind === 'review' && batch.kind === 'review')
      this.upsert({
        ...batch,
        verdict: change.verdict,
        body: change.body.trim(),
        comments: batch.comments
          .filter((comment) => change.comments.some((entry) => entry.id === comment.id))
          .map((comment) => ({ ...comment, body: change.comments.find((entry) => entry.id === comment.id)!.body })),
        replies: withReplyEdits(batch.replies, change.replies),
      })
    else throw new Error('These drafts changed kind. Refresh and try again.')
  }

  /** Starts a round: the threads handed to the agent, so the card can show each comment beside its draft. */
  begin(input: {
    url: string
    number: number
    repoId: string
    branch: string
    sessionId: string
    role: PullRequestRole
    threads: PullRequestThread[]
    reviewers: string[]
  }): PullRequestDraftBatch {
    return input.role === 'reviewer' ? this.reviewRound(input) : this.authorRound(input)
  }

  private authorRound(input: {
    url: string
    number: number
    repoId: string
    branch: string
    sessionId: string
    threads: PullRequestThread[]
    reviewers: string[]
  }): ReviewReplyBatch {
    const previous = this.get(input.url)
    // A new round keeps drafts the person has not sent yet for threads that are still in it.
    const kept =
      previous?.kind === 'replies' && (previous.role ?? 'author') === 'author'
        ? previous.drafts.filter(
            (draft) => !draft.postedId && input.threads.some((thread) => thread.id === draft.threadId),
          )
        : []
    const batch: ReviewReplyBatch = {
      kind: 'replies',
      id: previous?.kind === 'replies' ? previous.id : randomUUID(),
      createdAt: Date.now(),
      ...input,
      role: 'author',
      threads: [
        ...input.threads,
        ...(previous?.kind === 'replies'
          ? previous.threads.filter(
              (thread) =>
                kept.some((draft) => draft.threadId === thread.id) && !input.threads.some((t) => t.id === thread.id),
            )
          : []),
      ],
      drafts: kept,
    }
    this.upsert(batch)
    return batch
  }

  /**
   * A reviewer's round, after the author answered or pushed: its threads go into the review drafted for the pull request
   * (the one not posted yet, or a new one), which then carries both the answers to them and the verdict.
   */
  private reviewRound(input: {
    url: string
    number: number
    repoId: string
    sessionId: string
    threads: PullRequestThread[]
  }): ReviewDraftBatch {
    const review = this.beginReview({
      url: input.url,
      number: input.number,
      repoId: input.repoId,
      sessionId: input.sessionId,
    })
    const next: ReviewDraftBatch = {
      ...review,
      threads: [
        ...input.threads,
        ...(review.threads ?? []).filter((thread) => !input.threads.some((entry) => entry.id === thread.id)),
      ],
      replies: (review.replies ?? []).filter((draft) => draft.postedId == null),
    }
    this.upsert(next)
    return next
  }

  /** The tools a thread's lead uses to record its drafts; registered with the pull request watch tools. */
  register(server: McpServer, sessionId: string): void {
    const result = async (work: () => unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
      } catch (e) {
        return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
      }
    }
    server.registerTool(
      'review_drafts',
      {
        description:
          'Read what is drafted for a pull request in this thread, as the author’s replies or as a review: each review thread with its comments and the current reply and outcome, or the review’s verdict, body and comments, including edits the person made. Use it before revising drafts when the person asks for changes.',
        inputSchema: { pullRequest: pullRequestInput },
      },
      ({ pullRequest }) =>
        result(async () => {
          const place = await this.locate(sessionId, pullRequest)
          const batch = this.get(place.url)
          if (!batch || batch.sessionId !== sessionId) return { drafted: false, role: place.role }
          const where = (thread: PullRequestThread) =>
            thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : 'conversation'
          if (batch.kind === 'review')
            return {
              drafted: true,
              kind: 'review',
              verdict: batch.verdict,
              body: batch.body,
              comments: batch.comments,
              replies: (batch.replies ?? []).map((draft) => {
                const thread = batch.threads?.find((entry) => entry.id === draft.threadId)
                return { ...draft, where: thread ? where(thread) : null }
              }),
            }
          return {
            drafted: true,
            kind: 'replies',
            role: batch.role ?? 'author',
            outcomes: REPLY_OUTCOMES[batch.role ?? 'author'],
            threads: batch.threads.map((thread) => ({
              threadId: thread.id,
              where: where(thread),
              comments: thread.comments.map(
                (comment) => `${comment.author ?? 'someone'}: ${comment.body.slice(0, 2_000)}`,
              ),
              draft: batch.drafts.find((draft) => draft.threadId === thread.id) ?? null,
            })),
          }
        }),
    )
    server.registerTool(
      'review_reply',
      {
        description:
          'Record your answer to one review thread of a pull request, for the person to check and send; never post or push replies yourself. It works from both sides. On the person’s own pull request, answering its reviewers as the author: fixed (you committed the change; give the commit), no-change (explain why the code stays), question (ask the reviewer one specific question). On someone else’s pull request, as its reviewer, on any thread already there: resolved (their reply or new commits address it; the thread is resolved, and reply may thank them or be empty), follow-up (not addressed yet; say what is still missing, and a resolved thread is reopened), question. A reviewer’s answers are part of the review drafted with draft_review and are posted in their own threads with it, so a point already raised is answered there, never repeated as a new comment. skipped posts nothing on either side. suggestion adds a suggested change for the thread’s line. Calling it again for the same thread replaces the draft, which is how to revise one when the person asks. The result names the side and its outcomes.',
        inputSchema: {
          pullRequest: pullRequestInput,
          threadId: z.string().min(1).max(300).describe('A threadId or commentId from pull_request_threads.'),
          outcome: z.enum(['fixed', 'no-change', 'question', 'skipped', 'resolved', 'follow-up']),
          reply: z.string().max(MAX_REPLY),
          suggestion: z.string().max(MAX_REPLY).optional(),
          commit: z
            .string()
            .regex(/^[0-9a-f]{7,40}$/i)
            .optional(),
        },
      },
      ({ pullRequest, threadId, outcome, reply, suggestion, commit }) =>
        result(async () => {
          const place = await this.locate(sessionId, pullRequest)
          const refusal = outcomeRefusal(place.role, outcome)
          if (refusal) throw new Error(refusal)
          if (suggestion !== undefined && !supportsPullRequest(place.service, 'suggestion'))
            throw new Error(unsupportedPullRequestText(place.service, 'suggestion'))
          const text = withReplySuggestion(place.service, reply.trim(), suggestion)
          if (!['skipped', 'resolved'].includes(outcome) && !text.trim())
            throw new Error('Write the reply the other side will read.')
          const draft: ReviewReplyDraft = {
            threadId,
            outcome,
            reply: text.trim(),
            commit: place.role === 'author' ? (commit ?? null) : null,
          }
          const find = (threads: PullRequestThread[]) =>
            threads.find((entry) => entry.id === threadId) ??
            threads.find((entry) => entry.comments.some((comment) => comment.id === threadId))
          // A reviewer's answers go with their review, on any thread already on the pull request, so one review both
          // settles earlier threads and adds what is new.
          if (place.role === 'reviewer') {
            const review = this.reviewFor(sessionId, place)
            const thread = find(review.threads ?? []) ?? find(await reviewThreads(place.cwd, place.url))
            if (!thread)
              throw new Error(
                'That review thread was not found. Use a threadId or commentId from pull_request_threads.',
              )
            this.upsert(
              this.carded(sessionId, {
                ...review,
                threads: [...(review.threads ?? []).filter((entry) => entry.id !== thread.id), thread],
                replies: [
                  ...(review.replies ?? []).filter((entry) => entry.threadId !== thread.id),
                  { ...draft, threadId: thread.id },
                ],
              }),
            )
            return { recorded: true, role: place.role, postedWith: 'the review drafted with draft_review' }
          }
          const batch = await this.repliesFor(sessionId, place)
          const thread = find(batch.threads)
          if (!thread)
            throw new Error(
              'That review thread is not part of this round. Use a threadId from the feedback or from pull_request_threads.',
            )
          this.upsert(
            this.carded(sessionId, {
              ...batch,
              drafts: [
                ...batch.drafts.filter((entry) => entry.threadId !== thread.id),
                { ...draft, threadId: thread.id },
              ],
            }),
          )
          const left = batch.threads.filter(
            (entry) => entry.id !== thread.id && !batch.drafts.some((other) => other.threadId === entry.id),
          ).length
          return { recorded: true, role: place.role, threadsLeft: left }
        }),
    )
    server.registerTool(
      'draft_review',
      {
        description:
          "Record or revise your review of a pull request you were asked to review. The draft is kept, with the person's edits, until they post it, so a later call or a later review thread builds on it: read it first with review_drafts. verdict (comment, approve or request-changes) and body (a short summary, posted to the author: about the change only, never about your own checkout or checks you could not run) replace the draft's when given. Each of comments (path relative to the repository, line number in the changed file of the new version, body, and optionally startLine for a range, side old for the base's version, and suggestion for a suggested change) updates the draft comment with the same id, or else the one on the same path and line, and is added otherwise; comments not listed stay. remove takes the ids of comments to delete. pullRequest names it by link or number, and may be left out in a thread started to review one pull request. It is for someone else's pull request: on the person's own one, answer reviewers with review_reply. Points already raised in a thread on the pull request are answered in that thread with review_reply, which goes out with this review; comments here are for new points only. After the author answers your review, update the verdict here: approve once every thread you started is fixed, or answered with a reason that holds, and nothing new blocks. Ramu shows the draft to the person, who edits and posts it; never post reviews yourself.",
        inputSchema: {
          pullRequest: pullRequestInput,
          verdict: z.enum(['comment', 'approve', 'request-changes']).optional(),
          body: z.string().max(20_000).optional(),
          /** What models often call the body; read the same way so a review is not refused for its name. */
          summary: z.string().max(20_000).optional(),
          comments: z
            .array(
              z.object({
                id: z.string().max(100).optional(),
                path: z.string().min(1).max(1000),
                line: z.number().int().positive(),
                startLine: z.number().int().positive().optional(),
                side: z.enum(['new', 'old']).optional(),
                body: z.string().min(1).max(MAX_REPLY),
                suggestion: z.string().max(MAX_REPLY).optional(),
              }),
            )
            .max(60)
            .default([]),
          remove: z.array(z.string().max(100)).max(100).default([]),
        },
      },
      ({ pullRequest, verdict, body, summary, comments, remove }) =>
        result(async () => {
          const place = await this.locate(sessionId, pullRequest ?? this.reviewOf(sessionId)?.url)
          if (place.role === 'author')
            throw new Error(
              'This is your own pull request: you cannot review it. Answer its reviewers with review_reply instead.',
            )
          if ((comments ?? []).some((comment) => comment.suggestion !== undefined)) {
            if (!supportsPullRequest(place.service, 'suggestion'))
              throw new Error(unsupportedPullRequestText(place.service, 'suggestion'))
            if ((comments ?? []).some((comment) => comment.suggestion !== undefined && comment.side === 'old'))
              throw new Error('A suggested change goes on the new version of a line, not the old one.')
          }
          const batch = this.reviewFor(sessionId, place)
          const merged = mergeComments(batch.comments, comments ?? [], remove ?? [])
          if (merged.length > MAX_COMMENTS)
            throw new Error(`A review holds at most ${MAX_COMMENTS} comments. Remove some before adding more.`)
          const text = body ?? summary
          const next: ReviewDraftBatch = {
            ...batch,
            verdict: (verdict as ReviewVerdict | undefined) ?? batch.verdict,
            body: text === undefined ? batch.body : text.trim(),
            comments: merged,
          }
          this.upsert(this.carded(sessionId, next))
          return { recorded: true, comments: merged.map(({ id, path, line }) => ({ id, path, line })) }
        }),
    )
  }

  /** The review this thread was started for, so a draft that leaves out its url still lands on it. */
  private reviewOf(sessionId: string): ReviewDraftBatch | null {
    const taskId = this.agents.get(sessionId).taskId
    const own = this.list().filter(
      (batch): batch is ReviewDraftBatch =>
        batch.kind === 'review' &&
        (batch.sessionId === sessionId || this.agents.list(taskId).some((entry) => entry.id === batch.sessionId)),
    )
    return own.length === 1 ? own[0]! : null
  }

  /**
   * The thread's card that opens the pull request, where the person checks and sends what the agent drafted: shown once
   * in each thread that drafts it, however often the drafts are revised.
   */
  private carded<T extends PullRequestDraftBatch>(sessionId: string, batch: T): T {
    if (batch.cardedIn === sessionId) return batch
    this.agents.reviewDrafted(sessionId, {
      url: batch.url,
      number: batch.number,
      repoId: batch.repoId,
      drafts: batch.kind,
    })
    return { ...batch, cardedIn: sessionId }
  }

  /** Starts a review round for someone else's pull request. */
  beginReview(input: { url: string; number: number; repoId: string; sessionId: string }): ReviewDraftBatch {
    // A review drafted earlier and not posted yet, with the person's edits, is what the new thread builds on.
    const earlier = this.get(input.url)
    if (earlier?.kind === 'review') {
      const moved = { ...earlier, ...input }
      this.upsert(moved)
      return moved
    }
    // A reviewer's answers drafted before reviews carried them, still unsent, become the review's.
    const answers = earlier?.kind === 'replies' && earlier.role === 'reviewer' ? earlier : null
    const batch: ReviewDraftBatch = {
      kind: 'review',
      id: randomUUID(),
      createdAt: Date.now(),
      verdict: 'comment',
      body: '',
      comments: [],
      ...(answers
        ? { threads: answers.threads, replies: answers.drafts.filter((draft) => draft.postedId == null) }
        : {}),
      ...input,
    }
    this.upsert(batch)
    return batch
  }

  private cwdOf(batch: PullRequestDraftBatch): string {
    const session = this.agents.get(batch.sessionId)
    return this.workspace.checkoutOf(session.taskId, batch.repoId).cwd
  }

  /**
   * Sends a round. As the author: pushes (when asked), then posts each checked reply, resolves what was fixed and asks
   * for review again. As the reviewer: nothing is pushed; replies go out, threads the author addressed are resolved and
   * ones still open are reopened. Replies go together as one review where the service can, so people are told once. A
   * failed push posts nothing. Each posted reply is recorded at once, and a reply already on the thread is never posted
   * again.
   */
  async sendReplies(batchId: string, input: SendRepliesInput): Promise<SendRepliesResult & { postedIds: string[] }> {
    const found = this.list().find((entry) => entry.id === batchId)
    if (found?.kind !== 'replies')
      throw new Error('These replies were already sent or replaced. Refresh and try again.')
    const role = found.role ?? 'author'
    let batch: ReviewReplyBatch = {
      ...found,
      drafts: found.drafts.map((draft) => {
        const edit = input.edits.find((entry) => entry.threadId === draft.threadId)
        return edit ? { ...draft, outcome: edit.outcome, reply: edit.reply.trim().slice(0, MAX_REPLY) } : draft
      }),
    }
    const wrong = batch.drafts.find((draft) => outcomeRefusal(role, draft.outcome))
    if (wrong) throw new Error(outcomeRefusal(role, wrong.outcome)!)
    const cwd = this.cwdOf(batch)
    if (role === 'author' && (await currentBranch(cwd)) !== batch.branch)
      throw new Error(`Switch back to ${batch.branch} first. Nothing was pushed or posted.`)
    const status = await pullRequestStatus(cwd, batch.url)
    if (status.pullRequest?.state !== 'open')
      throw new Error('This pull request is no longer open. Nothing was posted.')
    let pushed = false
    if (input.push && role === 'author') {
      const rejected = await this.pushOrExplain(cwd, batch.branch, input.updateFirst === true)
      if (rejected)
        return {
          pushed: false,
          posted: 0,
          failed: [{ threadId: '', error: rejected.text }],
          pushRejected: rejected.rejection,
          postedIds: [],
        }
      pushed = true
    }
    const record = (threadId: string, change: Partial<ReviewReplyDraft>) => {
      batch = {
        ...batch,
        drafts: batch.drafts.map((draft) => (draft.threadId === threadId ? { ...draft, ...change } : draft)),
      }
      this.upsert(batch)
    }
    const due = batch.drafts.filter((draft) => draft.outcome !== 'skipped' && draft.postedId == null)
    // The author's replies are posted as whoever opened the pull request.
    const account = (role === 'author' ? status.pullRequest.author : null) ?? this.viewer(batch.repoId)
    const { posted, failed, postedIds, threads } = await this.postReplies(
      cwd,
      batch.url,
      due,
      found.createdAt,
      input.resolveFixed,
      record,
      account,
    )
    if (role === 'author' && account) this.answered(batch.repoId, batch.url, threads, account)
    // Replies still waiting for the person keep the round open: review is asked for again once they are sent.
    const waiting = batch.drafts.some(
      (draft) => draft.outcome !== 'skipped' && draft.postedId == null && (draft.reply || draft.outcome === 'resolved'),
    )
    if (role === 'author' && input.requestReview && batch.reviewers.length && !failed.length && !waiting)
      await requestReviews(cwd, batch.url, batch.reviewers).catch((error) =>
        failed.push({ threadId: '', error: error instanceof Error ? error.message : String(error) }),
      )
    if (!failed.length && !waiting) this.discard(batch.id)
    return { pushed, posted, failed, postedIds }
  }

  /**
   * Pushes; a rejection because the remote branch moved comes back as an explanation instead of an error, so the card
   * can offer a way on. With `updateFirst` the remote's commits are merged in and the push is tried once more; a
   * conflicting merge is aborted, leaving the checkout as it was. Nothing is ever forced.
   */
  private async pushOrExplain(
    cwd: string,
    branch: string,
    updateFirst: boolean,
  ): Promise<{ text: string; rejection: PushRejection } | null> {
    const explain = (reason: PushRejection['reason'], details: string) => ({
      text: PUSH_REJECTED_TEXT[reason],
      rejection: { reason, details },
    })
    try {
      await push(cwd, branch)
      return null
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error)
      if (!isNonFastForwardPush(details)) throw error
      if (!updateFirst) return explain('behind', details)
    }
    const { conflicts } = await mergeUpstream(cwd)
    if (conflicts) return explain('conflicts', 'The merge of the remote branch conflicted and was aborted.')
    try {
      await push(cwd, branch)
      return null
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error)
      if (!isNonFastForwardPush(details)) throw error
      return explain('behind', details)
    }
  }

  /**
   * Posts drafted replies in their threads and settles them: as one review where the service has pending reviews, so
   * people are told once, and each on its own elsewhere. Each posted reply is recorded at once, and a reply already on
   * the thread (since `since`) is never posted again. Settled threads are resolved when `resolve` is set, and a
   * follow-up reopens a resolved one; a thread whose reply failed stays as it was.
   */
  private async postReplies(
    cwd: string,
    url: string,
    due: ReviewReplyDraft[],
    since: number,
    resolve: boolean,
    record: (threadId: string, change: Partial<ReviewReplyDraft>) => void,
    /** Who the replies are posted as, for the threads this returns. */
    account: string | null = null,
  ): Promise<{
    posted: number
    failed: SendRepliesResult['failed']
    postedIds: string[]
    /** The threads as the replies left them. */
    threads: PullRequestThread[]
  }> {
    const threads = await reviewThreads(cwd, url)
    const failed: SendRepliesResult['failed'] = []
    const postedIds: string[] = []
    const sentIds = new Map<string, string>()
    let posted = 0
    const bodyOf = (draft: ReviewReplyDraft) =>
      draft.outcome === 'fixed' && draft.commit ? `${draft.reply}\n\nFixed in ${draft.commit}.` : draft.reply
    const outgoing: { draft: ReviewReplyDraft; body: string }[] = []
    for (const draft of due) {
      const body = bodyOf(draft)
      const thread = threads.find((entry) => entry.id === draft.threadId)
      const already = body
        ? thread?.comments.find((comment) => comment.createdAt >= since && comment.body === body)
        : undefined
      if (already) {
        record(draft.threadId, { postedId: already.id, error: null })
        posted++
      } else if (body) outgoing.push({ draft, body })
    }
    if (outgoing.length > 1 && (await serviceOf(cwd)) === 'github') {
      try {
        const ids = await replyBatch(
          cwd,
          url,
          outgoing.map(({ draft, body }) => ({ threadId: draft.threadId, body })),
        )
        outgoing.forEach(({ draft }, index) => {
          record(draft.threadId, { postedId: ids[index]!, error: null })
          postedIds.push(ids[index]!)
          sentIds.set(draft.threadId, ids[index]!)
          posted++
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        for (const { draft } of outgoing) {
          record(draft.threadId, { error: message })
          failed.push({ threadId: draft.threadId, error: message })
        }
      }
    } else
      for (const { draft, body } of outgoing) {
        try {
          const id = await replyToThread(cwd, url, draft.threadId, body)
          record(draft.threadId, { postedId: id, error: null })
          postedIds.push(id)
          sentIds.set(draft.threadId, id)
          posted++
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          record(draft.threadId, { error: message })
          failed.push({ threadId: draft.threadId, error: message })
        }
      }
    let after = threads
    const settled = (threadId: string, change: (thread: PullRequestThread) => PullRequestThread) => {
      after = after.map((thread) => (thread.id === threadId ? change(thread) : thread))
    }
    // Never behind the comments they answer, however this computer's clock compares with the service's.
    const sentAt = Math.max(Date.now(), ...threads.flatMap((thread) => thread.comments.map((c) => c.createdAt + 1)))
    for (const { draft, body } of outgoing) {
      const id = sentIds.get(draft.threadId)
      if (id === undefined) continue
      const reply = { id, author: account, bot: false, trusted: true, body, createdAt: sentAt }
      settled(draft.threadId, (thread) => ({ ...thread, comments: [...thread.comments, reply] }))
    }
    // Anything the author writes answers the comments that have no thread of their own.
    if (sentIds.size)
      after = after.map((thread) => (thread.answeredAt === undefined ? thread : { ...thread, answeredAt: sentAt }))
    for (const draft of due) {
      if (failed.some((entry) => entry.threadId === draft.threadId)) continue
      const thread = threads.find((entry) => entry.id === draft.threadId)
      if (!thread?.resolvable) continue
      const settle = draft.outcome === 'fixed' || draft.outcome === 'resolved'
      if (settle && resolve && !thread.resolved)
        await resolveThread(cwd, url, draft.threadId).then(
          () => settled(draft.threadId, (entry) => ({ ...entry, resolved: true })),
          () => {},
        )
      if (draft.outcome === 'follow-up' && thread.resolved)
        await setThreadStatus(cwd, url, draft.threadId, 'active').catch(() => {})
    }
    // A thread settled with no words counts as handled (an empty id), so the round can close.
    for (const draft of due)
      if (!draft.reply && draft.outcome === 'resolved' && !failed.some((entry) => entry.threadId === draft.threadId))
        record(draft.threadId, { postedId: '', error: null })
    return { posted, failed, postedIds, threads: after }
  }

  /**
   * Posts a drafted review: first its answers to threads already on the pull request, each in its own thread (settled
   * ones resolved when `resolve` is set, follow-ups reopening resolved ones), then the review itself. When an answer
   * fails, the review waits, with the error beside that answer, so it is not posted without it. The thread that drafted
   * it then follows the author's answers.
   */
  async sendReview(
    batchId: string,
    review: {
      verdict: ReviewVerdict
      body: string
      comments: Omit<ReviewCommentDraft, 'id'>[]
      replies?: { threadId: string; outcome: ReviewReplyDraft['outcome']; reply: string }[]
      resolve?: boolean
    },
  ): Promise<void> {
    const found = this.list().find((entry) => entry.id === batchId)
    if (found?.kind !== 'review') throw new Error('This review was already posted or replaced. Refresh and try again.')
    let batch: ReviewDraftBatch = { ...found, replies: withReplyEdits(found.replies, review.replies) }
    const wrong = (batch.replies ?? []).find((draft) => outcomeRefusal('reviewer', draft.outcome))
    if (wrong) throw new Error(outcomeRefusal('reviewer', wrong.outcome)!)
    const cwd = this.cwdOf(batch)
    const due = (batch.replies ?? []).filter((draft) => draft.outcome !== 'skipped' && draft.postedId == null)
    if (due.length) {
      const status = await pullRequestStatus(cwd, batch.url)
      if (status.pullRequest?.state !== 'open')
        throw new Error('This pull request is no longer open. Nothing was posted.')
      const { failed } = await this.postReplies(
        cwd,
        batch.url,
        due,
        batch.createdAt,
        review.resolve ?? true,
        (threadId, change) => {
          batch = {
            ...batch,
            replies: (batch.replies ?? []).map((draft) =>
              draft.threadId === threadId ? { ...draft, ...change } : draft,
            ),
          }
          this.upsert(batch)
        },
      )
      if (failed.length)
        throw new Error(
          `${failed.map((entry) => entry.error).join('\n')}\nThe review was not posted; the answers that went out stay posted.`,
        )
    }
    const body = review.body.trim()
    if (body || review.comments.length || review.verdict !== 'comment')
      await submitReview(cwd, batch.url, {
        verdict: review.verdict,
        body,
        comments: review.comments.map((comment) => ({ ...comment, id: randomUUID() })),
      })
    this.discard(batch.id)
    this.reviewed(batch.sessionId, cwd, batch.repoId, batch.url, review.verdict)
  }

  /** Batches whose thread is gone go with it. */
  prune(): void {
    const kept = this.list().filter((batch) => {
      try {
        this.agents.get(batch.sessionId)
        return true
      } catch {
        return false
      }
    })
    if (kept.length !== this.list().length) this.save(kept)
  }
}
