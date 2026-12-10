import { useState } from 'react'
import { Alert, View } from 'react-native'
import { Send, Trash2, Upload } from '../icons'
import { reviewVerdicts } from '@ramu/shared/pullRequestReadiness'
import { reviewVerdictCopy } from '@ramu/shared/pullRequestSupport'
import type {
  ForgeService,
  PullRequestDraftBatch,
  ReviewDraftBatch,
  ReviewReplyBatch,
  ReviewReplyOutcome,
  ReviewVerdict,
} from '@ramu/shared/types'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card, Divider, IconButton, Segmented, T, TextField, Toggle } from './ui'
import { showError } from '../runtime/toast'
import { replyDraftChange, reviewDraftChange } from '../runtime/reviewDraftEdits'

const OUTCOMES: { key: ReviewReplyOutcome; label: string }[] = [
  { key: 'fixed', label: 'Fixed' },
  { key: 'no-change', label: 'No change' },
  { key: 'question', label: 'Question' },
  { key: 'skipped', label: 'Skip' },
]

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
  const { c } = useTheme()
  const [edits, setEdits] = useState<Record<string, { outcome: ReviewReplyOutcome; reply: string }>>({})
  const [push, setPush] = useState(true)
  const [resolveFixed, setResolveFixed] = useState(false)
  const [requestReview, setRequestReview] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const drafts = batch.drafts.filter((draft) => !draft.postedId)
  const value = (threadId: string) => {
    const draft = batch.drafts.find((entry) => entry.threadId === threadId)!
    return edits[threadId] ?? { outcome: draft.outcome, reply: draft.reply }
  }
  const sending = drafts.filter((draft) => {
    const current = value(draft.threadId)
    return current.outcome !== 'skipped' && current.reply.trim()
  })
  const waiting = batch.threads.filter((thread) => !batch.drafts.some((draft) => draft.threadId === thread.id)).length
  /** Keeps an edit on the host, where the agent reads it; the edit stays here whatever the host answers. */
  const persist = (threadId: string, edit: { outcome: ReviewReplyOutcome; reply: string }) => {
    if (readOnly) return
    const change = replyDraftChange(batch.drafts, threadId, edit)
    if (change)
      void store.invoke(computerId, 'forge.editDrafts', batch.id, change).catch((e: unknown) => showError(message(e)))
  }

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await store.invoke(computerId, 'forge.sendReplies', batch.id, {
        push,
        resolveFixed,
        requestReview,
        edits: Object.entries(edits).map(([threadId, edit]) => ({ threadId, ...edit })),
      })
      if (result.failed.length) setError(result.failed.map((entry) => entry.error).join('\n'))
      else {
        setNotice(say('{0} replies posted.', { 0: result.posted }))
        onDone()
      }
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
        <T weight="600">{say('Review replies')}</T>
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
      {drafts.map((draft) => {
        const thread = batch.threads.find((entry) => entry.id === draft.threadId)
        const current = value(draft.threadId)
        const last = thread?.comments.at(-1)
        return (
          <View key={draft.threadId} style={{ gap: space.s }}>
            <Divider />
            <T size={font.caption} tone="text2" mono numberOfLines={1}>
              {thread?.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : say('Conversation')}
            </T>
            {last ? (
              <View style={{ borderLeftWidth: 2, borderLeftColor: c.line2, paddingLeft: space.s }}>
                <T size={font.caption} tone="text2" numberOfLines={6}>
                  <T size={font.caption} tone="text2">{`${last.author ?? say('Reviewer')}: `}</T>
                  {last.body.slice(0, 600)}
                </T>
              </View>
            ) : null}
            <Segmented
              small
              value={current.outcome}
              onChange={(outcome) => {
                if (readOnly) return
                setEdits({ ...edits, [draft.threadId]: { ...current, outcome } })
                persist(draft.threadId, { ...current, outcome })
              }}
              options={OUTCOMES.map((option) => ({ key: option.key, label: say(option.label) }))}
            />
            <TextField
              value={current.reply}
              onChangeText={(reply) => setEdits({ ...edits, [draft.threadId]: { ...current, reply } })}
              onBlur={() => persist(draft.threadId, current)}
              multiline
              maxLength={8_000}
              editable={!readOnly}
              disabled={current.outcome === 'skipped'}
              accessibilityLabel={say('Reply')}
            />
            {draft.outcome === 'fixed' && draft.commit ? (
              <T size={font.caption} tone="text2">
                {say('Fixed in {0}', { 0: draft.commit.slice(0, 7) })}
              </T>
            ) : null}
            {draft.error ? (
              <T size={font.caption} tone="bad">
                {draft.error}
              </T>
            ) : null}
          </View>
        )
      })}
      {readOnly ? null : (
        <>
          <Divider />
          <View>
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
            <ToggleRow label={say('Resolve fixed threads')} value={resolveFixed} onChange={setResolveFixed} />
          </View>
        </>
      )}
      {error ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {error}
        </T>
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = !batch.body && !batch.comments.length
  /** Keeps the review as the person left it on the host, where the agent reads it. */
  const save = (change: { verdict?: ReviewVerdict; body?: string; comments?: typeof comments }) => {
    if (readOnly) return
    void store
      .invoke(
        computerId,
        'forge.editDrafts',
        batch.id,
        reviewDraftChange(change.verdict ?? verdict, change.body ?? body, change.comments ?? comments),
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
        <T weight="600">{say('Drafted review')}</T>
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
                <T size={font.caption} tone="text2" mono numberOfLines={1} style={{ flex: 1 }}>
                  {`${comment.path}:${comment.line}`}
                </T>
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
        </>
      )}
      {error ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : null}
      {readOnly ? null : (
        <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
          <Button
            icon={Send}
            title={busy ? say('Posting…') : say('Post review')}
            busy={busy}
            disabled={empty || (!body.trim() && !comments.length)}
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
