import { CutText } from './CutText'
import { ActionError } from './Screen'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { Send, Trash2, Upload } from '../icons'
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
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card, Chip, Divider, IconButton, Segmented, T, TextField, Toggle } from './ui'
import { showError } from '../runtime/toast'
import { plainErrorText } from '../runtime/plainError'
import { answerSends, replyDraftChange, reviewDraftChange } from '../runtime/reviewDraftEdits'

/** The author answers reviewers; the reviewer settles or follows up on the author's answers. */
const OUTCOMES: Record<PullRequestRole, { key: ReviewReplyOutcome; label: string }[]> = {
  author: [
    { key: 'fixed', label: 'Fixed' },
    { key: 'no-change', label: 'No change' },
    { key: 'question', label: 'Question' },
    { key: 'skipped', label: 'Skip' },
  ],
  reviewer: [
    { key: 'resolved', label: 'Resolved' },
    { key: 'follow-up', label: 'Follow up' },
    { key: 'question', label: 'Question' },
    { key: 'skipped', label: 'Skip' },
  ],
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Discarding drops what the agent drafted, so it asks first. */
function confirmDiscard(say: ReturnType<typeof useSay>, discard: () => void) {
  Alert.alert(say('Discard drafts?'), say('The agent’s drafts and your edits to them are deleted.'), [
    { text: say('Cancel'), style: 'cancel' },
    { text: say('Discard'), style: 'destructive', onPress: discard },
  ])
}

/** What the agent drafted for a pull request, to check, edit and send in one action. `readOnly` shows it without sending. */
export function ReviewDrafts({
  computerId,
  batch,
  service,
  readOnly,
  onDone,
}: {
  computerId: string
  batch: PullRequestDraftBatch
  /** The pull request's service, whose verdicts a drafted review offers in its own words. */
  service: ForgeService
  readOnly: boolean
  onDone: () => void
}) {
  return batch.kind === 'replies' ? (
    <Replies computerId={computerId} batch={batch} readOnly={readOnly} onDone={onDone} />
  ) : (
    <Review computerId={computerId} batch={batch} service={service} readOnly={readOnly} onDone={onDone} />
  )
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 40 }}>
      <T size={font.control} style={{ flex: 1 }}>
        {label}
      </T>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  )
}

