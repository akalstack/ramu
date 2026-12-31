import { useContext, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mayUse } from '@ramu/shared/devicePermissions'
import { pairAskText, signInText, type HostSignIn } from '@ramu/shared/hostAsks'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { reviewPairing } from '../settings/PairingRequestDialog'
import { finishThreads } from '../chat/FinishThreadDialog'
import { pullRequestNeedsReviewer } from '@ramu/shared/pullRequests'
import type { HostDestination } from '@ramu/shared/hostOverview'
import {
  failureStep,
  REASON_STEP_LABELS,
  reasonDestination,
  reasonText,
  rowReasons,
} from '@ramu/shared/needsYouReasons'
import { briefRowHost, briefRowLook, briefRows, briefRowSubject, isHostRow, type BriefRow } from '@ramu/shared/needsYou'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { cpuCauseDetail, lowMemoryDetail, stopThreadResources } from '@ramu/shared/resources'
import { lowDiskDetail } from '@ramu/shared/storage'
import { HOST_SIGN_IN_ENDED, SIGN_IN_COPIED } from '@ramu/shared/account'
import { openResources } from '../chat/ResourcesStatus'
import { Button } from '@/components/desktop-button'
import { RowMark } from '@/components/project-mark'
import { NO_PROJECT } from '@ramu/shared/types'
import { threadProjectIcon } from '../sidebar/projects/threadLists'
import { BriefMarkIcon, NeedsYouDetail, NeedsYouRow, BRIEF_TONE_TEXT } from './NeedsYouParts'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { PendingInput } from './PendingInput'
import { ActionAnswers } from '../chat/ActionAnswers'
import { rowActionRequest } from '@ramu/shared/chat/threadRowView'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { invokeOn } from '../ipc'
import { continueGoal, openReview, retryFailed } from './reasonSteps'
import { useNeedsYouModel } from './useNeedsYou'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** Whether this window may manage that host's devices: always on its own host, elsewhere as that host allows it. */
function useMayManage(hostId: string, ask: boolean): boolean {
  const { data } = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'device.permissions'),
    queryFn: () => queryInvokerFor(hostId)('device.permissions'),
    enabled: ask && !!hostId,
  })
  return ask && (!hostId || (!!data && mayUse(data, 'settings', Date.now())))
}

/** The sign-in each already has: the chat app's own page, or Providers. */
const openSignIn = (host: string, signIn: HostSignIn) =>
  window.dispatchEvent(
    new CustomEvent('ramu:settings', {
      detail: { section: signIn.kind === 'chat-app' ? 'chat-apps' : 'providers', host },
    }),
  )

