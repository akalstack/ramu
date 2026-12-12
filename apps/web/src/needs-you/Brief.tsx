import { useContext, useMemo, useState } from 'react'
import { Textarea } from '@/components/desktop-input'
import { finishThreads } from '../chat/FinishThreadDialog'
import { pullRequestNeedsReviewer, pullRequestRowDetail } from '@ramu/shared/pullRequests'
import {
  briefRowHost,
  briefRowLook,
  briefRows,
  isHostRow,
  type BriefRow,
  type NeedsYouBlocker,
} from '@ramu/shared/needsYou'
import { retryThread, stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { cpuCauseDetail, lowMemoryDetail, stopThreadResources } from '@ramu/shared/resources'
import { lowDiskDetail } from '@ramu/shared/storage'
import { openResources } from '../chat/ResourcesStatus'
import { Button } from '@/components/desktop-button'
import { BriefMarkIcon, NeedsYouDetail, NeedsYouRow, BRIEF_TONE_TEXT } from './NeedsYouParts'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { PendingInput } from './PendingInput'
import { ActionPlaceButton } from '../chat/ActionPlaceButton'
import { actionAnswerLabel } from '../chat/QuestionCard'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { showPullRequest } from '../git/PullRequestsPage'
import { invokeOn } from '../ipc'
import { useNeedsYouModel } from './useNeedsYou'
import { repoOfUrl } from '@ramu/shared/needsYou'
import { quietWhy } from './GoneQuiet'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

export function blockerLabel(blocker: NeedsYouBlocker): string {
  const count = blocker.count ?? 1
  switch (blocker.kind) {
    case 'approval':
      return t(count === 1 ? '1 approval needed' : '{0} approvals needed', { 0: count })
    case 'connector':
      return t(count === 1 ? 'Sign in to 1 connector' : 'Sign in to {0} connectors', { 0: count })
    case 'question':
      return t(count === 1 ? '1 question to answer' : '{0} questions to answer', { 0: count })
    case 'verification-failed':
      return blocker.reason ? t('Goal check failed: {0}', { 0: blocker.reason }) : t('Goal check failed')
    case 'goal-blocked':
      return blocker.reason ? t('Goal blocked: {0}', { 0: blocker.reason }) : t('Goal blocked')
    case 'turn-limit':
      return t('Goal reached its turn limit')
  }
}

export interface RowContent {
  taskId?: string
  sessionId?: string | null
  /** The request Open scrolls to, in `sessionId`. */
  requestId?: string
  /** The place in `sessionId`'s transcript Open scrolls to, when the row is about one turn. */
  sourceSeq?: number
  /** A pull request whose next step is yours opens in its own review, not in the thread. */
  pullRequest?: { url: string; closed: boolean; askReviewers: boolean }
  title: string
  detail: string
  /** When it last changed, for the row's age. */
  at?: number
  /** Why it has gone quiet, when it has: “Waiting on you for 2 days · since 5 Dec”. */
  quiet?: string
  /** Where a rule learned from this row applies, by name. */
  label?: string
}

function BriefRowView({
  row,
  content,
  where,
  online,
  onDone,
}: {
  row: BriefRow
  content: RowContent
  where: string
  online: boolean
  onDone: () => void
}) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const viewOnly = useViewOnly()
  const { select, activeHost } = useHostSelection()
  const ws = useWorkspace()
  const [busy, setBusy] = useState(false)
  // Stopping the busiest thread may end a turn in progress, so it asks once more.
  const [confirmStop, setConfirmStop] = useState(false)
  // In the detail pane a question's answer form is open from the start, and its header already says where it is.
  const detail = useContext(NeedsYouDetail)
  const [expanded, setExpanded] = useState(detail)
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .then(onDone, (error) => notifyError(errorText(error)))
      .finally(() => setBusy(false))
  }
  // A row opens where its next step is: the request or the pull request's review. A failure
  // opens its thread, which ends on the error with Retry beside it; a row about no one thread opens Work's threads.
  const open = () =>
    content.pullRequest && hostId === activeHost
      ? showPullRequest(ws, content.pullRequest.url, content.pullRequest.closed, content.pullRequest.askReviewers)
      : content.taskId
        ? select(hostId, {
            kind: 'task',
            taskId: content.taskId,
            ...(content.sessionId ? { sessionId: content.sessionId } : {}),
            ...(content.sessionId && content.requestId ? { requestId: content.requestId } : {}),
            ...(content.sessionId && content.sourceSeq !== undefined && !content.requestId
              ? { sourceSeq: content.sourceSeq }
              : {}),
          })
        : ws.setSidebar('work')
  const request =
    row.kind === 'blocker' && (row.blocker.kind === 'approval' || row.blocker.kind === 'question')
      ? row.chat.inputSummary?.requests[0]
      : undefined
  const disabled = busy || !online
  const busyThread = row.kind === 'overloaded' ? row.busy.overload.thread : undefined
  // In the detail pane the open question or form is the whole step: it shows the request once, with its own options,
  // Send and Dismiss, so nothing beside it repeats them.
  const answering = detail && !!request
  // A goal's own stops: a blocked goal resumes when the person's reply reaches the thread; one at its turn limit
  // continues with a fresh count or finishes with the thread.
  const goal =
    row.kind === 'blocker' && row.chat.sessionId
      ? { sessionId: row.chat.sessionId, taskId: row.chat.taskId, kind: row.blocker.kind }
      : null
  const goalSession = goal?.sessionId ?? null
  const blockedGoal = goal?.kind === 'goal-blocked'
  const atTurnLimit = goal?.kind === 'turn-limit'
  const actions =
    viewOnly || answering ? null : row.kind === 'failure' ? (
      <>
        <Button
          size="xs"
          disabled={disabled}
          onClick={() => run(() => retryThread(invokeOn as unknown as Invoke, { hostId, taskId: row.chat.taskId }))}
        >
          {t('Retry')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={() => run(() => finishThreads(invoke, [row.chat.taskId]))}
        >
          {t('Mark done')}
        </Button>
      </>
    ) : row.kind === 'low-memory' ? (
      row.memory.low.idleThreads.length > 0 && (
        <Button
          size="xs"
          disabled={disabled}
          onClick={() => run(() => stopIdleThreads(invokeOn as unknown as Invoke, hostId, row.memory.low.idleThreads))}
        >
          {t('Stop idle')}
        </Button>
      )
    ) : row.kind === 'low-disk' ? (
      <Button size="xs" disabled={!online} onClick={() => openResources(hostId)}>
        {t('Free up space')}
      </Button>
    ) : row.kind === 'overloaded' ? (
      <>
        {/* Stop is offered only for a thread that keeps the host busy; other apps are not Ramu's to stop. */}
        {busyThread && (
          <Button
            size="xs"
            variant={confirmStop ? 'destructive' : 'default'}
            disabled={disabled}
            title={t('Stop everything {0} left running', { 0: content.title })}
            onBlur={() => setConfirmStop(false)}
            onClick={() =>
              confirmStop
                ? run(() => stopThreadResources(invokeOn as unknown as Invoke, hostId, busyThread))
                : setConfirmStop(true)
            }
          >
            {confirmStop ? t('Stop?') : t('Stop')}
          </Button>
        )}
        <Button variant="ghost" size="xs" disabled={!online} onClick={() => openResources(hostId)}>
          {t('Resources')}
        </Button>
      </>
    ) : row.kind === 'pull-request' && row.chat.pullRequest?.prepared ? (
      // Drafts are checked where they are, never sent from here unseen.
      <Button size="xs" disabled={!online} onClick={open}>
        {t('Review and send')}
      </Button>
    ) : row.kind === 'pull-request' && row.chat.pullRequest && pullRequestNeedsReviewer(row.chat.pullRequest) ? (
      <Button size="xs" disabled={!online} onClick={open}>
        {t('Request review')}
      </Button>
    ) : goal && atTurnLimit ? (
      <>
        <Button
          size="xs"
          disabled={disabled}
          onClick={() => run(() => invoke('agent.goal.control', goal.sessionId, 'resume'))}
        >
          {t('Continue')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={() => run(() => finishThreads(invoke, [goal.taskId]))}
        >
          {t('Mark done')}
        </Button>
      </>
    ) : blockedGoal && !detail ? (
      <Button variant="secondary" size="xs" disabled={!online} onClick={() => setExpanded((value) => !value)}>
        {expanded ? t('Hide') : t('Reply')}
      </Button>
    ) : request?.kind === 'approval' ? (
      <Button
        size="xs"
        disabled={disabled}
        onClick={() =>
          run(() => invoke('agent.replyPermission', request.sessionId, request.requestId, true, undefined, 'once'))
        }
      >
        {t('Allow once')}
      </Button>
    ) : request?.choices ? (
      <>
        {request.open && content.taskId && (
          <ActionPlaceButton
            size="xs"
            place={request.open}
            taskId={content.taskId}
            ws={hostId === activeHost ? ws : null}
            showThread={open}
          />
        )}
        {request.choices.options.map((option) => (
          <Button
            key={option}
            variant="secondary"
            size="xs"
            disabled={disabled}
            onClick={() =>
              run(() =>
                invoke('agent.replyQuestion', request.sessionId, request.requestId, { [request.choices!.key]: option }),
              )
            }
          >
            {request.open ? actionAnswerLabel(option) : option}
          </Button>
        ))}
      </>
    ) : request && !detail ? (
      <Button variant="secondary" size="xs" disabled={!online} onClick={() => setExpanded((value) => !value)}>
        {expanded ? t('Hide') : t('Answer')}
      </Button>
    ) : null
  const look = briefRowLook(row)
  // The row opens its thread; actions beside it finish the step without leaving Needs you.
  return (
    <NeedsYouRow
      mark={<BriefMarkIcon mark={look.mark} tone={look.tone} />}
      title={content.title}
      meta={
        answering ? null : (
          <>
            <span className={detail ? undefined : BRIEF_TONE_TEXT[look.tone]}>{content.detail}</span>
            {/* The thread's other reasons, which its own page shows once this one is handled. */}
            {row.more ? ` · ${t('+{0} more', { 0: row.more })}` : ''}
            {content.quiet && ` · ${content.quiet}`}
            {where && !detail && ` · ${where}`}
          </>
        )
      }
      metaTitle={content.detail}
      at={content.at}
      disabled={!online}
      onOpen={open}
      actions={actions || null}
    >
      {expanded && request && <PendingInput sessionId={request.sessionId} taskId={content.taskId} />}
      {expanded && blockedGoal && !viewOnly && (
        <GoalReply sessionId={goalSession!} disabled={disabled} onSent={(sent) => run(() => sent)} />
      )}
    </NeedsYouRow>
  )
}

/**
 * The reply a blocked goal waits for, sent to its thread as the person's message, which resumes the goal there. The
 * agent's reason is the row's line above it, so the box asks nothing of its own.
 */
function GoalReply({
  sessionId,
  disabled,
  onSent,
}: {
  sessionId: string
  disabled: boolean
  onSent: (sent: Promise<unknown>) => void
}) {
  const { invoke } = useHost()
  const [text, setText] = useState('')
  const send = () => {
    const message = text.trim()
    if (!message || disabled) return
    onSent(invoke('agent.submit', sessionId, message, 'queue', [], []).then(() => setText('')))
  }
  return (
    <div className="mt-2 flex max-w-[560px] flex-col gap-2">
      <Textarea
        className="min-h-[64px] resize-y"
        rows={2}
        maxLength={100_000}
        value={text}
        placeholder={t('Reply to continue the goal')}
        aria-label={t('Reply to continue the goal')}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            send()
          }
        }}
      />
      <div>
        <Button size="sm" disabled={disabled || !text.trim()} onClick={send}>
          {t('Send')}
        </Button>
      </div>
    </div>
  )
}