function Replies({
  computerId,
  batch,
  readOnly,
  onDone,
}: {
  computerId: string
  batch: ReviewReplyBatch
  readOnly: boolean
  onDone: () => void
}) {
  const say = useSay()
  const store = useStore()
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
  const [showDetails, setShowDetails] = useState(false)
  const drafts = batch.drafts.filter((draft) => !draft.postedId)
  const value = (threadId: string) => {
    const draft = batch.drafts.find((entry) => entry.threadId === threadId)!
    return edits[threadId] ?? { outcome: draft.outcome, reply: draft.reply }
  }
  const sending = drafts.filter((draft) => answerSends(value(draft.threadId)))
  const waiting = batch.threads.filter((thread) => !batch.drafts.some((draft) => draft.threadId === thread.id)).length
  /** Keeps an edit on the host, where the agent reads it; the edit stays here whatever the host answers. */
  const persist = (threadId: string, edit: { outcome: ReviewReplyOutcome; reply: string }) => {
    if (readOnly) return
    const change = replyDraftChange(batch.drafts, threadId, edit)
    if (change)
      void store.invoke(computerId, 'forge.editDrafts', batch.id, change).catch((e: unknown) => showError(message(e)))
  }

  const send = async (withPush = push, updateFirst = false) => {
    setBusy(true)
    setError(null)
    setRejection(null)
    try {
      const result = await store.invoke(computerId, 'forge.sendReplies', batch.id, {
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
          say('{0} replies posted.', { 0: result.posted }) +
            (push && !withPush && !reviewer ? ` ${say('The commit is not on the remote yet.')}` : ''),
        )
        onDone()
      }
    } catch (e) {
      // An older host throws Git's own words for a rejected push; it reads the same as a newer host's answer.
      const rejected = pushRejectionOf(message(e))
      if (rejected) setRejection(rejected)
      else setError(plainErrorText(message(e), say))
    } finally {
      setBusy(false)
    }
  }
  const discard = () =>
    void store
      .invoke(computerId, 'forge.discardDrafts', batch.id)
      .then(onDone)
      .catch((e: unknown) => setError(message(e)))

  return (
    <Card style={{ padding: space.l, gap: space.m }}>
      <View style={{ gap: 2 }}>
        <T size={font.cardTitle} weight="600">
          {say('Review replies')}
        </T>
        <T size={font.caption} tone="text2">
          {waiting
            ? say('{0} drafted · the agent is still on {1}', { 0: drafts.length, 1: waiting })
            : say('{0} drafted', { 0: drafts.length })}
        </T>
        {readOnly ? null : (
          <T size={font.caption} tone="text2">
            {say('Edit here, or ask in the thread to change a reply. The agent sees your edits.')}
          </T>
        )}
      </View>
      {drafts.map((draft) => (
        <ReplyItem
          key={draft.threadId}
          draft={draft}
          thread={batch.threads.find((entry) => entry.id === draft.threadId)}
          role={batch.role ?? 'author'}
          value={value(draft.threadId)}
          readOnly={readOnly}
          onChange={(next, keep) => {
            setEdits({ ...edits, [draft.threadId]: next })
            if (keep) persist(draft.threadId, next)
          }}
          onBlur={() => persist(draft.threadId, value(draft.threadId))}
        />
      ))}
      {readOnly ? null : (
        <>
          <Divider />
          <View>
            {reviewer ? null : (
              <>
                <ToggleRow label={say('Push first')} value={push} onChange={setPush} />
                <ToggleRow
                  label={
                    batch.reviewers.length
                      ? say('Ask {0} to review again', { 0: batch.reviewers.join(', ') })
                      : say('Ask reviewers to review again')
                  }
                  value={requestReview}
                  onChange={setRequestReview}
                />
              </>
            )}
            <ToggleRow
              label={reviewer ? say('Resolve settled threads') : say('Resolve fixed threads')}
              value={resolveFixed}
              onChange={setResolveFixed}
            />
          </View>
        </>
      )}
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
      {rejection ? (
        <View style={{ gap: space.s }} accessibilityRole="alert">
          <T size={font.caption} tone="bad">
            {rejection.reason === 'behind'
              ? say(
                  'The branch on the remote has new commits, so your push was not accepted. Nothing was pushed and no replies were sent.',
                )
              : say(
                  'The remote branch has new commits that conflict with yours. Nothing was changed, pushed or replied. Resolve it in the thread or Changes, or reply without pushing.',
                )}
          </T>
          {rejection.reason === 'behind' ? (
            <Button title={say('Update branch and push')} busy={busy} onPress={() => void send(true, true)} />
          ) : null}
          <Button kind="secondary" title={say('Reply without pushing')} busy={busy} onPress={() => void send(false)} />
          <Button
            kind="ghost"
            size="sm"
            title={showDetails ? say('Hide details') : say('Details')}
            onPress={() => setShowDetails(!showDetails)}
          />
          {showDetails ? (
            <T size={font.caption} tone="text2">
              {rejection.details}
            </T>
          ) : null}
        </View>
      ) : null}
      {notice ? (
        <T size={font.caption} tone="ok" accessibilityLiveRegion="polite">
          {notice}
        </T>
      ) : null}
      {readOnly ? null : (
        <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
          <Button
            icon={push ? Upload : Send}
            title={busy ? say('Sending…') : push ? say('Push and reply') : say('Reply')}
            busy={busy}
            disabled={!sending.length}
            onPress={() => void send()}
            style={{ flex: 1 }}
          />
          <IconButton
            icon={Trash2}
            label={say('Discard')}
            tone="text2"
            size={44}
            disabled={busy}
            onPress={() => confirmDiscard(say, discard)}
          />
        </View>
      )}
    </Card>
  )
}

