import { useState, type ReactNode } from 'react'
import { Pill } from '@/components/tone'
import { ChevronDown, ChevronRight, FileText, Pencil, Sparkles, Trash2 } from '@/icons'
import { supportsPullRequest, threadStatusChoices } from '@ramu/shared/pullRequestSupport'
import { ownComment } from '@ramu/shared/pullRequestThreadWrites'
import { isSendingComment } from '@ramu/shared/shownWrites'
import type { ForgeService, PullRequestComment, PullRequestThread, PullRequestWrite } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { cn } from 'cn'
import { Menu, timeAgo } from '../Menu'
import { t, useLanguage } from '../i18n'
import { CommentAvatar } from './CommentAvatar'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { ThreadReply } from './ThreadReply'
import { useKeptState } from '../lib/folds'

/** Marks the person's own comments, and the ones Ramu posted as them, so whose words are whose reads at a glance. */
export function CommentSourceTag({ comment }: { comment: Pick<PullRequestComment, 'source'> }) {
  if (comment.source !== 'you' && comment.source !== 'ramu') return null
  return (
    <Pill className="bg-transparent shadow-[inset_0_0_0_1px_var(--line)]">
      {comment.source === 'ramu' ? t('Ramu for you') : t('You')}
    </Pill>
  )
}

function CommentHead({ comment, actions }: { comment: PullRequestComment; actions?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <CommentAvatar name={comment.author} url={comment.avatarUrl} bot={comment.bot} size={18} />
      <span className="min-w-0 truncate text-caption font-semibold text-foreground" title={comment.author ?? undefined}>
        {comment.author ?? t('Someone')}
      </span>
      {comment.bot && <Pill>{t('bot')}</Pill>}
      <CommentSourceTag comment={comment} />
      {!comment.trusted && <span className="flex-none text-caption text-need">{t('From outside the repository')}</span>}
      {comment.createdAt > 0 && (
        <time
          className="flex-none text-caption text-(--text-3)"
          dateTime={new Date(comment.createdAt).toISOString()}
          title={new Date(comment.createdAt).toLocaleString()}
        >
          {timeAgo(comment.createdAt)}
        </time>
      )}
      {actions && <span className="ml-auto flex-none">{actions}</span>}
    </div>
  )
}

function Comment({
  comment,
  actions,
  editing,
}: {
  comment: PullRequestComment
  actions?: ReactNode
  /** The form that stands in for the text while the person edits it. */
  editing?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <CommentHead comment={comment} actions={actions} />
      <div className="min-w-0 pl-[26px]">{editing ?? <PullRequestMarkdown>{comment.body}</PullRequestMarkdown>}</div>
    </div>
  )
}

/**
 * One review thread, the same on the Overview and under its line in Files changed: a header with where it is and
 * Resolve (a resolved thread starts folded to it), the first comment, its replies hung from a line beneath it, and
 * Reply. It reads apart from comments on the pull request itself, which have no location or replies.
 */
