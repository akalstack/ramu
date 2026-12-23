import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { GitPullRequest } from '../icons'
import type { PullRequestWriteCard, PullRequestWriteItem } from '@ramu/shared/types'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
import { checksRerunLabel } from '@ramu/shared/checksRerun'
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
import { T, TextField } from './ui'
import { RowAction, RowActions, RowText, TranscriptRow, TranscriptRowGroup } from './TranscriptRow'
import { saysChanged } from '../runtime/hostSubscription'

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
  // Stable across store changes, so the card reads once rather than on every streamed update.
  const { invoke, subscribe } = store
  const { c } = useTheme()
  const [card, setCard] = useState<PullRequestWriteCard | null | undefined>(undefined)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(
    () =>
      invoke(computerId, 'forge.writeCard', cardId)
        .then(setCard)
        .catch(() => setCard(null)),
    [invoke, computerId, cardId],
  )
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    void read()
    // The card changes as writes post, on this phone or elsewhere; the host announces it with the thread lists.
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = subscribe(computerId, (...[channel]) => {
      if (!saysChanged(channel, 'workspace:changed')) return
      clearTimeout(timer)
      timer = setTimeout(() => void readRef.current(), 400)
    })
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [read, subscribe, computerId])

  if (card === undefined) return null
  if (card === null)
    return (
      <TranscriptRow
        label={say('This pull request card is gone.')}
        icon={<GitPullRequest size={14} color={c.text2} />}
        title={say('This pull request card is gone.')}
      />
    )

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
  const openPullRequest = <RowAction label={say('Open')} hint={name} onPress={() => void openLink(card.url)} />
  const rows = card.items.map((item) => (
    <WriteRow
      key={item.id}
      item={item}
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
      asks={card.items.some((item) => item.state === 'waiting')}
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
}: {
  item: PullRequestWriteItem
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
      : held
        ? say('Waiting for checks')
        : merge?.state === 'merged'
          ? say('Merged')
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
            {merging ? (
              <RowText>
                {mergeNote} {say('Ramu merges when the checks pass')}.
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
