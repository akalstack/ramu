import { ActionError } from './Screen'
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { Pencil, SmilePlus, Trash2 } from '../icons'
import type { ForgeService, PullRequestConversationComment, PullRequestWrite } from '@ramu/shared/types'
import { PULL_REQUEST_REACTIONS, supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import { REACTION_EMOJI } from '@ramu/shared/pullRequestWriteText'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { conversationWithWrites, isSendingComment, writePlace } from '@ramu/shared/shownWrites'
import { shownWrites, useShownWrites } from '../runtime/shownWrites'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { pullRequestCopy } from '../runtime/pullRequestCopy'
import { ThreadReply } from './ThreadReply'
import { Button, Card, IconButton, T, TextField } from './ui'
import { TouchRow } from './TouchRow'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The longest comment the host accepts, so a field never holds more than can be sent. */
const COMMENT_MAX = 20_000

/** A comment's text field, as the new comment and an edit share it. */
export function CommentField(props: {
  value: string
  onChangeText: (text: string) => void
  label: string
  placeholder?: string
}) {
  return (
    <TextField
      value={props.value}
      onChangeText={props.onChangeText}
      multiline
      maxLength={COMMENT_MAX}
      placeholder={props.placeholder}
      accessibilityLabel={props.label}
      style={{ minHeight: 72, maxHeight: 240, textAlignVertical: 'top' }}
    />
  )
}

/** The person's own action on a pull request, through the same call an agent's card posts with. */
export function usePullRequestWrite(computerId: string, taskId: string, repoId: string, url: string) {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Shows at once; one the service refuses goes away again and says why. `after` reads it back. */
  const write = async (change: PullRequestWrite, after?: () => Promise<unknown>) => {
    const hide = shownWrites.show(writePlace(computerId, url), change)
    setBusy(true)
    setError(null)
    try {
      await store.invoke(computerId, 'forge.pullRequestWrite', taskId, repoId, url, change)
      void Promise.resolve(after?.()).finally(hide)
      return true
    } catch (e) {
      hide()
      setError(message(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { write, busy, error }
}

/**
 * A comment's reaction picker, as the desktop's "Add a reaction": one button that opens the reactions the service
 * offers; a service with a single reaction (Azure DevOps's like) shows just that one.
 */
export function ReactionRow({
  service,
  disabled,
  onReact,
}: {
  service: ForgeService
  disabled: boolean
  onReact: (reaction: (typeof PULL_REQUEST_REACTIONS)[ForgeService][number]) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  if (!supportsPullRequest(service, 'reactions')) return null
  const reactions = PULL_REQUEST_REACTIONS[service]
  if (!reactions.length) return null
  const chip = (reaction: (typeof reactions)[number]) => (
    <TouchRow
      height={32}
      key={reaction}
      accessibilityRole="button"
      accessibilityLabel={say('React {0}', { '0': REACTION_EMOJI[reaction] })}
      disabled={disabled}
      onPress={() => {
        setOpen(false)
        onReact(reaction)
      }}
      style={(pressed) => ({
        minWidth: 36,
        minHeight: 32,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : c.fill,
        opacity: disabled ? 0.45 : 1,
      })}
    >
      <T size={font.control}>{REACTION_EMOJI[reaction]}</T>
    </TouchRow>
  )
  if (reactions.length === 1) return <View style={{ flexDirection: 'row' }}>{chip(reactions[0]!)}</View>
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
      <IconButton
        icon={SmilePlus}
        label={say('Add a reaction')}
        tone={open ? 'accent' : 'text2'}
        size={32}
        disabled={disabled}
        onPress={() => setOpen((value) => !value)}
      />
      {open ? reactions.map(chip) : null}
    </View>
  )
}

/** Comments on the pull request itself, the person's own deletable, each answerable, with a box to add one. */
export function PullRequestComments({
  computerId,
  taskId,
  repoId,
  url,
  service,
  canWrite,
  open,
  viewer,
  revision,
}: {
  computerId: string
  taskId: string
  repoId: string
  url: string
  service: ForgeService
  canWrite: boolean
  open: boolean
  /** The account in use, which a comment shows as while it is on its way. */
  viewer: string | null
  /** Changes when the screen reads the pull request again, so the comments follow. */
  revision: number
}) {
  const say = useSay()
  const store = useStore()
  // What this phone last read, shown while the comments are read again.
  const [comments, setComments] = useState<PullRequestConversationComment[] | null>(
    () => pullRequestCopy.read(computerId, 'forge.pullRequestConversation', taskId, repoId, url) ?? null,
  )
  const [readError, setReadError] = useState<string | null>(null)
  const latestStore = useLatestStore()
  // Kept as a draft, so words the service refused are here again also after leaving the pull request.
  const draftKey = `pull-request-comment:${computerId}:${url}`
  const draft = store.drafts[draftKey] ?? ''
  const setDraft = (text: string) => store.setDraft(draftKey, text)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const { write, busy, error } = usePullRequestWrite(computerId, taskId, repoId, url)
  // `invoke` keeps its identity; the store object is new on every change, which would run this again each time.
  const { invoke } = store
  const read = useCallback(
    () =>
      invoke(computerId, 'forge.pullRequestConversation', taskId, repoId, url).then(
        (list) => {
          pullRequestCopy.keep(computerId, 'forge.pullRequestConversation', list, taskId, repoId, url)
          setComments(list)
          setReadError(null)
        },
        (e: unknown) => setReadError(message(e)),
      ),
    [invoke, computerId, taskId, repoId, url],
  )
  useEffect(() => {
    void read()
  }, [read, revision])
  const act = (change: PullRequestWrite) => write(change, read)
  const send = async () => {
    setDraft('')
    if (await act({ kind: 'comment', body: draft })) return
    const now = latestStore().drafts[draftKey] ?? ''
    latestStore().setDraft(draftKey, now.trim() ? `${draft}\n\n${now}` : draft)
  }
  const edit = async (change: { id: string; body: string }) => {
    setEditing(null)
    // A refused edit opens again with its words.
    if (!(await act({ kind: 'edit-comment', commentId: change.id, body: change.body })))
      setEditing((now) => now ?? change)
  }
  const shown = useShownWrites()
  const listed = comments && conversationWithWrites(comments, shown, writePlace(computerId, url), viewer)

  return (
    <View style={{ gap: space.s }}>
      <T size={font.control} weight="600" tone="text2">
        {say('Comments')}
      </T>
      {readError ? (
        <T size={font.caption} tone="bad">
          {readError}
        </T>
      ) : comments === null ? (
        <T tone="text2">{say('Loading…')}</T>
      ) : null}
      {listed?.map((comment) => (
        <Card key={comment.id} style={{ padding: space.m, gap: space.s, opacity: isSendingComment(comment) ? 0.7 : 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.control} weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
              {comment.author ?? say('Someone')}
            </T>
            {comment.bot ? (
              <T size={font.caption} tone="text2">
                {say('bot')}
              </T>
            ) : null}
            <View style={{ flex: 1 }} />
            {isSendingComment(comment) ? (
              <T size={font.caption} tone="text3">
                {say('Posting…')}
              </T>
            ) : null}
            {canWrite && comment.own && supportsPullRequest(service, 'edit-comment') ? (
              <IconButton
                icon={Pencil}
                label={say('Edit comment')}
                tone="text2"
                size={36}
                disabled={busy}
                onPress={() => setEditing({ id: comment.id, body: comment.body })}
              />
            ) : null}
            {canWrite && comment.own && supportsPullRequest(service, 'delete-comment') ? (
              <IconButton
                icon={Trash2}
                label={say('Delete comment')}
                tone="text2"
                size={36}
                disabled={busy}
                onPress={() => void act({ kind: 'delete-comment', commentId: comment.id })}
              />
            ) : null}
          </View>
          {editing?.id === comment.id ? (
            <View style={{ gap: space.s }}>
              <CommentField
                value={editing.body}
                onChangeText={(body) => setEditing({ id: comment.id, body })}
                label={say('Edit comment')}
              />
              <View style={{ flexDirection: 'row', gap: space.s }}>
                <Button
                  kind="secondary"
                  title={say('Cancel')}
                  disabled={busy}
                  style={{ flex: 1 }}
                  onPress={() => setEditing(null)}
                />
                <Button
                  title={say('Save')}
                  disabled={busy || !editing.body.trim()}
                  style={{ flex: 1 }}
                  onPress={() => void edit(editing)}
                />
              </View>
            </View>
          ) : (
            <PullRequestMarkdown name={comment.id} text={comment.body} />
          )}
          {canWrite && !isSendingComment(comment) ? (
            <ReactionRow
              service={service}
              disabled={busy}
              onReact={(reaction) => void act({ kind: 'react', commentId: comment.id, reaction, remove: false })}
            />
          ) : null}
          {canWrite && open && comment.threadId && editing?.id !== comment.id ? (
            // The host says where a reply goes; a service with no threads under these comments quotes it instead.
            <ThreadReply
              draftKey={`thread-reply:${computerId}:${comment.id}`}
              resolved={false}
              resolvable={false}
              disabled={busy}
              label={say('Reply to this comment')}
              note={service === 'github' ? say('Posts a new comment that quotes this one.') : undefined}
              onReply={(body) => act({ kind: 'reply', threadId: comment.threadId!, body })}
            />
          ) : null}
        </Card>
      ))}
      {canWrite && open ? (
        <View style={{ gap: space.s }}>
          <CommentField
            value={draft}
            onChangeText={setDraft}
            label={say('Comment on this pull request')}
            placeholder={say('Comment on this pull request. Markdown works.')}
          />
          <Button title={say('Comment')} disabled={busy || !draft.trim()} onPress={() => void send()} />
        </View>
      ) : null}
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
    </View>
  )
}
