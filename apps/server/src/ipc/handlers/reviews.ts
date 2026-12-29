import { z } from 'zod'
import type { ChangeReview, FileContext } from '@ramu/shared/types'
import type { ReviewService } from '../../review/reviews'
import { lockCheckouts } from '../helpers'
import { attachmentIds, fileContext, id, modelViewerLabels, relPath } from '../schemas'
import type { RegisterHandlers } from '../types'

const commentInput = z.object({
  fileId: id,
  scope: z.enum(['file', 'line']).default('line'),
  side: z.enum(['old', 'new']),
  line: z.number().int().positive(),
  endLine: z.number().int().positive(),
  text: z.string().trim().min(1).max(10000),
})
/** A review's id, or `pull-request:<url>`, `commit:<oid>`, `compare:<repo>`. */
const viewedList = z.string().min(1).max(2100)
const commentText = z.string().trim().min(1).max(10000)
const idList = z.array(id).min(1).max(100)
const withoutContent = <F extends { oldContent: string; newContent: string }>(file: F): F => ({
  ...file,
  oldContent: '',
  newContent: '',
})

const listed = (review: ChangeReview): ChangeReview => ({
  ...review,
  files: review.files.map(withoutContent),
  ...(review.elsewhere
    ? { elsewhere: review.elsewhere.map((group) => ({ ...group, files: group.files.map(withoutContent) })) }
    : {}),
})

