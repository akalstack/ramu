import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { GitPullRequest, Undo2 } from '../icons'
import type { PullRequestWriteCard, PullRequestWriteItem } from '@ramu/shared/types'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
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
import { Button, Card, Divider, T, TextField } from './ui'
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
    <Card style={{ marginVertical: space.s, padding: space.m, gap: space.s }}>
      <Pressable
        accessibilityRole="link"
        onPress={() => void openLink(card.url)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
      >
        <GitPullRequest size={16} color={c.text} />
        <T size={font.cardTitle} weight="600" numberOfLines={1} style={{ flex: 1 }}>
          #{card.number} {card.title}
        </T>
      </Pressable>
      <T size={font.caption} tone="text2">
        {card.account
          ? say('Posts on {0} as {1}', { '0': FORGE_NAMES[card.service], '1': card.account })
          : say('Posts on {0}', { '0': FORGE_NAMES[card.service] })}
        {card.role === 'reviewer' ? ` · ${say('someone else’s pull request')}` : ''}
      </T>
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
      {waiting.length > 1 ? (
        <>
          <Divider />
          <View style={{ flexDirection: 'row', gap: space.s }}>
            <Button
              size="sm"
              title={say('Dismiss all')}
              kind="ghost"
              disabled={busy}
              onPress={() => void run(() => invoke(computerId, 'forge.dismissWrites', card.id))}
            />
            <Button
              size="sm"
              title={say('Post all')}
              disabled={busy}
              style={{ flex: 1 }}
              onPress={() => void post(waiting.map((item) => item.id))}
            />
          </View>
        </>
      ) : null}
    </Card>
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
  return (
    <View style={{ gap: space.s }}>
      <Divider />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' }}>
        <T size={font.cardTitle} weight="600">
          {say(title.text, title.values)}
        </T>
        {detail ? (
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {detail}
          </T>
        ) : null}
        <T
          size={font.caption}
          tone={item.state === 'failed' ? 'bad' : item.state === 'posted' && !held ? 'ok' : 'text2'}
          style={{ marginLeft: 'auto' }}
        >
          {item.state === 'waiting' && item.decision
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
      {item.error ? (
        <ActionError size={font.caption}>
          {merge ? say(merge.note.text, merge.note.values) : say(item.error)}
        </ActionError>
      ) : null}
      {held ? (
        <Button size="sm" title={say('Cancel merge')} kind="secondary" disabled={busy} onPress={onDismiss} />
      ) : null}
      {open ? (
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Button size="sm" title={say('Dismiss')} kind="ghost" disabled={busy} onPress={onDismiss} />
          {editableWrite(item) && !editing ? (
            <Button size="sm" title={say('Edit')} kind="secondary" disabled={busy} onPress={onEdit} />
          ) : null}
          {item.retry === false ? null : (
            <Button
              size="sm"
              title={item.state === 'failed' ? say('Try again') : say('Post')}
              disabled={busy}
              style={{ flex: 1 }}
              onPress={onPost}
            />
          )}
        </View>
      ) : item.state === 'posted' && item.undoable ? (
        <Button size="sm" title={say('Undo')} icon={Undo2} kind="secondary" disabled={busy} onPress={onUndo} />
      ) : null}
    </View>
  )
}