/** One drafted answer to a review thread: the comment it answers, its outcome and its words. */
function ReplyItem({
  draft,
  thread,
  role,
  value,
  readOnly,
  onChange,
  onBlur,
}: {
  draft: ReviewReplyDraft
  thread: PullRequestThread | undefined
  role: PullRequestRole
  value: { outcome: ReviewReplyOutcome; reply: string }
  readOnly: boolean
  /** `keep` saves it on the host at once, as choosing an outcome does; typing saves on leaving the field. */
  onChange: (next: { outcome: ReviewReplyOutcome; reply: string }, keep: boolean) => void
  onBlur: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const last = thread?.comments.at(-1)
  return (
    <View style={{ gap: space.s }}>
      <Divider />
      <CutText size={font.caption} tone="text2" mono>
        {thread?.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : say('Conversation')}
      </CutText>
      {last ? (
        <View style={{ borderLeftWidth: 2, borderLeftColor: c.line2, paddingLeft: space.s }}>
          <T size={font.caption} tone="text2" weight="600">
            {last.author ?? (role === 'reviewer' ? say('Author') : say('Reviewer'))}
          </T>
          <PullRequestMarkdown
            name={last.id}
            text={last.body.length > 600 ? `${last.body.slice(0, 600)}…` : last.body}
          />
        </View>
      ) : null}
      {/* Chips wrap onto a second line, where four equal segments cut words like "Tanpa perubahan". */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {OUTCOMES[role].map((option) => (
          <Chip
            key={option.key}
            small
            label={say(option.label)}
            selected={option.key === value.outcome}
            onPress={() => {
              if (!readOnly) onChange({ ...value, outcome: option.key }, true)
            }}
          />
        ))}
      </View>
      <TextField
        value={value.reply}
        onChangeText={(reply) => onChange({ ...value, reply }, false)}
        onBlur={onBlur}
        multiline
        maxLength={8_000}
        editable={!readOnly}
        disabled={value.outcome === 'skipped'}
        placeholder={value.outcome === 'resolved' ? say('Optional: resolves the thread without a reply') : undefined}
        accessibilityLabel={say('Reply')}
      />
      {draft.outcome === 'fixed' && draft.commit ? (
        <T size={font.caption} tone="text2">
          {say('Fixed in {0}', { 0: draft.commit.slice(0, 7) })}
        </T>
      ) : null}
      {draft.error ? <ActionError size={font.caption}>{draft.error}</ActionError> : null}
    </View>
  )
}

function Review({
  computerId,
  batch,
  service,
  readOnly,
  onDone,
}: {
  computerId: string
  batch: ReviewDraftBatch
  /** The pull request's service, whose verdicts the review offers in its own words. */
  service: ForgeService
  readOnly: boolean
  onDone: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [verdict, setVerdict] = useState<ReviewVerdict>(batch.verdict)
  const [body, setBody] = useState(batch.body)
  const [comments, setComments] = useState(batch.comments)
  // Answers to threads already on the pull request, posted in those threads with the review.
  const [answers, setAnswers] = useState(() =>
    (batch.replies ?? [])
      .filter((draft) => draft.postedId == null)
      .map(({ threadId, outcome, reply }) => ({ threadId, outcome, reply })),
  )
  const [resolve, setResolve] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = !batch.body && !batch.comments.length && !answers.length
  /** Keeps the review as the person left it on the host, where the agent reads it. */
  const save = (change: {
    verdict?: ReviewVerdict
    body?: string
    comments?: typeof comments
    answers?: typeof answers
  }) => {
    if (readOnly) return
    void store
      .invoke(
        computerId,
        'forge.editDrafts',
        batch.id,
        reviewDraftChange(
          change.verdict ?? verdict,
          change.body ?? body,
          change.comments ?? comments,
          change.answers ?? answers,
        ),
      )
      .catch((e: unknown) => showError(message(e)))
  }

  const post = async () => {
    setBusy(true)
    setError(null)
    try {
      await store.invoke(computerId, 'forge.sendReview', batch.id, {
        verdict,
        body,
        comments: comments.map(({ path, line, body: text }) => ({ path, line, body: text })),
        replies: answers,
        resolve,
      })
      onDone()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const discard = () =>
    void store
      .invoke(computerId, 'forge.discardDrafts', batch.id)
      .then(onDone)
      .catch((e: unknown) => setError(message(e)))

  return (
    <Card style={{ padding: space.l, gap: space.m }}>
      <View style={{ gap: 2 }}>
        <T size={font.cardTitle} weight="600">
          {say('Drafted review')}
        </T>
        {empty ? (
          <T size={font.caption} tone="text2">
            {say('The agent is reviewing…')}
          </T>
        ) : readOnly ? null : (
          <T size={font.caption} tone="text2">
            {say('Edit here, or ask in the thread to change the review. The agent sees your edits.')}
          </T>
        )}
      </View>
      {empty ? null : (
        <>
          <Segmented
            small
            value={verdict}
            onChange={(next) => {
              if (readOnly) return
              setVerdict(next)
              save({ verdict: next })
            }}
            options={reviewVerdicts(service, false).map((key) => ({
              key,
              label: say(reviewVerdictCopy(service, key).label),
            }))}
          />
          <TextField
            value={body}
            onChangeText={setBody}
            onBlur={() => save({})}
            multiline
            maxLength={20_000}
            editable={!readOnly}
            accessibilityLabel={say('Summary')}
          />
          {comments.map((comment) => (
            <View key={comment.id} style={{ gap: space.s }}>
              <Divider />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <CutText size={font.caption} tone="text2" mono fill>
                  {`${comment.path}:${comment.line}`}
                </CutText>
                {readOnly ? null : (
                  <IconButton
                    icon={Trash2}
                    label={say('Remove comment')}
                    tone="text2"
                    size={32}
                    onPress={() => {
                      const rest = comments.filter((entry) => entry.id !== comment.id)
                      setComments(rest)
                      save({ comments: rest })
                    }}
                  />
                )}
              </View>
              <TextField
                value={comment.body}
                onChangeText={(text) =>
                  setComments(comments.map((entry) => (entry.id === comment.id ? { ...entry, body: text } : entry)))
                }
                onBlur={() => save({})}
                multiline
                maxLength={8_000}
                editable={!readOnly}
                accessibilityLabel={say('Comment')}
              />
            </View>
          ))}
          {answers.length ? (
            <>
              <Divider />
              <T size={font.caption} weight="600">
                {say('Answers in earlier threads')}
              </T>
              {answers.map((answer) => {
                const draft = batch.replies?.find((entry) => entry.threadId === answer.threadId)
                if (!draft) return null
                return (
                  <ReplyItem
                    key={answer.threadId}
                    draft={draft}
                    thread={batch.threads?.find((entry) => entry.id === answer.threadId)}
                    role="reviewer"
                    value={answer}
                    readOnly={readOnly}
                    onChange={(next, keep) => {
                      const updated = answers.map((entry) =>
                        entry.threadId === answer.threadId ? { ...entry, ...next } : entry,
                      )
                      setAnswers(updated)
                      if (keep) save({ answers: updated })
                    }}
                    onBlur={() => save({})}
                  />
                )
              })}
              {readOnly ? null : (
                <ToggleRow label={say('Resolve settled threads')} value={resolve} onChange={setResolve} />
              )}
            </>
          ) : null}
        </>
      )}
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
      {readOnly ? null : (
        <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
          <Button
            icon={Send}
            title={busy ? say('Posting…') : say('Post review')}
            busy={busy}
            disabled={
              empty || (!body.trim() && !comments.length && !answers.some(answerSends) && verdict === 'comment')
            }
            onPress={() => void post()}
            style={{ flex: 1 }}
          />
          <IconButton
            icon={Trash2}
            label={say('Discard')}
            tone="text2"
            size={44}
            disabled={busy}
            onPress={() => confirmDiscard(say, discard)}
          />
        </View>
      )}
    </Card>
  )
}
