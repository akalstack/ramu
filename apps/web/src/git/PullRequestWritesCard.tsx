import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitPullRequest, Undo2 } from '@/icons'
import type { PullRequestWriteCard, PullRequestWriteItem } from '@ramu/shared/types'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
import { checksRerunLabel } from '@ramu/shared/checksRerun'
import { mergeWaitLabel, mergeWaitLead, onHold } from '@ramu/shared/mergeWait'
import {
  editableWrite,
  pullRequestWriteBody,
  pullRequestWriteDetail,
  pullRequestWriteTitle,
} from '@ramu/shared/pullRequestWriteText'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { queryInvokerFor } from './hostQuery'
import { MergeWithoutReview, useMergeWithoutReview } from './MergeWithoutReview'
import { MergeHoldActions, MergeHoldLine } from './MergeHold'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { TranscriptRow, TranscriptRowGroup } from '../chat/TranscriptRow'

const STATE_LABEL = {
  waiting: () => t('Waiting for you'),
  posted: () => t('Posted'),
  failed: () => t('Failed'),
  dismissed: () => t('Dismissed'),
  undone: () => t('Undone'),
}

const RERUN_TONE = { ok: 'good', bad: 'bad', muted: 'muted' } as const

/**
 * The pull request writes an agent asked for in one turn: exactly what goes out, the account it posts as, and Post,
 * Edit and Dismiss; Undo for what already went out where the service can take it back.
 */
export function PullRequestWritesCard({ cardId }: { cardId: string }) {
  useLanguage()
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.writeCard', cardId),
    queryFn: () => call('forge.writeCard', cardId),
  })
  const { refetch } = query
  useEffect(() => on('workspace:changed', () => void refetch()), [on, refetch])
  const card = query.data
  if (query.isPending) return null
  if (!card)
    return <p className="m-[12px_0] text-caption text-muted-foreground">{t('This pull request card is gone.')}</p>
  return <WritesCard card={card} onChange={() => void refetch()} />
}

function WritesCard({ card, onChange }: { card: PullRequestWriteCard; onChange: () => void }) {
  const { invoke } = useHost()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const waiting = card.items.filter((item) => item.state === 'waiting' || item.state === 'failed')
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
      onChange()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const editList = (ids: string[]) =>
    Object.entries(edits)
      .filter(([itemId]) => ids.includes(itemId))
      .map(([itemId, body]) => ({ itemId, body }))
  const post = (ids: string[]) =>
    run(async () => {
      await invoke('forge.postWrites', card.id, ids, editList(ids))
      setEdits({})
      setEditing(null)
    })

  const link = (
    <a className="text-foreground hover:underline" href={card.url} target="_blank" rel="noreferrer">
      #{card.number} {card.title}
    </a>
  )
  const account =
    (card.account
      ? t('Posts on {0} as {1}', { '0': FORGE_NAMES[card.service], '1': card.account })
      : t('Posts on {0}', { '0': FORGE_NAMES[card.service] })) +
    (card.role === 'reviewer' ? ` · ${t('someone else’s pull request')}` : '')
  const only = card.items.length === 1
  const asks = card.items.some((item) => item.state === 'waiting')
  const rows = card.items.map((item) => (
    <WriteRow
      key={item.id}
      memoryKey={`pull-request-write:${card.id}:${item.id}`}
      item={item}
      repoId={card.repoId}
      on={only && `#${card.number} ${card.title}`}
      about={
        only && (
          <>
            <a className="text-foreground hover:underline" href={card.url} target="_blank" rel="noreferrer">
              {t('Open on {0}', { '0': FORGE_NAMES[card.service] })}
            </a>{' '}
            · {account}
          </>
        )
      }
      asksAround={asks && !only}
      busy={busy}
      editing={editing === item.id}
      text={edits[item.id]}
      onEdit={() => setEditing(item.id)}
      onText={(value) => setEdits((current) => ({ ...current, [item.id]: value }))}
      onPost={() => void post([item.id])}
      onDismiss={() => void run(() => invoke('forge.dismissWrites', card.id, [item.id]))}
      onUndo={() => void run(() => invoke('forge.undoWrite', card.id, item.id))}
      onChanged={onChange}
      onError={setError}
    />
  ))
  const problem = error && (
    <p role="alert" className="m-0 pb-1 pl-8 text-caption text-bad [overflow-wrap:anywhere] whitespace-pre-wrap">
      {error}
    </p>
  )
  if (only)
    return (
      <>
        {rows}
        {problem}
      </>
    )
  return (
    <TranscriptRowGroup
      label={t('Pull request actions')}
      icon={<GitPullRequest />}
      title={link}
      note={account}
      asks={asks}
      cards
      actions={
        waiting.length > 1 && (
          <>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => void run(() => invoke('forge.dismissWrites', card.id))}
            >
              {t('Dismiss all')}
            </Button>
            <Button
              size="xs"
              variant="default"
              disabled={busy}
              onClick={() => void post(waiting.map((item) => item.id))}
            >
              {t('Post all')}
            </Button>
          </>
        )
      }
    >
      {rows}
      {problem}
    </TranscriptRowGroup>
  )
}

