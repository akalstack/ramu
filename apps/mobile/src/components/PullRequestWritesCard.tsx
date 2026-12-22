import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { GitPullRequest, Undo2 } from '../icons'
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
import { Divider, T, TextField } from './ui'
import { CardAction, CardActions, CardBody, CardHeader, TranscriptCard } from './TranscriptCard'
import { saysChanged } from '../runtime/hostSubscription'

const STATE_LABEL = {
  waiting: 'Waiting for you',
  posted: 'Posted',
  failed: 'Failed',
  dismissed: 'Dismissed',
  undone: 'Undone',
} as const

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
      <T size={font.caption} tone="text2" style={{ marginVertical: space.s }}>
        {say('This pull request card is gone.')}
      </T>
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

  return (
    <TranscriptCard label={`#${card.number} ${card.title}`}>
      <CardHeader
        icon={<GitPullRequest size={16} color={c.text2} />}
        title={`#${card.number} ${card.title}`}
        meta={
          (card.account
            ? say('Posts on {0} as {1}', { '0': FORGE_NAMES[card.service], '1': card.account })
            : say('Posts on {0}', { '0': FORGE_NAMES[card.service] })) +
          (card.role === 'reviewer' ? ` · ${say('someone else’s pull request')}` : '')
        }
        onPress={() => void openLink(card.url)}
      />
      <CardBody>
        <View style={{ paddingLeft: 16 + space.s, gap: space.s }}>
          {card.items.map((item) => (
            <WriteRow
              key={item.id}
              item={item}
              busy={busy}
              editing={editing === item.id}
              text={edits[item.id]}
              onEdit={() => setEditing(item.id)}
              onText={(value) => setEdits((current) => ({ ...current, [item.id]: value }))}
              onPost={() => void post([item.id])}
              onDismiss={() => void run(() => invoke(computerId, 'forge.dismissWrites', card.id, [item.id]))}
              onUndo={() => void run(() => invoke(computerId, 'forge.undoWrite', card.id, item.id))}
            />
          ))}
          {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        </View>
      </CardBody>
      {waiting.length > 1 ? (
        <CardActions align="end">
          <CardAction
            label={say('Dismiss all')}
            busy={busy}
            onPress={() => void run(() => invoke(computerId, 'forge.dismissWrites', card.id))}
          />
          <CardAction
            label={say('Post all')}
            primary
            busy={busy}
            onPress={() => void post(waiting.map((item) => item.id))}
          />
        </CardActions>
      ) : null}
    </TranscriptCard>
  )
}

function WriteRow({
  item,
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
  const held = merge?.state === 'waiting'
  const rerun = item.rerun
  const rerunLabel = rerun && item.state !== 'dismissed' ? checksRerunLabel(rerun) : null
  const rerunWaits = !!rerun && item.state === 'posted' && rerun.state === 'waiting'
  const tone = rerunLabel?.tone ?? (item.state === 'failed' ? 'bad' : item.state === 'posted' && !held ? 'ok' : 'muted')
  const why = (merge ?? rerun)?.note
  return (
    <View style={{ gap: space.s }}>
      <Divider />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' }}>
        <T size={font.control} weight="600">
          {say(title.text, title.values)}
        </T>
        {detail ? (
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {detail}
          </T>
        ) : null}
        <T size={font.caption} tone={tone === 'muted' ? 'text2' : tone} style={{ marginLeft: 'auto' }}>
          {rerunLabel
            ? say(rerunLabel.text)
            : item.state === 'waiting' && item.decision
              ? say('Needs your decision')
              : held
                ? say('Waiting for checks')
                : merge?.state === 'merged'
                  ? say('Merged')
                  : say(STATE_LABEL[item.state])}
        </T>
      </View>
      {editing && open && body !== null ? (
        <TextField value={body} onChangeText={onText} multiline accessibilityLabel={say('Text to post')} />
      ) : body ? (
        <Markdown text={body} density="compact" />
      ) : null}
      {lineComments.map((comment) => (
        <View key={comment.id} style={{ borderLeftWidth: 2, borderLeftColor: c.line, paddingLeft: space.s }}>
          <T size={font.caption} tone="text2">
            {comment.path}:{comment.line}
          </T>
          <Markdown text={pullRequestWriteBody({ kind: 'line-comment', comment }) ?? ''} density="compact" />
        </View>
      ))}
      {held ? (
        <T size={font.caption} tone="text2">
          {say(merge.note.text, merge.note.values)} {say('Ramu merges when the checks pass')}.
        </T>
      ) : null}
      {rerun && tone !== 'bad' ? (
        <T size={font.caption} tone="text2">
          {say(rerun.note.text, rerun.note.values)}
          {rerunWaits ? ` ${say('Keep this computer on until then.')}` : ''}
        </T>
      ) : null}
      {item.error && tone === 'bad' ? (
        <ActionError size={font.caption}>{why ? say(why.text, why.values) : say(item.error)}</ActionError>
      ) : null}
      {held || rerunWaits || rerun?.checks?.length || open || (item.state === 'posted' && item.undoable) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', marginRight: -space.s }}>
          {held ? <CardAction label={say('Cancel merge')} busy={busy} onPress={onDismiss} /> : null}
          {rerunWaits ? <CardAction label={say('Cancel re-run')} busy={busy} onPress={onDismiss} /> : null}
          {rerun?.checks?.map(({ name, url }) =>
            url ? (
              <CardAction
                key={`${name} ${url}`}
                label={say('Open {0}', { '0': name })}
                onPress={() => void openLink(url)}
              />
            ) : null,
          )}
          {open ? <CardAction label={say('Dismiss')} busy={busy} onPress={onDismiss} /> : null}
          {open && editableWrite(item) && !editing ? (
            <CardAction label={say('Edit')} busy={busy} onPress={onEdit} />
          ) : null}
          {open && item.retry !== false ? (
            <CardAction
              label={item.state === 'failed' ? say('Try again') : say('Post')}
              primary
              busy={busy}
              onPress={onPost}
            />
          ) : null}
          {!open && item.state === 'posted' && item.undoable ? (
            <CardAction label={say('Undo')} icon={Undo2} busy={busy} onPress={onUndo} />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
