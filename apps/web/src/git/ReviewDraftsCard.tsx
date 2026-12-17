import { useState } from 'react'
import { Send, Trash2, Upload } from '@/icons'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { pushRejectionOf } from '@ramu/shared/pushRejection'
import { reviewVerdicts } from '@ramu/shared/pullRequestReadiness'
import { reviewVerdictCopy } from '@ramu/shared/pullRequestSupport'
import type {
  PushRejection,
  ForgeService,
  PullRequestDraftBatch,
  PullRequestRole,
  PullRequestThread,
  ReviewDraftBatch,
  ReviewReplyBatch,
  ReviewReplyDraft,
  ReviewReplyOutcome,
  ReviewVerdict,
} from '@ramu/shared/types'
import { Dropdown } from '../Menu'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { t } from '../i18n'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'

/** The author answers reviewers; the reviewer settles or follows up on the author's answers. */
const OUTCOMES: Record<PullRequestRole, { value: ReviewReplyOutcome; label: string }[]> = {
  author: [
    { value: 'fixed', label: 'Fixed' },
    { value: 'no-change', label: 'No change' },
    { value: 'question', label: 'Question' },
    { value: 'skipped', label: 'Skip' },
  ],
  reviewer: [
    { value: 'resolved', label: 'Resolved' },
    { value: 'follow-up', label: 'Follow up' },
    { value: 'question', label: 'Question' },
    { value: 'skipped', label: 'Skip' },
  ],
}

/** What the agent drafted for a pull request, to check, edit and send in one action. */
export function ReviewDraftsCard({
  batch,
  service,
  onDone,
}: {
  batch: PullRequestDraftBatch
  /** The pull request's service, whose verdicts the review offers in its own words. */
  service: ForgeService
  onDone: () => void
}) {
  return batch.kind === 'replies' ? (
    <RepliesCard batch={batch} onDone={onDone} />
  ) : (
    <ReviewCard batch={batch} service={service} onDone={onDone} />
  )
}

const CARD = 'flex flex-col gap-2 rounded-(--radius-s) bg-fill p-3'