/** One write: its state and what it is, its buttons on the right, and the exact words it posts open until it is settled. */
function WriteRow({
  item,
  repoId,
  on,
  about,
  asksAround,
  memoryKey,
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
  repoId: string
  /** The pull request, when no group header above names it. */
  on: string | false
  /** Its link and the account it posts as, likewise. */
  about: ReactNode
  /** It is on a card that asks, which is the surface for its rows. */
  asksAround: boolean
  memoryKey: string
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
  const title = pullRequestWriteTitle(item.write)
  const words = t(title.text, title.values)
  const body = text ?? pullRequestWriteBody(item.write)
  const detail = pullRequestWriteDetail(item.write)
  const open = item.state === 'waiting' || item.state === 'failed'
  const lineComments = item.write.kind === 'review' ? item.write.comments : []
  const merge = item.merge
  const merging = merge?.state === 'waiting'
  const hold = onHold(merge)
  const missing = merging ? merge.missingReview : undefined
  const mergeNow = useMergeWithoutReview(merge?.taskId, repoId, merge?.url ?? '')
  const mergeLabel = merge && (merging || merge.state === 'merged') ? mergeWaitLabel(merge) : null
  const rerun = item.rerun
  const rerunLabel = rerun && item.state !== 'dismissed' ? checksRerunLabel(rerun) : null
  const rerunWaits = item.state === 'posted' && rerun?.state === 'waiting'
  const rerunNote = rerun && t(rerun.note.text, rerun.note.values)
  // Ramu acts on it once the checks get there.
  const held = merging || rerunWaits
  const editor = editing && open && body !== null
  const mergeNote = merge && t(merge.note.text, merge.note.values)
  const heldNote = merging
    ? [mergeNote, `${t(mergeWaitLead(merge))}.`, missing?.refused && t(missing.refused)].filter(Boolean).join(' ')
    : rerunWaits
      ? `${rerunNote} ${t('Keep this computer on until then.')}`
      : ''
  // Checks that belong to another service are no failure: their row says where to re-run them, quietly.
  const problem = item.error && rerunLabel?.tone !== 'muted' ? (mergeNote ?? rerunNote ?? t(item.error)) : ''
  const settledNote = !problem && !held && rerunNote
  return (
    <TranscriptRow
      label={words}
      role={problem ? 'alert' : 'group'}
      {...(item.state === 'waiting' ? { glyph: 'needs-you' as const } : { icon: <GitPullRequest /> })}
      state={{
        text: rerunLabel
          ? t(rerunLabel.text)
          : item.state === 'waiting' && item.decision
            ? t('Needs your decision')
            : mergeLabel
              ? t(mergeLabel.text)
              : held
                ? t('Waiting for checks')
                : STATE_LABEL[item.state](),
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
      line={
        hold
          ? { text: <MergeHoldLine hold={hold} />, tone: 'muted' }
          : held && !problem
            ? { text: heldNote, tone: 'muted', preview: true }
            : undefined
      }
      memoryKey={memoryKey}
      startsOpen={open}
      actions={
        <>
          {open && (
            <>
              <Button variant="ghost" size="xs" disabled={busy} onClick={onDismiss}>
                {t('Dismiss')}
              </Button>
              {editableWrite(item) && !editing && (
                <Button variant="ghost" size="xs" disabled={busy} onClick={onEdit}>
                  {t('Edit')}
                </Button>
              )}
              {item.retry !== false && (
                <Button size="xs" variant="default" disabled={busy} onClick={onPost}>
                  {item.state === 'failed' ? t('Try again') : t('Post')}
                </Button>
              )}
            </>
          )}
          {hold && merge && (
            <MergeHoldActions
              wait={merge}
              hold={hold}
              repoId={repoId}
              size="xs"
              disabled={busy}
              onCancel={onDismiss}
              onChanged={onChanged}
              onError={onError}
            />
          )}
          {held && !hold && (
            <Button variant="ghost" size="xs" disabled={busy} onClick={onDismiss}>
              {rerunWaits ? t('Cancel re-run') : t('Cancel merge')}
            </Button>
          )}
          {merge && missing && (
            <MergeWithoutReview
              missing={missing}
              size="xs"
              disabled={busy}
              onMerge={() => {
                onError(null)
                mergeNow(missing, merge.method, merge.deleteBranch)
                  .catch((error: unknown) => onError(t(errorText(error))))
                  .finally(onChanged)
              }}
            />
          )}
          {item.state === 'posted' && item.undoable && (
            <Button variant="ghost" size="xs" disabled={busy} onClick={onUndo}>
              <Undo2 size={13} aria-hidden="true" />
              {t('Undo')}
            </Button>
          )}
        </>
      }
      below={
        (problem || editor || settledNote) && (
          <>
            {settledNote && (
              <p className="m-0 pb-1 text-caption text-muted-foreground [overflow-wrap:anywhere]">
                {settledNote}
                {rerun?.checks?.map(
                  ({ name, url }) =>
                    url && (
                      <a
                        key={`${name} ${url}`}
                        className="ml-2 text-foreground hover:underline"
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('Open {0}', { '0': name })}
                      </a>
                    ),
                )}
              </p>
            )}
            {problem && <p className="m-0 pb-1 text-caption text-bad [overflow-wrap:anywhere]">{problem}</p>}
            {editor && (
              <Textarea
                value={body}
                onChange={(event) => onText(event.target.value)}
                aria-label={t('Text to post')}
                className="min-h-24"
              />
            )}
          </>
        )
      }
    >
      {(about || (body && !editor) || lineComments.length > 0 || (heldNote && !hold)) && (
        <>
          {about && <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{about}</p>}
          {heldNote && !hold && !problem && (
            <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{heldNote}</p>
          )}
          {body && !editor && <PullRequestMarkdown>{body}</PullRequestMarkdown>}
          {lineComments.map((comment) => (
            <div key={comment.id}>
              <div className="text-caption text-muted-foreground">
                {comment.path}:{comment.line}
              </div>
              <PullRequestMarkdown className="text-caption">
                {pullRequestWriteBody({ kind: 'line-comment', comment }) ?? ''}
              </PullRequestMarkdown>
            </div>
          ))}
        </>
      )}
    </TranscriptRow>
  )
}