export interface RowContent {
  taskId?: string
  /** Where the row opens: the request, the error or the thread's pull request. */
  destination?: HostDestination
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
  // A row opens where its next step is; one about no thread opens Work's threads.
  const open = () => (content.destination ? select(hostId, content.destination) : ws.setSidebar('work'))
  // A pull request's own step is taken in its review, where the reviewers or the drafts come up first.
  const review = () => row.kind === 'pull-request' && row.chat.pullRequest && openReview(ws, row.chat.pullRequest)
  const request =
    row.kind === 'blocker' && (row.blocker.kind === 'approval' || row.blocker.kind === 'question')
      ? row.chat.inputSummary?.requests[0]
      : undefined
  const disabled = busy || !online
  const mayManage = useMayManage(hostId, row.kind === 'pair-ask')
  const busyThread = row.kind === 'overloaded' ? row.busy.overload.thread : undefined
  // In the detail pane the open question or form is the whole step: it shows the request once, with its own options,
  // Send and Dismiss, so nothing beside it repeats them.
  const answering = detail && !!request
  // A goal at its turn limit continues with a fresh count or finishes with the thread.
  const goal =
    row.kind === 'blocker' && row.chat.sessionId
      ? { sessionId: row.chat.sessionId, taskId: row.chat.taskId, kind: row.blocker.kind }
      : null
  const atTurnLimit = goal?.kind === 'turn-limit'
  const action = rowActionRequest(request)
  const actions =
    viewOnly || answering ? null : row.kind === 'failure' ? (
      <>
        <Button size="xs" disabled={disabled} onClick={() => run(() => retryFailed(hostId, row.chat.taskId))}>
          {t(REASON_STEP_LABELS[failureStep(row.chat.failure)])}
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
    ) : row.kind === 'account-ended' ? (
      <Button
        size="xs"
        disabled={!online}
        onClick={() =>
          window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'account', host: hostId } }))
        }
      >
        {t('Sign in')}
      </Button>
    ) : row.kind === 'sign-in' ? (
      <Button size="xs" disabled={!online} onClick={() => openSignIn(hostId, row.at.signIn)}>
        {t('Sign in')}
      </Button>
    ) : row.kind === 'pair-ask' ? (
      mayManage && (
        <>
          <Button size="xs" disabled={disabled} onClick={() => reviewPairing(hostId, row.at.ask.id)}>
            {t('Review')}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={disabled}
            onClick={() => run(() => invoke('network.denyRequest', row.at.ask.id))}
          >
            {t('Deny')}
          </Button>
        </>
      )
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
      <Button size="xs" disabled={!online} onClick={review}>
        {t('Review and send')}
      </Button>
    ) : row.kind === 'pull-request' && row.chat.pullRequest && pullRequestNeedsReviewer(row.chat.pullRequest) ? (
      <Button size="xs" disabled={!online} onClick={review}>
        {t('Request review')}
      </Button>
    ) : goal && atTurnLimit ? (
      <>
        <Button size="xs" disabled={disabled} onClick={() => run(() => continueGoal(hostId, goal.sessionId))}>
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
    ) : action && content.taskId ? (
      <ActionAnswers
        request={action}
        taskId={content.taskId}
        ws={hostId === activeHost ? ws : null}
        onOpenThread={open}
        disabled={disabled}
      />
    ) : request?.choices ? (
      <>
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
            {option}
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
    </NeedsYouRow>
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
  /** What leads the row of a thread, as in the thread lists: its repository's icon, or a project's mark. */
  const mark = (hostId: string, taskId: string, projectId?: string) => {
    const thread = task(hostId, taskId)
    const repository = threadProjectIcon(data(hostId)?.projects ?? [], projectId ?? thread?.projectId ?? NO_PROJECT)
    return (
      <HostProvider hostId={hostId}>
        <RowMark task={thread ?? { projectId: projectId ?? NO_PROJECT }} repository={repository} />
      </HostProvider>
    )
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
    if (row.kind === 'account-ended') {
      const { computerId, at, byCopy } = row.account
      return {
        title: t('The Ramu account signed {0} out', { 0: pc(computerId)?.name ?? '' }),
        detail: `${new Date(at).toLocaleDateString()} · ${byCopy ? `${t(SIGN_IN_COPIED)} ` : ''}${t(HOST_SIGN_IN_ENDED)}`,
      }
    }
    if (row.kind === 'sign-in') return signInText(row.at.signIn, pc(row.at.computerId)?.name ?? '', t)
    if (row.kind === 'pair-ask') return pairAskText(row.at.ask, pc(row.at.computerId)?.name ?? '', t)
    if (row.kind === 'overloaded') {
      const { computerId, overload, title } = row.busy
      const detail = cpuCauseDetail(overload, title || t('A thread'))
      return {
        ...(overload.thread
          ? { taskId: overload.thread.taskId, destination: reasonDestination(overload.thread.taskId, undefined) }
          : {}),
        title: t('{0} is overloaded', { 0: pc(computerId)?.name ?? '' }),
        detail: t(detail.text, detail.values),
      }
    }
    const thread = task(row.chat.computerId, row.chat.taskId)
    const title = thread?.title ?? ''
    const reason = rowReasons(row)[0]!
    return {
      taskId: row.chat.taskId,
      destination: reasonDestination(row.chat.taskId, reason),
      title,
      at: row.chat.lastActiveAt,
      detail: reasonText(reason, t),
    }
  }
  const refetch = (hostId: string) => () => void hosts.find((entry) => entry.id === hostId)?.refetch()
  const keyOf = (row: BriefRow) => JSON.stringify([briefRowHost(row), row.kind, briefRowSubject(row)])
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
  return { model, rows, lastSeen, view, content, where, mark, keyOf }
}

/** One thread row's step for Needs you's detail pane, found by `useBriefRows().keyOf`; nothing once it is dealt with. */
export function BriefDetail({ rowKey }: { rowKey: string }) {
  useLanguage()
  const { rows, lastSeen, view, keyOf } = useBriefRows()
  const row = [...rows, ...lastSeen].find((entry) => keyOf(entry) === rowKey)
  return row ? view(row) : null
}