function RepliesCard({ batch, onDone }: { batch: ReviewReplyBatch; onDone: () => void }) {
  const { invoke } = useHost()
  const reviewer = batch.role === 'reviewer'
  const [edits, setEdits] = useState<Record<string, { outcome: ReviewReplyOutcome; reply: string }>>({})
  // A reviewer never pushes to someone else's branch, and settling a thread is the point of their round.
  const [push, setPush] = useState(!reviewer)
  const [resolveFixed, setResolveFixed] = useState(reviewer)
  const [requestReview, setRequestReview] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rejection, setRejection] = useState<PushRejection | null>(null)
  const drafts = batch.drafts.filter((draft) => draft.postedId == null)
  /** Saves one thread's edit on the host, then shows the host's copy again so the agent's later revisions appear. */
  const persist = (threadId: string, edit: { outcome: ReviewReplyOutcome; reply: string }) =>
    void invoke('forge.editDrafts', batch.id, { kind: 'replies', edits: [{ threadId, ...edit }] }).then(
      () =>
        setEdits((current) => {
          const { [threadId]: _saved, ...rest } = current
          return rest
        }),
      (e: unknown) => setError(errorText(e)),
    )
  const value = (threadId: string) => {
    const draft = batch.drafts.find((entry) => entry.threadId === threadId)!
    return edits[threadId] ?? { outcome: draft.outcome, reply: draft.reply }
  }
  const sending = drafts.filter((draft) => {
    const { outcome, reply } = value(draft.threadId)
    return outcome !== 'skipped' && (!!reply.trim() || outcome === 'resolved')
  })
  const waiting = batch.threads.filter((thread) => !batch.drafts.some((draft) => draft.threadId === thread.id)).length

  const send = async (withPush: boolean, updateFirst = false) => {
    setBusy(true)
    setError(null)
    setRejection(null)
    try {
      const result = await invoke('forge.sendReplies', batch.id, {
        push: withPush,
        resolveFixed,
        requestReview,
        edits: Object.entries(edits).map(([threadId, edit]) => ({ threadId, ...edit })),
        ...(updateFirst ? { updateFirst } : {}),
      })
      if (result.pushRejected) setRejection(result.pushRejected)
      else if (result.failed.length) setError(result.failed.map((entry) => entry.error).join('\n'))
      else {
        setNotice(
          t('{0} replies posted.', { '0': String(result.posted) }) +
            (push && !withPush && !reviewer ? ` ${t('The commit is not on the remote yet.')}` : ''),
        )
        onDone()
      }
    } catch (e) {
      // An older host throws Git's own words for a rejected push; it reads the same as a newer host's answer.
      const rejected = pushRejectionOf(e instanceof Error ? e : String(e))
      if (rejected) setRejection(rejected)
      else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={CARD} aria-label={reviewer ? t('Answers to the author') : t('Review replies')}>
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-control font-semibold">
          {reviewer ? t('Answers to the author') : t('Review replies')}
        </h3>
        <span className="text-caption text-muted-foreground">
          {waiting
            ? t('{0} drafted · the agent is still on {1}', { '0': String(drafts.length), '1': String(waiting) })
            : t('{0} drafted', { '0': String(drafts.length) })}
        </span>
      </div>
      <p className="m-0 text-caption text-muted-foreground">
        {t('Edit here, or ask in the thread to change a reply. The agent sees your edits.')}
      </p>
      {drafts.map((draft) => (
        <ReplyRow
          key={draft.threadId}
          draft={draft}
          thread={batch.threads.find((entry) => entry.id === draft.threadId)}
          role={batch.role ?? 'author'}
          value={value(draft.threadId)}
          onType={(reply) => setEdits({ ...edits, [draft.threadId]: { ...value(draft.threadId), reply } })}
          onOutcome={(outcome) => persist(draft.threadId, { ...value(draft.threadId), outcome })}
          onBlur={() => {
            if (edits[draft.threadId]) persist(draft.threadId, edits[draft.threadId]!)
          }}
        />
      ))}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2 text-caption">
        {!reviewer && (
          <>
            <label className="flex items-center gap-1.5">
              <Checkbox checked={push} onCheckedChange={(checked) => setPush(checked === true)} />
              {t('Push first')}
            </label>
            <label className="flex items-center gap-1.5">
              <Checkbox checked={requestReview} onCheckedChange={(checked) => setRequestReview(checked === true)} />
              {batch.reviewers.length
                ? t('Ask {0} to review again', { '0': batch.reviewers.join(', ') })
                : t('Ask reviewers to review again')}
            </label>
          </>
        )}
        <label className="flex items-center gap-1.5">
          <Checkbox checked={resolveFixed} onCheckedChange={(checked) => setResolveFixed(checked === true)} />
          {reviewer ? t('Resolve settled threads') : t('Resolve fixed threads')}
        </label>
      </div>
      {error && <p className="m-0 whitespace-pre-wrap text-caption text-bad">{error}</p>}
      {rejection && (
        <div className="flex flex-col gap-1.5" role="alert">
          <p className="m-0 text-caption text-bad">
            {rejection.reason === 'behind'
              ? t(
                  'The branch on the remote has new commits, so your push was not accepted. Nothing was pushed and no replies were sent.',
                )
              : t(
                  'The remote branch has new commits that conflict with yours. Nothing was changed, pushed or replied. Resolve it in the thread or Changes, or reply without pushing.',
                )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {rejection.reason === 'behind' && (
              <Button size="sm" disabled={busy} onClick={() => void send(true, true)}>
                {t('Update branch and push')}
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void send(false)}>
              {t('Reply without pushing')}
            </Button>
          </div>
          <details className="text-caption text-muted-foreground">
            <summary>{t('Details')}</summary>
            <pre className="m-0 whitespace-pre-wrap">{rejection.details}</pre>
          </details>
        </div>
      )}
      {notice && <p className="m-0 text-caption text-ok">{notice}</p>}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={busy || !sending.length} onClick={() => void send(push && !reviewer)}>
          {push && !reviewer ? <Upload size={13} /> : <Send size={13} />}
          {busy ? t('Sending…') : push && !reviewer ? t('Push and reply') : t('Reply')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() =>
            void invoke('forge.discardDrafts', batch.id)
              .then(onDone)
              .catch((e: unknown) => setError(errorText(e)))
          }
        >
          <Trash2 size={13} />
          {t('Discard')}
        </Button>
      </div>
    </section>
  )
}

/** Enough of a comment to recognise it; the whole of it is in the thread above. */
const excerpt = (body: string) => (body.length > 600 ? `${body.slice(0, 600)}…` : body)

/** One drafted answer to a review thread: the comment it answers, its outcome and its words. */
function ReplyRow({
  draft,
  thread,
  role,
  value,
  onType,
  onOutcome,
  onBlur,
}: {
  draft: ReviewReplyDraft
  thread: PullRequestThread | undefined
  role: PullRequestRole
  value: { outcome: ReviewReplyOutcome; reply: string }
  onType: (reply: string) => void
  onOutcome: (outcome: ReviewReplyOutcome) => void
  onBlur: () => void
}) {
  const reviewer = role === 'reviewer'
  const last = thread?.comments.at(-1)
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-2">
      <div className="text-caption text-muted-foreground">
        {thread?.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : t('Conversation')}
      </div>
      {last && (
        <blockquote className="m-0 min-w-0 border-l-2 border-line pl-2 text-muted-foreground">
          <div className="text-caption font-medium">{last.author ?? (reviewer ? t('Author') : t('Reviewer'))}</div>
          <PullRequestMarkdown>{excerpt(last.body)}</PullRequestMarkdown>
        </blockquote>
      )}
      <div className="flex flex-col gap-1.5">
        <Dropdown
          label={t('Outcome')}
          value={value.outcome}
          options={OUTCOMES[role].map((option) => ({ value: option.value, label: t(option.label) }))}
          onChange={(outcome) => onOutcome(outcome as ReviewReplyOutcome)}
          // styles.css makes every select full width; this one is as wide as its choice.
          className="w-fit! min-w-32 max-w-full self-start"
        />
        <Textarea
          rows={2}
          value={value.reply}
          maxLength={8_000}
          aria-label={t('Reply')}
          placeholder={value.outcome === 'resolved' ? t('Optional: resolves the thread without a reply') : undefined}
          disabled={value.outcome === 'skipped'}
          onChange={(event) => onType(event.target.value)}
          onBlur={onBlur}
          className="min-h-14 w-full resize-y text-control"
        />
      </div>
      {draft.outcome === 'fixed' && draft.commit && (
        <div className="text-caption text-muted-foreground">{t('Fixed in {0}', { '0': draft.commit.slice(0, 7) })}</div>
      )}
      {draft.error && <div className="text-caption text-bad">{draft.error}</div>}
    </div>
  )
}

function ReviewCard({
  batch,
  service,
  onDone,
}: {
  batch: ReviewDraftBatch
  service: ForgeService
  onDone: () => void
}) {
  const { invoke } = useHost()
  // Unsaved typing only; everything else is the host's copy, which the agent may revise while the card is open.
  const [typedBody, setTypedBody] = useState<string | null>(null)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [typedReplies, setTypedReplies] = useState<Record<string, { outcome: ReviewReplyOutcome; reply: string }>>({})
  const [resolve, setResolve] = useState(true)
  const verdict = batch.verdict
  const body = typedBody ?? batch.body
  const comments = batch.comments.map((comment) => ({ ...comment, body: typed[comment.id] ?? comment.body }))
  // Answers to threads already on the pull request, posted in those threads with the review.
  const answers = (batch.replies ?? []).filter((draft) => draft.postedId == null)
  const answer = (draft: ReviewReplyDraft) =>
    typedReplies[draft.threadId] ?? { outcome: draft.outcome, reply: draft.reply }
  const replyEdits = (change?: { threadId: string; outcome: ReviewReplyOutcome; reply: string }) =>
    answers.map((draft) =>
      change?.threadId === draft.threadId ? change : { threadId: draft.threadId, ...answer(draft) },
    )
  const save = (change: {
    verdict?: ReviewVerdict
    body?: string
    comments?: { id: string; body: string }[]
    reply?: { threadId: string; outcome: ReviewReplyOutcome; reply: string }
  }) =>
    void invoke('forge.editDrafts', batch.id, {
      kind: 'review',
      verdict: change.verdict ?? verdict,
      body: change.body ?? body,
      comments: change.comments ?? comments.map(({ id, body: text }) => ({ id, body: text })),
      replies: replyEdits(change.reply),
    }).then(
      () => {
        setTypedBody(null)
        setTyped({})
        setTypedReplies({})
      },
      (e: unknown) => setError(errorText(e)),
    )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = !batch.body && !batch.comments.length && !answers.length
  const answering = answers.filter((draft) => {
    const { outcome, reply } = answer(draft)
    return outcome !== 'skipped' && (!!reply.trim() || outcome === 'resolved')
  })

  const post = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke('forge.sendReview', batch.id, {
        verdict,
        body,
        comments: comments.map(({ path, line, body: text }) => ({ path, line, body: text })),
        replies: replyEdits(),
        resolve,
      })
      onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={CARD} aria-label={t('Drafted review')}>
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-control font-semibold">{t('Drafted review')}</h3>
        {empty && <span className="text-caption text-muted-foreground">{t('The agent is reviewing…')}</span>}
      </div>
      {!empty && (
        <>
          <Dropdown
            label={t('Verdict')}
            value={verdict}
            options={reviewVerdicts(service, false).map((value) => ({
              value,
              label: t(reviewVerdictCopy(service, value).label),
            }))}
            onChange={(value) => save({ verdict: value as ReviewVerdict })}
            className="w-44"
          />
          <Textarea
            rows={3}
            value={body}
            maxLength={20_000}
            aria-label={t('Summary')}
            onChange={(event) => setTypedBody(event.target.value)}
            onBlur={() => {
              if (typedBody !== null) save({ body: typedBody })
            }}
            className="resize-y text-control"
          />
          {comments.map((comment) => (
            <div key={comment.id} className="flex flex-col gap-1 border-t border-line pt-2">
              <div className="flex items-center gap-2 text-caption text-muted-foreground">
                <span className="min-w-0 truncate">
                  {comment.path}:{comment.line}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ml-auto"
                  aria-label={t('Remove comment')}
                  onClick={() =>
                    save({
                      comments: comments
                        .filter((entry) => entry.id !== comment.id)
                        .map(({ id, body: text }) => ({ id, body: text })),
                    })
                  }
                >
                  <Trash2 size={12} />
                </Button>
              </div>
              <Textarea
                rows={2}
                value={comment.body}
                maxLength={8_000}
                aria-label={t('Comment')}
                onChange={(event) => setTyped({ ...typed, [comment.id]: event.target.value })}
                onBlur={() => {
                  if (typed[comment.id] !== undefined) save({})
                }}
                className="resize-y text-control"
              />
            </div>
          ))}
          {answers.length > 0 && (
            <>
              <h4 className="m-0 border-t border-line pt-2 text-caption font-semibold">
                {t('Answers in earlier threads')}
              </h4>
              {answers.map((draft) => (
                <ReplyRow
                  key={draft.threadId}
                  draft={draft}
                  thread={batch.threads?.find((entry) => entry.id === draft.threadId)}
                  role="reviewer"
                  value={answer(draft)}
                  onType={(reply) =>
                    setTypedReplies({ ...typedReplies, [draft.threadId]: { ...answer(draft), reply } })
                  }
                  onOutcome={(outcome) => save({ reply: { threadId: draft.threadId, ...answer(draft), outcome } })}
                  onBlur={() => {
                    if (typedReplies[draft.threadId]) save({})
                  }}
                />
              ))}
              <label className="flex items-center gap-1.5 text-caption">
                <Checkbox checked={resolve} onCheckedChange={(checked) => setResolve(checked === true)} />
                {t('Resolve settled threads')}
              </label>
            </>
          )}
        </>
      )}
      {error && <p className="m-0 whitespace-pre-wrap text-caption text-bad">{error}</p>}
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          disabled={busy || empty || (!body.trim() && !comments.length && !answering.length && verdict === 'comment')}
          onClick={() => void post()}
        >
          <Send size={13} />
          {busy ? t('Posting…') : t('Post review')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() =>
            void invoke('forge.discardDrafts', batch.id)
              .then(onDone)
              .catch((e: unknown) => setError(errorText(e)))
          }
        >
          <Trash2 size={13} />
          {t('Discard')}
        </Button>
      </div>
    </section>
  )
}