export function ReviewThread({
  thread,
  service,
  location = true,
  onWrite,
  commentActions,
  drafted = false,
}: {
  thread: PullRequestThread
  /** The pull request's service, for the closing statuses it has beyond resolved (Azure DevOps's). */
  service?: ForgeService
  /** Show the file and line; under the line itself only the line is needed. */
  location?: boolean
  /** Posts a reply, the thread's status, or an edit or deletion of the person's own comment; absent where they cannot write here. */
  onWrite?: (write: PullRequestWrite) => Promise<boolean>
  commentActions?: (comment: PullRequestComment) => ReactNode
  /** Ramu drafted a reply to it that waits to be checked and sent. */
  drafted?: boolean
}) {
  useLanguage()
  const [open, setOpen] = useKeptState(`review-thread:${thread.id}`, !thread.resolved)
  const [changing, setChanging] = useState(false)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const [first, ...replies] = thread.comments
  const where = thread.path
    ? location
      ? thread.path
      : thread.line
        ? t('Comment on line {0}', { '0': thread.line })
        : t('Comment on this file')
    : t('Review comment')
  // Folded, the header says who started it and how far it went, as the open thread would show.
  const summary = [
    location && thread.path && thread.line ? t('line {0}', { '0': thread.line }) : '',
    !open && first?.author ? first.author : '',
    !open && replies.length ? (replies.length === 1 ? t('1 reply') : t('{0} replies', { '0': replies.length })) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const setStatus = onWrite
    ? (resolve: boolean) =>
        onWrite({ kind: 'thread-status', threadId: thread.id, status: resolve ? 'resolved' : 'active' })
    : undefined
  // Statuses past plain Resolve, such as Azure DevOps's Won't fix, wait in a menu beside it.
  const otherStatuses =
    onWrite && service && !thread.resolved
      ? threadStatusChoices(service, false).filter((c) => c.status !== 'resolved')
      : []
  // The person's own comments, and Ramu's as them, can be edited or deleted where the service allows it.
  const canEdit = !!onWrite && !!service && supportsPullRequest(service, 'edit-comment')
  const canDelete = !!onWrite && !!service && supportsPullRequest(service, 'delete-comment')
  const change = (write: PullRequestWrite) => {
    setChanging(true)
    return onWrite!(write).finally(() => setChanging(false))
  }
  const actionsFor = (comment: PullRequestComment) => {
    const own = ownComment(comment) && editing?.id !== comment.id
    const extra = commentActions?.(comment)
    if (!extra && !(own && (canEdit || canDelete))) return undefined
    return (
      <span className="flex items-center gap-0.5">
        {extra}
        {own && canEdit && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Edit comment')}
            title={t('Edit comment')}
            disabled={changing}
            onClick={() => setEditing({ id: comment.id, body: comment.body })}
          >
            <Pencil size={13} />
          </Button>
        )}
        {own && canDelete && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Delete comment')}
            title={t('Delete comment')}
            disabled={changing}
            onClick={() => void change({ kind: 'delete-comment', commentId: comment.id })}
          >
            <Trash2 size={13} />
          </Button>
        )}
      </span>
    )
  }
  const saveEdit = async (edited: { id: string; body: string }) => {
    setEditing(null)
    // A refused edit opens again with its words.
    if (!(await change({ kind: 'edit-comment', commentId: edited.id, body: edited.body })))
      setEditing((now) => now ?? edited)
  }
  const editorFor = (comment: PullRequestComment) =>
    editing?.id === comment.id ? (
      <div className="flex flex-col gap-1.5">
        <Textarea
          value={editing.body}
          aria-label={t('Edit comment')}
          autoFocus
          onChange={(event) => setEditing({ id: comment.id, body: event.target.value })}
          className="min-h-20!"
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={changing} onClick={() => setEditing(null)}>
            {t('Cancel')}
          </Button>
          <Button
            variant="default"
            disabled={changing || !editing.body.trim() || editing.body === comment.body}
            onClick={() => void saveEdit(editing)}
          >
            {t('Save')}
          </Button>
        </div>
      </div>
    ) : undefined
  return (
    <article className="overflow-hidden rounded-(--radius-m) shadow-[inset_0_0_0_1px_var(--line)]">
      <div className={cn('bg-(--sunken)', open && 'border-b border-(--line)')}>
        <div className="row-fill flex h-[30px] items-center gap-1 pr-1.5">
          <Button
            variant="ghost"
            aria-expanded={open}
            className="row-main h-full min-w-0 flex-1 justify-start gap-2 rounded-none pr-1 pl-3 text-left font-normal"
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRight
              size={12}
              className={cn(
                'flex-none text-(--text-3) transition-transform motion-reduce:transition-none',
                open && 'rotate-90',
              )}
            />
            {location && thread.path && <FileText size={13} className="flex-none text-(--text-3)" aria-hidden="true" />}
            <span className={cn('min-w-0 shrink truncate text-caption text-muted-foreground', location && 'font-mono')}>
              {where}
            </span>
            <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)">{summary}</span>
            {thread.outdated && <Pill>{t('Outdated')}</Pill>}
            {thread.resolved && <Pill>{t('Resolved')}</Pill>}
          </Button>
          {setStatus && thread.resolvable && (
            <Button
              variant="ghost"
              size="sm"
              className="flex-none"
              disabled={changing}
              onClick={() => {
                setChanging(true)
                void setStatus(!thread.resolved).finally(() => setChanging(false))
              }}
            >
              {thread.resolved ? t('Unresolve') : t('Resolve')}
            </Button>
          )}
          {onWrite && thread.resolvable && otherStatuses.length > 0 && (
            <Menu
              label={t('Close thread as…')}
              icon={<ChevronDown size={13} aria-hidden="true" />}
              align="end"
              disabled={changing}
              items={otherStatuses.map((choice) => ({
                key: choice.status,
                label: t(choice.label),
                onSelect: () => {
                  setChanging(true)
                  void onWrite({ kind: 'thread-status', threadId: thread.id, status: choice.status }).finally(() =>
                    setChanging(false),
                  )
                },
              }))}
            />
          )}
        </div>
      </div>
      {open && first && (
        <div className="flex flex-col gap-3 px-3 pt-2.5 pb-2">
          <Comment comment={first} actions={actionsFor(first)} editing={editorFor(first)} />
          {replies.length > 0 && (
            // Replies hang from a line under the first comment's picture, as one conversation.
            <div className="ml-[8px] flex flex-col gap-3 border-l border-(--line) pl-[17px]">
              {replies.map((reply) => (
                <Comment key={reply.id} comment={reply} actions={actionsFor(reply)} editing={editorFor(reply)} />
              ))}
            </div>
          )}
          {onWrite && !isSendingComment(thread) && (
            <div className="pl-[18px]">
              <ThreadReply
                key={thread.id}
                threadId={thread.id}
                resolved={thread.resolved}
                resolvable={thread.resolvable}
                onReply={(body) => onWrite({ kind: 'reply', threadId: thread.id, body })}
                onStatus={setStatus}
                aside={
                  drafted && (
                    <span className="inline-flex min-w-0 items-center gap-1 truncate text-caption text-(--text-3)">
                      <Sparkles size={12} className="flex-none" aria-hidden="true" />
                      {t('Reply drafted by Ramu · check and send')}
                    </span>
                  )
                }
              />
            </div>
          )}
        </div>
      )}
    </article>
  )
}