/** The rows that answer "what needs me?", most urgent first, with what each row says and where it lives. */
export function useBriefRows() {
  const { model, hosts, computers } = useNeedsYouModel({ everyHost: true })
  const rows = useMemo(() => briefRows(model), [model])
  const lastSeen = useMemo(() => briefRows(model.offline), [model])
  const pc = (id: string) => computers?.computers.find((computer) => computer.id === id)
  const data = (id: string) => hosts.find((entry) => entry.id === id)?.data
  const task = (hostId: string, taskId: string) => data(hostId)?.tasks.find((entry) => entry.id === taskId)
  const where = (hostId: string, taskId: string) => {
    const thread = task(hostId, taskId)
    const project = data(hostId)?.projects.find((entry) => entry.id === thread?.projectId)
    // A chat app conversation's thread has no project, so its chat app names where it lives.
    return [project?.name ?? thread?.channel?.name, (computers?.computers.length ?? 0) > 1 ? pc(hostId)?.name : '']
      .filter(Boolean)
      .join(' · ')
  }
  const content = (row: BriefRow): RowContent => {
    if (row.kind === 'low-memory') {
      const { computerId, low } = row.memory
      const host = pc(computerId)?.name ?? ''
      return {
        title: t('{0} is low on memory', { 0: host }),
        detail: lowMemoryDetail(low)
          .map((line) => t(line.text, line.values))
          .join(' · '),
      }
    }
    if (row.kind === 'low-disk') {
      const { computerId, low } = row.disk
      return {
        title: t('{0} is almost out of disk space', { 0: pc(computerId)?.name ?? '' }),
        detail: lowDiskDetail(low)
          .map((line) => t(line.text, line.values))
          .join(' · '),
      }
    }
    if (row.kind === 'overloaded') {
      const { computerId, overload, title } = row.busy
      const detail = cpuCauseDetail(overload, title || t('A thread'))
      return {
        ...(overload.thread ? { taskId: overload.thread.taskId } : {}),
        title: t('{0} is overloaded', { 0: pc(computerId)?.name ?? '' }),
        detail: t(detail.text, detail.values),
      }
    }
    const thread = task(row.chat.computerId, row.chat.taskId)
    const title = thread?.title ?? ''
    const gone = model.quietOnRows.get(`${row.chat.computerId}:${row.chat.taskId}`)
    const repo = row.kind === 'pull-request' ? repoOfUrl(row.chat.pullRequest!.url) : ''
    const label = repo || data(row.chat.computerId)?.projects.find((entry) => entry.id === thread?.projectId)?.name
    const base = {
      taskId: row.chat.taskId,
      sessionId: row.chat.sessionId,
      title,
      at: row.chat.lastActiveAt,
      ...(gone ? { quiet: quietWhy(gone) } : {}),
      ...(label ? { label } : {}),
    }
    if (row.kind === 'failure') return { ...base, detail: t('Failed') }
    if (row.kind === 'pull-request') {
      const pr = row.chat.pullRequest!
      return {
        ...base,
        detail: pullRequestRowDetail(pr, t),
        pullRequest: { url: pr.url, closed: pr.state !== 'open', askReviewers: pullRequestNeedsReviewer(pr) },
      }
    }
    const request = row.chat.inputSummary?.requests[0]
    // A helper's request belongs to the helper's session; Open goes there and to the request itself.
    return {
      ...base,
      ...(request ? { sessionId: request.sessionId, requestId: request.requestId } : {}),
      detail: request?.title || blockerLabel(row.blocker),
    }
  }
  const refetch = (hostId: string) => () => void hosts.find((entry) => entry.id === hostId)?.refetch()
  const keyOf = (row: BriefRow) => JSON.stringify([briefRowHost(row), row.kind, isHostRow(row) ? '' : row.chat.taskId])
  const view = (row: BriefRow) => {
    const hostId = briefRowHost(row)
    return (
      <HostProvider key={keyOf(row)} hostId={hostId}>
        <BriefRowView
          row={row}
          content={content(row)}
          where={isHostRow(row) ? '' : where(hostId, row.chat.taskId)}
          online={pc(hostId)?.status === 'connected'}
          onDone={refetch(hostId)}
        />
      </HostProvider>
    )
  }
  const quietWhere = (hostId: string, item: { taskId?: string; mailbox?: string }) =>
    item.taskId
      ? where(hostId, item.taskId)
      : [item.mailbox, (computers?.computers.length ?? 0) > 1 ? pc(hostId)?.name : ''].filter(Boolean).join(' · ')
  return { model, rows, lastSeen, view, quietWhere, content, where, keyOf }
}

/** One thread row's step for Needs you's detail pane, found by `useBriefRows().keyOf`; nothing once it is dealt with. */
export function BriefDetail({ rowKey }: { rowKey: string }) {
  useLanguage()
  const { rows, lastSeen, view, keyOf } = useBriefRows()
  const row = [...rows, ...lastSeen].find((entry) => keyOf(entry) === rowKey)
  return row ? view(row) : null
}