/** Code reviews, their comments, and undo of reviewed or chat changes. */
export const registerReviewHandlers: RegisterHandlers = (ctx) => {
  const { workspace, reviews, agents, attachmentStore, withContext } = ctx
  const sendComments = async (
    reviewId: string,
    comments: string[],
    note?: string,
    attachmentIds?: string[],
    context?: FileContext[],
    messageId?: string,
  ) => {
    const review = reviews.get(reviewId)
    const prompt = await withContext(
      workspace,
      review.taskId,
      note?.trim() ||
        (comments.length ? `Address ${comments.length} review ${comments.length === 1 ? 'comment' : 'comments'}.` : ''),
      context,
    )
    return reviews.sendComments(reviewId, comments, prompt, attachmentStore.resolve(attachmentIds), messageId)
  }
  return {
    'reviews.list': {
      args: z.tuple([id.optional()]),
      // File contents come with `reviews.get`; the list names files only. Changes another writer made carry contents
      // too, and left in they made the list tens of MB, more than a window accepts in one message.
      run: (sessionId?: string) => reviews.list(sessionId).map(listed),
    },
    'reviews.changes': {
      args: z.tuple([z.string().max(100).optional()]),
      run: (since?: string) => {
        const changes = reviews.changes(since)
        return { ...changes, reviews: changes.reviews.map(listed) }
      },
    },
    'reviews.threadChanges': {
      args: z.tuple([id, z.string().max(100).optional()]),
      run: (taskId: string, since?: string) => {
        const changes = reviews.changes(since, taskId)
        return { ...changes, reviews: changes.reviews.map(listed) }
      },
    },
    'reviews.viewed': { args: z.tuple([viewedList]), run: (list: string) => reviews.viewed(list) },
    'reviews.setViewed': {
      args: z.tuple([viewedList, z.array(z.string().min(1).max(5000)).min(1).max(1000), z.boolean()]),
      run: (list: string, marks: string[], viewed: boolean) => {
        reviews.setViewed(list, marks, viewed)
        ctx.host.send('reviews:viewed', { id: list })
      },
    },
    'reviews.get': { args: z.tuple([id]), run: (reviewId: string) => reviews.details(reviewId) },
    'reviews.branches': { args: z.tuple([id]), run: (reviewId: string) => reviews.branches(reviewId) },
    'reviews.inspect': { args: z.tuple([id]), run: (reviewId: string) => reviews.inspect(reviewId) },
    'reviews.compareCurrent': {
      args: z.tuple([id, id]),
      run: (reviewId: string, fileId: string) => reviews.compareCurrent(reviewId, fileId),
    },
    'reviews.image': {
      args: z.tuple([id, id, z.enum(['old', 'new'])]),
      run: (reviewId: string, fileId: string, side: 'old' | 'new') => reviews.image(reviewId, fileId, side),
    },
    'reviews.modelViewer': {
      args: z.tuple([id, id, z.enum(['old', 'new']), modelViewerLabels]),
      run: (reviewId: string, fileId: string, side: 'old' | 'new', labels: z.infer<typeof modelViewerLabels>) =>
        reviews.modelViewer(reviewId, fileId, side, labels),
    },
    'reviews.locate': {
      args: z.tuple([id, id, relPath]),
      run: (reviewId: string, fileId: string, path: string) => reviews.locate(reviewId, fileId, path),
    },
    'reviews.comment': {
      args: z.tuple([id, commentInput, id.optional()]),
      run: (reviewId: string, comment: Parameters<ReviewService['comment']>[1], commentId?: string) =>
        reviews.comment(reviewId, comment, commentId),
    },
    'reviews.select': {
      args: z.tuple([id, z.array(id).max(200), z.boolean()]),
      run: (reviewId: string, comments: string[], selected: boolean) => reviews.select(reviewId, comments, selected),
    },
    'reviews.reopenComment': {
      args: z.tuple([id, id]),
      run: (reviewId: string, commentId: string) => reviews.reopenComment(reviewId, commentId),
    },
    'reviews.reply': {
      args: z.tuple([id, id, commentText, id.optional()]),
      run: (reviewId: string, commentId: string, text: string, replyId?: string) =>
        reviews.reply(reviewId, commentId, text, replyId),
    },
    'reviews.removeReply': {
      args: z.tuple([id, id, id]),
      run: (reviewId: string, commentId: string, replyId: string) => reviews.removeReply(reviewId, commentId, replyId),
    },
    'reviews.removeComment': {
      args: z.tuple([id, id]),
      run: (reviewId: string, commentId: string) => reviews.removeComment(reviewId, commentId),
    },
    'reviews.resolveComment': {
      args: z.tuple([id, id]),
      run: (reviewId: string, commentId: string) => reviews.resolveComment(reviewId, commentId),
    },
    // Under the device's own id for the message, sending it again does not queue it twice.
    'reviews.sendComments': {
      args: z.tuple([id, idList, z.string().max(100_000).optional(), attachmentIds, fileContext, id.optional()]),
      run: (
        reviewId: string,
        comments: string[],
        note?: string,
        attachmentIds?: string[],
        context?: FileContext[],
        messageId?: string,
      ) => {
        const send = () => sendComments(reviewId, comments, note, attachmentIds, context, messageId)
        const sessionId = reviews.get(reviewId).sessionId
        if (!ctx.submittedRequests || !sessionId || !messageId) return send()
        let sent: ReturnType<typeof send> | undefined
        return ctx.submittedRequests
          .once(sessionId, messageId, async () => {
            await (sent = send())
          })
          .then(() => sent ?? reviews.get(reviewId))
      },
    },
    'reviews.ai': { args: z.tuple([id]), run: (reviewId: string) => reviews.reviewAi(reviewId) },
    'reviews.markReviewed': {
      args: z.tuple([id, z.boolean()]),
      run: (reviewId: string, reviewed: boolean) => reviews.markReviewed(reviewId, reviewed),
    },
    'reviews.undoPreview': { args: z.tuple([id]), run: (reviewId: string) => reviews.undoPreview(reviewId) },
    'reviews.undoApply': {
      args: z.tuple([id, idList]),
      run: (token: string, fileIds: string[]) =>
        lockCheckouts(ctx, reviews.covers(reviews.undoReviewId(token)), () => reviews.undoApply(token, fileIds)),
    },
    'reviews.claimElsewhere': {
      args: z.tuple([id, idList]),
      run: (reviewId: string, fileIds: string[]) => reviews.claimElsewhere(reviewId, fileIds),
    },
    'reviews.chatUndoPreview': {
      args: z.tuple([id, z.number().int().min(1)]),
      run: (s: string, seq: number) => lockCheckouts(ctx, agents.get(s).covers, () => reviews.chatUndoPreview(s, seq)),
    },
    'reviews.chatUndoApply': {
      args: z.tuple([id, idList]),
      run: (token: string, files: string[]) =>
        lockCheckouts(ctx, reviews.chatUndoCovers(token), () => reviews.chatUndoApply(token, files)),
    },
  }
}
