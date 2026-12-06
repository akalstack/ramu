import { useMemo, useState } from 'react'
import { finishThreads } from '../chat/FinishThreadDialog'
import { pullRequestNeedsReviewer, pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { ChevronRight, CircleCheck, LoaderCircle } from '@/icons'
import {
  blockerTally,
  blockerTallyLine,
  BRIEF_ROWS,
  briefRowHost,
  briefRowLook,
  briefRows,
  finishedSince,
  TALLY_MIN_THREADS,
  type BriefRow,
  type NeedsYouBlocker,
} from '@ramu/shared/needsYou'
import { retryThread, stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { lowMemoryDetail } from '@ramu/shared/resources'
import { Button } from '@/components/desktop-button'
import { BriefMarkIcon, NeedsYouList, NeedsYouRow, TONE_TEXT } from './NeedsYouParts'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { PendingInput } from './PendingInput'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { showPullRequest } from '../git/PullRequestsPage'
import { invokeOn } from '../ipc'
import { timeAgo } from '../Menu'
import { useNeedsYouModel } from './useNeedsYou'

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
    case 'goal-paused':
      return t('Goal paused')
  }
}

interface RowContent {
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
  const [expanded, setExpanded] = useState(false)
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
  const actions = viewOnly ? null : row.kind === 'failure' ? (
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
  ) : row.kind === 'pull-request' && row.chat.pullRequest?.prepared ? (
    // Drafts are checked where they are, never sent from here unseen.
    <Button size="xs" disabled={!online} onClick={open}>
      {t('Review and send')}
    </Button>
  ) : row.kind === 'pull-request' && row.chat.pullRequest && pullRequestNeedsReviewer(row.chat.pullRequest) ? (
    <Button size="xs" disabled={!online} onClick={open}>
      {t('Request review')}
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
    request.choices.options.map((option) => (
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
        {option}
      </Button>
    ))
  ) : request ? (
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
        <>
          <span className={TONE_TEXT[look.tone]}>{content.detail}</span>
          {/* The thread's other reasons, which its own page shows once this one is handled. */}
          {row.more ? ` · ${t('+{0} more', { 0: row.more })}` : ''}
          {where && ` · ${where}`}
        </>
      }
      at={content.at}
      disabled={!online}
      onOpen={open}
      actions={actions || null}
    >
      {expanded && request && <PendingInput sessionId={request.sessionId} />}
    </NeedsYouRow>
  )
}

/**
 * The rows that answer "what needs me?", most urgent first, with what each row says and where it lives, shared by Needs
 * you and the strip on Ramu's home.
 */
