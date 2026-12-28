import { ActionError } from './Screen'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { GitPullRequest } from '../icons'
import type { PullRequestWriteCard, PullRequestWriteItem } from '@ramu/shared/types'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
import { checksRerunLabel } from '@ramu/shared/checksRerun'
import { MERGE_WITHOUT_REVIEW, mergeWaitLabel, mergeWaitLead, onHold } from '@ramu/shared/mergeWait'
import {
  editableWrite,
  pullRequestWriteBody,
  pullRequestWriteDetail,
  pullRequestWriteTitle,
} from '@ramu/shared/pullRequestWriteText'
import { openLink } from '../runtime/feedback'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Markdown } from './Markdown'
import { confirmMergeWithoutReview, useMergeWithoutReview } from './MergeWithoutReview'
import { MergeHoldActions, MergeHoldLine } from './MergeHold'
import { T, TextField } from './ui'
import { RowAction, RowActions, RowText, TranscriptRow, TranscriptRowGroup } from './TranscriptRow'
import { useHostCard } from '../runtime/useHostCard'

const STATE_LABEL = {
  waiting: 'Waiting for you',
  posted: 'Posted',
  failed: 'Failed',
  dismissed: 'Dismissed',
  undone: 'Undone',
} as const

const RERUN_TONE = { ok: 'good', bad: 'bad', muted: 'muted' } as const

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The pull request writes an agent asked for in one turn, to post, edit, dismiss or undo from the phone. */
export function PullRequestWritesCard({ computerId, cardId }: { computerId: string; cardId: string }) {
  const say = useSay()
  const store = useStore()
  const { invoke } = store
  const { c } = useTheme()
  const { card, setCard, failed } = useHostCard<PullRequestWriteCard>(computerId, cardId, () =>
    invoke(computerId, 'forge.writeCard', cardId),
  )
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (card === undefined && !failed) return null
  if (!card) {
    const missing = card === null ? say('This pull request card is gone.') : say('Couldn’t load')
    return <TranscriptRow label={missing} icon={<GitPullRequest size={14} color={c.text2} />} title={missing} />
  }

  const run = async (work: () => Promise<PullRequestWriteCard>) => {
    setBusy(true)
    setError(null)
    try {
      setCard(await work())
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const post = (ids: string[]) =>
    run(async () => {
      const next = await invoke(
        computerId,
        'forge.postWrites',
        card.id,
        ids,
        Object.entries(edits)
          .filter(([itemId]) => ids.includes(itemId))
          .map(([itemId, body]) => ({ itemId, body })),
      )
      setEdits({})
      setEditing(null)
      return next
    })
  const waiting = card.items.filter((item) => item.state === 'waiting' || item.state === 'failed')

  const name = `#${card.number} ${card.title}`
  const account =
    (card.account
      ? say('Posts on {0} as {1}', { '0': FORGE_NAMES[card.service], '1': card.account })
      : say('Posts on {0}', { '0': FORGE_NAMES[card.service] })) +
    (card.role === 'reviewer' ? ` · ${say('someone else’s pull request')}` : '')
  const only = card.items.length === 1
  const asks = card.items.some((item) => item.state === 'waiting')
  const openPullRequest = <RowAction label={say('Open')} hint={name} onPress={() => void openLink(card.url)} />
  const rows = card.items.map((item) => (
    <WriteRow
      key={item.id}
      item={item}
      asksAround={asks && !only}
      computerId={computerId}
      repoId={card.repoId}
      memoryKey={`pull-request-write:${card.id}:${item.id}`}
      on={only ? name : undefined}
      account={only ? account : undefined}
      open={only ? openPullRequest : undefined}
      busy={busy}
      editing={editing === item.id}
      text={edits[item.id]}
      onEdit={() => setEditing(item.id)}
      onText={(value) => setEdits((current) => ({ ...current, [item.id]: value }))}
      onPost={() => void post([item.id])}
      onDismiss={() => void run(() => invoke(computerId, 'forge.dismissWrites', card.id, [item.id]))}
      onUndo={() => void run(() => invoke(computerId, 'forge.undoWrite', card.id, item.id))}
      onChanged={() => void run(async () => (await invoke(computerId, 'forge.writeCard', cardId)) ?? card)}
      onError={setError}
    />
  ))
  const problem = error ? <ActionError size={font.caption}>{error}</ActionError> : null
  if (only)
    return (
      <>
        {rows}
        {problem}
      </>
    )
  return (
    <TranscriptRowGroup
      title={name}
      icon={<GitPullRequest size={14} color={c.text2} />}
      note={account}
      asks={asks}
      cards={!asks}
      actions={openPullRequest}
    >
      {rows}
      {problem}
      {waiting.length > 1 ? (
        <RowActions>
          <RowAction
            label={say('Dismiss all')}
            busy={busy}
            onPress={() => void run(() => invoke(computerId, 'forge.dismissWrites', card.id))}
          />
          <RowAction
            label={say('Post all')}
            primary
            busy={busy}
            onPress={() => void post(waiting.map((item) => item.id))}
          />
        </RowActions>
      ) : null}
    </TranscriptRowGroup>
  )
}

/** One write: its state and what it is, the exact words it posts open until it is settled, and its choices under it. */
function WriteRow({
  item,
  asksAround,
  computerId,
  repoId,
  memoryKey,
  on,
  account,
  open: openPullRequest,
  busy,
  editing,
  text,
  onEdit,
  onText,
  onPost,
  onDismiss,
  onUndo,
  onChanged,
  onError,
}: {
  item: PullRequestWriteItem
  /** It is on a card that asks, which is the surface for its rows. */
  asksAround: boolean
  computerId: string
  repoId: string
  memoryKey: string
  /** The pull request, the account it posts as and the way there, when no group above says them. */
  on?: string
  account?: string
  open?: ReactNode
  busy: boolean
  editing: boolean
  text: string | undefined
  onEdit: () => void
  onText: (value: string) => void
  onPost: () => void
  onDismiss: () => void
  onUndo: () => void
  onChanged: () => void
  onError: (message: string | null) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const title = pullRequestWriteTitle(item.write)
  const body = text ?? pullRequestWriteBody(item.write)
  const detail = pullRequestWriteDetail(item.write)
  const open = item.state === 'waiting' || item.state === 'failed'
  const lineComments = item.write.kind === 'review' ? item.write.comments : []
  const merge = item.merge
  const merging = merge?.state === 'waiting'
  const hold = onHold(merge)
  const missing = merging ? merge.missingReview : undefined
  const mergeNow = useMergeWithoutReview(computerId, merge?.taskId, repoId, merge?.url ?? '')
  const mergeLabel = merge && (merging || merge.state === 'merged') ? mergeWaitLabel(merge) : null
  const rerun = item.rerun
  const rerunLabel = rerun && item.state !== 'dismissed' ? checksRerunLabel(rerun) : null
  const rerunWaits = item.state === 'posted' && rerun?.state === 'waiting'
  const rerunNote = rerun && say(rerun.note.text, rerun.note.values)
  // Ramu acts on it once the checks get there.
  const held = merging || rerunWaits
  const words = say(title.text, title.values)
  const mergeNote = merge && say(merge.note.text, merge.note.values)
  // Checks that belong to another service are no failure: their row says where to re-run them, quietly.
  const problem = item.error && rerunLabel?.tone !== 'muted' ? (mergeNote ?? rerunNote ?? say(item.error)) : ''
  const editor = editing && open && body !== null
  const state = rerunLabel
    ? say(rerunLabel.text)
    : item.state === 'waiting' && item.decision
      ? say('Needs your decision')
      : mergeLabel
        ? say(mergeLabel.text)
        : held
          ? say('Waiting for checks')
          : say(STATE_LABEL[item.state])
  const posted = body && !editor ? <Markdown text={body} density="compact" /> : null
  const comments = lineComments.map((comment) => (
    <View key={comment.id}>
      <T size={font.caption} tone="text2">
        {comment.path}:{comment.line}
      </T>
      <Markdown text={pullRequestWriteBody({ kind: 'line-comment', comment }) ?? ''} density="compact" />
    </View>
  ))
  return (
    <TranscriptRow
      label={`${state} · ${words}`}
      alert={!!problem}
      {...(item.state === 'waiting'
        ? { glyph: 'needs-you' as const }
        : { icon: <GitPullRequest size={14} color={c.text2} /> })}
      state={{
        text: state,
        tone: rerunLabel
          ? RERUN_TONE[rerunLabel.tone]
          : mergeLabel
            ? mergeLabel.tone
            : item.state === 'failed'
              ? 'bad'
              : item.state === 'waiting'
                ? 'warn'
                : item.state === 'posted' && !held
                  ? 'good'
                  : 'muted',
      }}
      title={words}
      note={[detail, on].filter(Boolean).join(' · ')}
      ongoing={open || held}
      asks={!!on && item.state === 'waiting'}
      card={!asksAround && item.state !== 'waiting'}
      memoryKey={memoryKey}
      actions={
        !open && item.state === 'posted' && item.undoable ? (
          <RowAction label={say('Undo')} busy={busy} onPress={onUndo} />
        ) : null
      }
      // What waits for the person shows whole, with the choices under the words they are about.
      below={
        open || held ? (
          <View style={{ gap: space.s }}>
            {open && account ? <RowText>{account}</RowText> : null}
            {open ? posted : null}
            {open ? comments : null}
            {editor ? (
              <TextField value={body} onChangeText={onText} multiline accessibilityLabel={say('Text to post')} />
            ) : null}
            {rerunNote && !problem ? (
              <RowText>
                {rerunNote}
                {rerunWaits ? ` ${say('Keep this computer on until then.')}` : ''}
              </RowText>
            ) : null}
            {hold ? <MergeHoldLine hold={hold} /> : null}
            {merging && !hold ? (
              <RowText>
                {mergeNote} {say(mergeWaitLead(merge))}.{missing?.refused ? ` ${say(missing.refused)}` : ''}
              </RowText>
            ) : null}
            {problem ? <ActionError size={font.caption}>{problem}</ActionError> : null}
            <RowActions>
              {held ? (
                <RowAction
                  label={rerunWaits ? say('Cancel re-run') : say('Cancel merge')}
                  busy={busy}
                  onPress={onDismiss}
                />
              ) : null}
              {merge && missing && !missing.refused ? (
                <RowAction
                  label={say(MERGE_WITHOUT_REVIEW)}
                  busy={busy}
                  onPress={() =>
                    confirmMergeWithoutReview(say, missing, () => {
                      onError(null)
                      mergeNow(missing, merge.method, merge.deleteBranch)
                        .catch((error: unknown) => onError(error instanceof Error ? error.message : String(error)))
                        .finally(onChanged)
                    })
                  }
                />
              ) : null}
              {hold && merge ? (
                <MergeHoldActions
                  wait={merge}
                  hold={hold}
                  computerId={computerId}
                  repoId={repoId}
                  onChanged={onChanged}
                  onError={onError}
                >
                  {(actions) =>
                    actions.map((action) => (
                      <RowAction
                        key={action.label}
                        label={action.label}
                        primary={action.primary}
                        busy={busy || action.busy}
                        onPress={action.onPress}
                      />
                    ))
                  }
                </MergeHoldActions>
              ) : null}
              {rerun?.checks?.map(({ name, url }) =>
                url ? (
                  <RowAction
                    key={`${name} ${url}`}
                    label={say('Open {0}', { '0': name })}
                    onPress={() => void openLink(url)}
                  />
                ) : null,
              )}
              {open ? <RowAction label={say('Dismiss')} busy={busy} onPress={onDismiss} /> : null}
              {open && editableWrite(item) && !editing ? (
                <RowAction label={say('Edit')} busy={busy} onPress={onEdit} />
              ) : null}
              {open && item.retry !== false ? (
                <RowAction
                  label={item.state === 'failed' ? say('Try again') : say('Post')}
                  primary
                  busy={busy}
                  onPress={onPost}
                />
              ) : null}
              {openPullRequest}
            </RowActions>
          </View>
        ) : problem ? (
          <ActionError size={font.caption}>{problem}</ActionError>
        ) : rerunNote ? (
          <RowText>{rerunNote}</RowText>
        ) : undefined
      }
    >
      {open || !(account || posted || comments.length) ? null : (
        <>
          {account ? <RowText>{account}</RowText> : null}
          {posted}
          {comments}
          {openPullRequest && !held ? <RowActions>{openPullRequest}</RowActions> : null}
        </>
      )}
    </TranscriptRow>
  )
}
