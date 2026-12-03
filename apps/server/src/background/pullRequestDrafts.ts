import { randomUUID } from 'node:crypto'
import type {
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
import { coversPath } from '../agent/covers'
import type { Workspace } from '../workspace/workspace'
import type { AgentService } from '../agent'
import {
  deleteComment,
  pullRequestStatus,
  replyToThread,
  requestReviews,
  resolveThread,
  reviewThreads,
  submitReview,
} from '../workspace/forge'
import { currentBranch, push } from '../workspace/git'

const KEY = 'pull-request-drafts'

/** What the person changed in the drafts card. */
export type DraftEdit =
  | { kind: 'replies'; edits: { threadId: string; outcome: ReviewReplyDraft['outcome']; reply: string }[] }
  | { kind: 'review'; verdict: ReviewVerdict; body: string; comments: { id: string; body: string }[] }
const MAX_REPLY = 8_000
const MAX_COMMENTS = 100

/**
 * A revised review's comments: each one given replaces the draft comment with its id, or else the one on the same
 * line, and is added otherwise, so the person's edits to the rest stay.
 */
function mergeComments(
  current: ReviewCommentDraft[],
  given: { id?: string; path: string; line: number; body: string }[],
  remove: string[],
): ReviewCommentDraft[] {
  const next = current.filter((comment) => !remove.includes(comment.id))
  for (const { id, path, line, body } of given) {
    const at = next.findIndex(
      (comment) => (id !== undefined && comment.id === id) || (comment.path === path && comment.line === line),
    )
    if (at >= 0) next[at] = { ...next[at]!, path, line, body }
    else next.push({ id: randomUUID(), path, line, body })
  }
  return next
}

/**
 * What agents draft for pull requests: replies to review threads on the person's own pull request, and reviews of
 * someone else's. Nothing reaches the hosting service until the person sends it.
 */
export class PullRequestDrafts {
  constructor(
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly changed: () => void,
    /** The account a repository's pull requests are read as, so the person's own comments are never "reviewers". */
    private readonly viewer: (repoId: string) => string | null = () => null,
  ) {}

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

  /** The session's checkout of `url`, found among its repositories. */
  private async checkoutOf(sessionId: string, url: string) {
    const session = this.agents.get(sessionId)
    for (const binding of this.workspace.listBindings(session.taskId)) {
      if (binding.folderOnly || binding.notGit || !coversPath(session.covers, binding.cwd)) continue
      const status = await pullRequestStatus(binding.cwd, url).catch(() => null)
      if (status?.pullRequest?.url === url) return { binding, pr: status.pullRequest }
    }
    throw new Error('Check out the branch of that pull request in this thread first.')
  }

  /** The thread's open round for `url`, started from the service's open threads when there is none yet. */
  private async repliesFor(sessionId: string, url: string): Promise<ReviewReplyBatch> {
    const batch = this.get(url)
    if (batch?.kind === 'replies' && batch.sessionId === sessionId) return batch
    const { binding, pr } = await this.checkoutOf(sessionId, url)
    const threads = (await reviewThreads(binding.cwd, url)).filter((thread) => !thread.resolved)
    return this.begin({
      url,
      number: pr.number,
      repoId: binding.repoId,
      branch: pr.headBranch,
      sessionId,
      threads,
      reviewers: this.reviewersOf(binding.repoId, threads),
    })
  }

  private async reviewFor(sessionId: string, url: string): Promise<ReviewDraftBatch> {
    const batch = this.get(url)
    if (batch?.kind === 'review' && batch.sessionId === sessionId) return batch
    const { binding, pr } = await this.checkoutOf(sessionId, url)
    return this.beginReview({ url, number: pr.number, repoId: binding.repoId, sessionId })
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
    threads: PullRequestThread[]
    reviewers: string[]
  }): ReviewReplyBatch {
    const previous = this.get(input.url)
    // A new round keeps drafts the person has not sent yet for threads that are still in it.
    const kept =
      previous?.kind === 'replies'
        ? previous.drafts.filter(
            (draft) => !draft.postedId && input.threads.some((thread) => thread.id === draft.threadId),
          )
        : []
    const batch: ReviewReplyBatch = {
      kind: 'replies',
      id: previous?.kind === 'replies' ? previous.id : randomUUID(),
      createdAt: Date.now(),
      ...input,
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
          'Read what is drafted for a pull request in this thread: each review thread with its comments and the current reply and outcome, including edits the person made. Use it before revising drafts when the person asks for changes.',
        inputSchema: { url: z.string().url().max(2000) },
      },
      ({ url }) =>
        result(() => {
          const batch = this.get(url)
          if (!batch || batch.sessionId !== sessionId) return { drafted: false }
          if (batch.kind === 'review')
            return { drafted: true, kind: 'review', verdict: batch.verdict, body: batch.body, comments: batch.comments }
          return {
            drafted: true,
            kind: 'replies',
            threads: batch.threads.map((thread) => ({
              threadId: thread.id,
              where: thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : 'conversation',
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
          'Record your answer to one review thread of a pull request you were asked to address. outcome: fixed (you committed the change; give the commit), no-change (explain why the code stays), question (ask the reviewer one specific question), skipped (nothing to post). Write reply to the reviewer, briefly, in the first person of the pull request author. Calling it again for the same thread replaces the draft, which is how to revise one when the person asks. Ramu shows the drafts to the person, who sends them; never push or post replies yourself.',
        inputSchema: {
          url: z.string().url().max(2000),
          threadId: z.string().min(1).max(300),
          outcome: z.enum(['fixed', 'no-change', 'question', 'skipped']),
          reply: z.string().max(MAX_REPLY),
          commit: z
            .string()
            .regex(/^[0-9a-f]{7,40}$/i)
            .optional(),
        },
      },
      ({ url, threadId, outcome, reply, commit }) =>
        result(async () => {
          const batch = await this.repliesFor(sessionId, url)
          if (!batch.threads.some((thread) => thread.id === threadId))
            throw new Error('That review thread is not part of this round. Use a thread id from the feedback.')
          if (outcome !== 'skipped' && !reply.trim()) throw new Error('Write the reply the reviewer will read.')
          const draft: ReviewReplyDraft = { threadId, outcome, reply: reply.trim(), commit: commit ?? null }
          this.upsert(
            this.carded(sessionId, {
              ...batch,
              drafts: [...batch.drafts.filter((entry) => entry.threadId !== threadId), draft],
            }),
          )
          const left = batch.threads.filter(
            (thread) => thread.id !== threadId && !batch.drafts.some((entry) => entry.threadId === thread.id),
          ).length
          return { recorded: true, threadsLeft: left }
        }),
    )
    server.registerTool(
      'draft_review',
      {
        description:
          "Record or revise your review of a pull request you were asked to review. The draft is kept, with the person's edits, until they post it, so a later call or a later review thread builds on it: read it first with review_drafts. verdict (comment, approve or request-changes) and body (a short summary, posted to the author: about the change only, never about your own checkout or checks you could not run) replace the draft's when given. Each of comments (path relative to the repository, line number in the changed file of the new version, body) updates the draft comment with the same id, or else the one on the same path and line, and is added otherwise; comments not listed stay. remove takes the ids of comments to delete. url is the pull request's address; it may be left out in a thread started to review one pull request. Ramu shows the draft to the person, who edits and posts it; never post reviews yourself.",
        inputSchema: {
          url: z.string().url().max(2000).optional(),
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
                body: z.string().min(1).max(MAX_REPLY),
              }),
            )
            .max(60)
            .default([]),
          remove: z.array(z.string().max(100)).max(100).default([]),
        },
      },
      ({ url, verdict, body, summary, comments, remove }) =>
        result(async () => {
          const address = url ?? this.reviewOf(sessionId)?.url
          if (!address) throw new Error("Give the pull request's url: this thread has no review to draft yet.")
          const batch = await this.reviewFor(sessionId, address)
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
    const batch: ReviewDraftBatch = {
      kind: 'review',
      id: randomUUID(),
      createdAt: Date.now(),
      verdict: 'comment',
      body: '',
      comments: [],
      ...input,
    }
    this.upsert(batch)
    return batch
  }

  private cwdOf(batch: PullRequestDraftBatch): string {
    const session = this.agents.get(batch.sessionId)
    return this.workspace.getBinding(session.taskId, batch.repoId).cwd
  }

  /**
   * Pushes (when asked), then posts each checked reply, then resolves and re-requests review. A failed push posts
   * nothing. Each posted reply is recorded at once, and a reply already on the thread is never posted again.
   */
  async sendReplies(
    batchId: string,
    input: SendRepliesInput,
    /** Only the drafts that report a fix, leaving the rest drafted for the person. */
    only?: 'fixed',
  ): Promise<SendRepliesResult & { postedIds: string[] }> {
    const found = this.list().find((entry) => entry.id === batchId)
    if (found?.kind !== 'replies')
      throw new Error('These replies were already sent or replaced. Refresh and try again.')
    let batch: ReviewReplyBatch = {
      ...found,
      drafts: found.drafts.map((draft) => {
        const edit = input.edits.find((entry) => entry.threadId === draft.threadId)
        return edit ? { ...draft, outcome: edit.outcome, reply: edit.reply.trim().slice(0, MAX_REPLY) } : draft
      }),
    }
    const cwd = this.cwdOf(batch)
    if ((await currentBranch(cwd)) !== batch.branch)
      throw new Error(`Switch back to ${batch.branch} first. Nothing was pushed or posted.`)
    const status = await pullRequestStatus(cwd, batch.url)
    if (status.pullRequest?.state !== 'open')
      throw new Error('This pull request is no longer open. Nothing was posted.')
    let pushed = false
    if (input.push) {
      await push(cwd, batch.branch)
      pushed = true
    }
    const threads = await reviewThreads(cwd, batch.url)
    const failed: SendRepliesResult['failed'] = []
    const postedIds: string[] = []
    let posted = 0
    const record = (threadId: string, change: Partial<ReviewReplyDraft>) => {
      batch = {
        ...batch,
        drafts: batch.drafts.map((draft) => (draft.threadId === threadId ? { ...draft, ...change } : draft)),
      }
      this.upsert(batch)
    }
    for (const draft of batch.drafts) {
      if (draft.outcome === 'skipped' || draft.postedId || !draft.reply) continue
      if (only && draft.outcome !== only) continue
      const body =
        draft.outcome === 'fixed' && draft.commit ? `${draft.reply}\n\nFixed in ${draft.commit}.` : draft.reply
      const thread = threads.find((entry) => entry.id === draft.threadId)
      const already = thread?.comments.find((comment) => comment.createdAt >= found.createdAt && comment.body === body)
      try {
        const id = already?.id ?? (await replyToThread(cwd, batch.url, draft.threadId, body))
        record(draft.threadId, { postedId: id, error: null })
        posted++
        if (!already) postedIds.push(id)
        if (input.resolveFixed && draft.outcome === 'fixed' && thread?.resolvable && !thread.resolved)
          await resolveThread(cwd, batch.url, draft.threadId).catch(() => {})
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        record(draft.threadId, { error: message })
        failed.push({ threadId: draft.threadId, error: message })
      }
    }
    // Replies still waiting for the person keep the round open: review is asked for again once they are sent.
    const waiting = batch.drafts.some((draft) => draft.outcome !== 'skipped' && !draft.postedId && draft.reply)
    if (input.requestReview && batch.reviewers.length && !failed.length && !waiting)
      await requestReviews(cwd, batch.url, batch.reviewers).catch((error) =>
        failed.push({ threadId: '', error: error instanceof Error ? error.message : String(error) }),
      )
    if (!failed.length && !waiting) this.discard(batch.id)
    return { pushed, posted, failed, postedIds }
  }

  /**
   * For a shipping thread between turns: pushes its branch and posts the replies that only report a fix, on every pull
   * request it has a round drafted for. A round whose push or post fails is left as drafted, for the person.
   */
  async sendFixed(sessionId: string): Promise<{ url: string; number: number; commentIds: string[] }[]> {
    const sent: { url: string; number: number; commentIds: string[] }[] = []
    for (const batch of this.list()) {
      if (batch.kind !== 'replies' || batch.sessionId !== sessionId) continue
      if (!batch.drafts.some((draft) => draft.outcome === 'fixed' && !draft.postedId && draft.reply)) continue
      try {
        const result = await this.sendReplies(
          batch.id,
          { push: true, resolveFixed: true, requestReview: true, edits: [] },
          'fixed',
        )
        sent.push({ url: batch.url, number: batch.number, commentIds: result.postedIds })
      } catch (error) {
        console.error('Ship replies:', batch.url, error)
      }
    }
    return sent
  }

  /** Deletes replies posted for a thread on one of its pull requests. */
  async deleteReplies(sessionId: string, url: string, commentIds: string[]): Promise<void> {
    const session = this.agents.get(sessionId)
    for (const binding of this.workspace.listBindings(session.taskId)) {
      if (binding.folderOnly || binding.notGit) continue
      const status = await pullRequestStatus(binding.cwd, url).catch(() => null)
      if (status?.pullRequest?.url !== url) continue
      for (const id of commentIds) await deleteComment(binding.cwd, url, id)
      return
    }
    throw new Error('The pull request’s checkout is gone. Delete the replies on the Git host instead.')
  }

  async sendReview(
    batchId: string,
    review: { verdict: ReviewVerdict; body: string; comments: { path: string; line: number; body: string }[] },
  ): Promise<void> {
    const batch = this.list().find((entry) => entry.id === batchId)
    if (batch?.kind !== 'review') throw new Error('This review was already posted or replaced. Refresh and try again.')
    await submitReview(this.cwdOf(batch), batch.url, {
      verdict: review.verdict,
      body: review.body.trim(),
      comments: review.comments.map((comment) => ({ ...comment, id: randomUUID() })),
    })
    this.discard(batch.id)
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