function useBriefRows() {
  const { model, hosts, computers, visit } = useNeedsYouModel()
  const rows = useMemo(() => briefRows(model), [model])
  const finished = finishedSince(model, visit)
  const pc = (id: string) => computers?.computers.find((computer) => computer.id === id)
  const data = (id: string) => hosts.find((entry) => entry.id === id)?.data
  const task = (hostId: string, taskId: string) => data(hostId)?.tasks.find((entry) => entry.id === taskId)
  const where = (hostId: string, taskId: string) => {
    const thread = task(hostId, taskId)
    const project = data(hostId)?.projects.find((entry) => entry.id === thread?.projectId)
    // A topic's threads name it, as do Can ask threads from a group with its own topic.
    return [thread?.topic?.title, project?.name, (computers?.computers.length ?? 0) > 1 ? pc(hostId)?.name : '']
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
    const title = task(row.chat.computerId, row.chat.taskId)?.title ?? ''
    const base = { taskId: row.chat.taskId, sessionId: row.chat.sessionId, title, at: row.chat.lastActiveAt }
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
  const keyOf = (row: BriefRow) =>
    JSON.stringify([briefRowHost(row), row.kind, row.kind === 'low-memory' ? '' : row.chat.taskId])
  const view = (row: BriefRow) => {
    const hostId = briefRowHost(row)
    return (
      <HostProvider key={keyOf(row)} hostId={hostId}>
        <BriefRowView
          row={row}
          content={content(row)}
          where={row.kind === 'low-memory' ? '' : where(hostId, row.chat.taskId)}
          online={pc(hostId)?.status === 'connected'}
          onDone={refetch(hostId)}
        />
      </HostProvider>
    )
  }
  return { model, rows, finished, task, view }
}

/** Needs you's first tab: the one list that answers "what needs me?", most urgent first, across every connected host. */
export function Brief() {
  useLanguage()
  const { model, rows, finished, view } = useBriefRows()
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, BRIEF_ROWS)
  return (
    <div className="flex flex-col gap-5">
      {rows.length > 0 ? (
        // The tab already counts these, so the list needs no heading; only facts the count leaves out get a line.
        <section className="flex flex-col gap-2" aria-label={t('Needs you')}>
          {(finished > 0 || model.waiting.length >= TALLY_MIN_THREADS) && (
            <p className="m-0 text-caption text-muted-foreground" role="status">
              {[
                model.waiting.length >= TALLY_MIN_THREADS ? blockerTallyLine(blockerTally(model.waiting), t) : '',
                finished ? t('{0} finished since your last visit.', { 0: finished }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <NeedsYouList>{shown.map(view)}</NeedsYouList>
          {rows.length > shown.length && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start text-caption text-muted-foreground"
              onClick={() => setAll(true)}
            >
              {t('See all')} · {rows.length}
              <ChevronRight size={12} />
            </Button>
          )}
        </section>
      ) : (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleCheck />
            </EmptyMedia>
            <EmptyTitle>{t('You are all caught up')}</EmptyTitle>
            <EmptyDescription>
              {finished
                ? t('{0} finished since your last visit.', { 0: finished })
                : t('Questions, approvals and failures show up here.')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  )
}

/** Ramu's home shows the most urgent few; the rest are one click away on Needs you. */
const HOME_ROWS = 3
const HOME_RUNNING = 3

/**
 * Ramu's home, above the chat: what other threads wait on the person, each answerable in place, then what is running
 * and what finished since the last visit. Absent when nothing is going on, so a quiet day leaves the chat alone.
 */
export function HomeLive({
  className,
  chat,
}: {
  className?: string
  /** The chat shown below: its own requests are answered on their card in it, so they are not listed again here. */
  chat?: { hostId: string; taskId: string }
}) {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const { model, rows: every, finished, task, view } = useBriefRows()
  const rows = chat
    ? every.filter(
        (row) => row.kind === 'low-memory' || briefRowHost(row) !== chat.hostId || row.chat.taskId !== chat.taskId,
      )
    : every
  const running = model.running
  if (!rows.length && !running.length && !finished) return null
  const more = rows.length - HOME_ROWS
  return (
    <section aria-label={t('What is going on')} className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      {rows.length > 0 && <NeedsYouList label={t('Needs you')}>{rows.slice(0, HOME_ROWS).map(view)}</NeedsYouList>}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-caption text-muted-foreground">
        {more > 0 && (
          <Button variant="ghost" size="xs" onClick={() => ws.setSidebar('needs-you')}>
            {t(more === 1 ? '1 more needs you' : '{0} more need you', { 0: more })}
            <ChevronRight data-icon="inline-end" />
          </Button>
        )}
        {running.slice(0, HOME_RUNNING).map((chat) => {
          const title = task(chat.computerId, chat.taskId)?.title || t('Untitled thread')
          return (
            <Button
              key={chat.id}
              variant="ghost"
              size="xs"
              className="max-w-[260px]"
              title={t('Running: {0}', { 0: title })}
              onClick={() => select(chat.computerId, { kind: 'task', taskId: chat.taskId })}
            >
              <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden />
              <span className="min-w-0 truncate">{title}</span>
              <span className="tabular-nums opacity-70">{timeAgo(chat.lastActiveAt)}</span>
            </Button>
          )
        })}
        {running.length > HOME_RUNNING && (
          <Button variant="ghost" size="xs" onClick={() => ws.setSidebar('work')}>
            {t('+{0} running', { 0: running.length - HOME_RUNNING })}
          </Button>
        )}
        {finished > 0 && (
          <Button variant="ghost" size="xs" onClick={() => ws.setSidebar('work')}>
            <CircleCheck data-icon="inline-start" className="text-good" aria-hidden />
            {t(finished === 1 ? '1 finished since your last visit' : '{0} finished since your last visit', {
              0: finished,
            })}
          </Button>
        )}
      </div>
    </section>
  )
}
