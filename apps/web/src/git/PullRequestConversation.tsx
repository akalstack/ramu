import { useState } from 'react'
import { keptPullRequestRead } from './keptPullRequests'
import { useQuery } from '@tanstack/react-query'
import { Pencil, SmilePlus, Trash2 } from '@/icons'
import type { ForgeService, PullRequestReaction, PullRequestWrite } from '@ramu/shared/types'
import { PULL_REQUEST_REACTIONS, supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import { REACTION_EMOJI } from '@ramu/shared/pullRequestWriteText'
import { Textarea } from '@/components/desktop-input'
import { Button } from '@/components/desktop-button'
import { Pill } from '@/components/tone'
import { LoadingLine } from '@/components/loading-line'
import { Menu } from '../Menu'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { cn } from 'cn'
import { conversationWithWrites, isSendingComment, writePlace } from '@ramu/shared/shownWrites'
import { changeKept, useKeptState } from '../lib/folds'
import { shownWrites, useShownWrites } from './shownWrites'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { CommentSourceTag } from './ReviewThread'

/** One action the person takes on a pull request, through the same server call an agent's card posts with. */
function usePullRequestWrite(taskId: string, repoId: string, url: string, onDone: () => Promise<unknown>) {
  const { invoke, id } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Shows at once; one the service refuses goes away again and says why. */
  const write = async (change: PullRequestWrite) => {
    const hide = shownWrites.show(writePlace(id, url), change)
    setBusy(true)
    setError(null)
    try {
      await invoke('forge.pullRequestWrite', taskId, repoId, url, change)
      void onDone().finally(hide)
      return true
    } catch (e) {
      hide()
      setError(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { write, busy, error }
}

/** A reaction picker for one comment, offering only what the service has. */
export function ReactionMenu({
  service,
  disabled,
  onReact,
}: {
  service: ForgeService
  disabled: boolean
  onReact: (reaction: PullRequestReaction) => void
}) {
  const reactions = PULL_REQUEST_REACTIONS[service]
  if (!reactions.length) return null
  return (
    <Menu
      label={t('Add a reaction')}
      icon={<SmilePlus size={13} aria-hidden="true" />}
      disabled={disabled}
      items={reactions.map((reaction) => ({
        key: reaction,
        label: REACTION_EMOJI[reaction],
        onSelect: () => onReact(reaction),
      }))}
    />
  )
}

/** The comments on the pull request itself, the person's own editable, and a box to add one. */
export function PullRequestConversation({
  taskId,
  repoId,
  url,
  service,
  open,
  viewer,
}: {
  taskId: string
  repoId: string
  url: string
  service: ForgeService
  open: boolean
  /** The account in use, which a comment shows as while it is on its way. */
  viewer: string | null
}) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const comments = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestConversation', taskId, repoId, url),
    queryFn: () => call('forge.pullRequestConversation', taskId, repoId, url),
    ...keptPullRequestRead(host.id, 'forge.pullRequestConversation', taskId, repoId, url),
  })
  const { refetch } = comments
  const { write, busy, error } = usePullRequestWrite(taskId, repoId, url, () => refetch())
  const draftKey = `pull-request-comment:${url}`
  const [draft, setDraft] = useKeptState(draftKey, '')
  const send = async () => {
    setDraft('')
    if (await write({ kind: 'comment', body: draft })) return
    // The words come back, before anything typed since; also when the pull request was left meanwhile.
    const restore = (now: string) => (now.trim() ? `${draft}\n\n${now}` : draft)
    changeKept(draftKey, '', restore)
    setDraft(restore)
  }
  const shown = useShownWrites()
  const listed = comments.data && conversationWithWrites(comments.data, shown, writePlace(host.id, url), viewer)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const edit = async (change: { id: string; body: string }) => {
    setEditing(null)
    // A refused edit opens again with its words.
    if (!(await write({ kind: 'edit-comment', commentId: change.id, body: change.body })))
      setEditing((now) => now ?? change)
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 flex h-6 items-center text-caption font-semibold text-(--text-3)">{t('Comments')}</h3>
      {comments.isPending && <LoadingLine />}
      {comments.isError && <p className="m-0 text-caption text-bad">{errorText(comments.error)}</p>}
      {listed?.map((comment) => (
        <article
          key={comment.id}
          className={cn(
            'flex flex-col gap-1 rounded-(--radius-m) bg-fill p-3',
            isSendingComment(comment) && 'opacity-70',
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5 text-control">
            <span className="min-w-0 truncate font-medium" title={comment.author ?? undefined}>
              {comment.author ?? t('Someone')}
            </span>
            {comment.bot && <Pill size="caption">{t('bot')}</Pill>}
            <CommentSourceTag comment={comment} />
            <span className="ml-auto flex flex-none items-center gap-0.5">
              {isSendingComment(comment) && <span className="text-caption text-(--text-3)">{t('Posting…')}</span>}
              {!isSendingComment(comment) && supportsPullRequest(service, 'reactions') && (
                <ReactionMenu
                  service={service}
                  disabled={busy}
                  onReact={(reaction) => void write({ kind: 'react', commentId: comment.id, reaction, remove: false })}
                />
              )}
              {comment.own && supportsPullRequest(service, 'edit-comment') && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('Edit comment')}
                  title={t('Edit comment')}
                  disabled={busy}
                  onClick={() => setEditing({ id: comment.id, body: comment.body })}
                >
                  <Pencil size={13} />
                </Button>
              )}
              {comment.own && supportsPullRequest(service, 'delete-comment') && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('Delete comment')}
                  title={t('Delete comment')}
                  disabled={busy}
                  onClick={() => void write({ kind: 'delete-comment', commentId: comment.id })}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </span>
          </div>
          {editing?.id === comment.id ? (
            <div className="flex flex-col gap-1.5">
              <Textarea
                value={editing.body}
                aria-label={t('Edit comment')}
                onChange={(event) => setEditing({ id: comment.id, body: event.target.value })}
                className="min-h-24!"
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => setEditing(null)}>
                  {t('Cancel')}
                </Button>
                <Button variant="default" disabled={busy || !editing.body.trim()} onClick={() => void edit(editing)}>
                  {t('Save')}
                </Button>
              </div>
            </div>
          ) : (
            <PullRequestMarkdown>{comment.body}</PullRequestMarkdown>
          )}
        </article>
      ))}
      {open && (
        <div className="flex flex-col gap-1.5">
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label={t('Comment on this pull request')}
            placeholder={t('Comment on this pull request. Markdown works.')}
            className="min-h-20!"
          />
          <div className="flex justify-end">
            <Button
              variant={draft.trim() ? 'default' : 'secondary'}
              disabled={busy || !draft.trim()}
              onClick={() => void send()}
            >
              {t('Comment')}
            </Button>
          </div>
        </div>
      )}
      {error && <p className="m-0 whitespace-pre-wrap text-caption text-bad">{error}</p>}
    </section>
  )
}
