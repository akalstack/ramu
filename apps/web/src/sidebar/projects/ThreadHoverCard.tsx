import { useEffect, useState, type ReactNode } from 'react'
import { LifecycleChip } from '../../workspace/LifecycleChip'
import { pullRequestWaitingDetail } from '@ramu/shared/pullRequests'
import { useQueries, useQuery } from '@tanstack/react-query'
import { goalReason, isUserPaused } from '@ramu/shared/chat/goalHold'
import { titleSourceNote } from '@ramu/shared/chat/threadStatus'
import { Bot, GitBranch, Target } from '@/icons'
import { PullRequestIcon, StageChip } from '../../git/PullRequestIcon'
import { HoverCardContent } from '@/components/ui/hover-card'
import { Button } from '@/components/desktop-button'
import type { RepositoryBinding, Task } from '@ramu/shared/types'
import type { ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { describeInputCounts } from '@ramu/shared/chat/inputSummary'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { providerName } from '@ramu/shared/providers/providers'
import { t, useLanguage } from '../../i18n'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { formatDuration } from '../../views/agent/lib/format'
import { useHost } from '../../workspace/HostProvider'
import { ipcQueryKeyOn, cachedDataOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { repositoryQueryKey } from '../../git/repositoryQueryKey'
import { workspaceOfTask } from '../../workspace/workspaceModel'
import { useWorkspaceActions } from '../../workspace/workspace'

interface Place {
  binding: RepositoryBinding
  /** The branch the thread is on now: the task branch of a worktree, or the checkout's current branch. */
  branch: string | null
  detached: boolean
  loading: boolean
}

/** Branches follow the live checkout, shared with the status bar and Source Control. */
function useThreadPlaces(task: Task, enabled: boolean) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const context = workspaceOfTask(task)
  const bindings = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'tasks.bindings', context),
    enabled,
    staleTime: 3_000,
    initialData: () => cachedDataOn(host.id, 'tasks.bindings', task.id),
    queryFn: () => call('tasks.bindings', context),
  })
  const statuses = useQueries({
    queries: (bindings.data ?? []).map((binding) => ({
      queryKey: repositoryQueryKey(host.id, 'git.status', binding),
      enabled: enabled && !binding.folderOnly && !binding.notGit && binding.setupState === 'ready',
      queryFn: () => call('git.status', task.id, binding.repoId),
    })),
  })
  return {
    isPending: bindings.isPending,
    isError: bindings.isError,
    data: bindings.data?.map((binding, index): Place => {
      const status = statuses[index]?.data
      return {
        binding,
        // The host names the checked-out branch with the bindings, so the card has it before Git status answers.
        branch: status ? status.branch : (binding.taskBranch ?? binding.checkedOut ?? null),
        detached: !!status?.detached,
        loading: (statuses[index]?.isLoading ?? false) && !binding.checkedOut,
      }
    }),
  }
}

const MAX_REPOSITORIES = 3

/**
 * One thread's context, shown next to its row on hover or focus: what it is doing, where it works and on which
 * branch. Explicit request actions open the owning thread; merely inspecting the card changes no thread state.
 */
type CardProps = {
  task: Task
  status: ThreadStatus | null
  hostName?: string
  workspaceName?: string
  sharedWorkspace: boolean
  offline: boolean
}

export function ThreadHoverCard(props: CardProps) {
  return (
    <HoverCardContent
      side="right"
      align="start"
      sideOffset={6}
      alignOffset={-4}
      className="thread-hover-card relative z-1200 w-[320px] max-w-[calc(100vw_-_24px)] p-3 flex flex-col gap-2 rounded-(--radius-m) [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [box-shadow:var(--shadow-float)]"
    >
      <ThreadCardBody {...props} />
    </HoverCardContent>
  )
}

/** Mounted only while the card is open, so nothing is fetched for rows nobody is looking at. */
/** Approvals, questions and connector requests. */
function inputCountText(summary: NonNullable<Task['inputSummary']>): string {
  const counts = describeInputCounts(summary)
  return [
    counts.approvals && t('Approvals {0}', { 0: counts.approvals }),
    counts.questions && t('Questions {0}', { 0: counts.questions }),
    counts.connectors && t('Connector requests {0}', { 0: counts.connectors }),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ThreadCardBody({ task, status, hostName, workspaceName, sharedWorkspace, offline }: CardProps) {
  useLanguage()
  const ws = useWorkspaceActions()
  const places = useThreadPlaces(task, !offline)
  const worktree = task.mode === 'worktree'
  const list = places.data ?? []
  const place = [
    worktree ? t('Worktree') : t('Current checkout'),
    // A worktree is usually named after its thread, whose title heads the card already.
    worktree && workspaceName !== task.title ? workspaceName : '',
    worktree && sharedWorkspace ? t('Shared workspace') : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const working = status?.kind === 'working' || status?.kind === 'goal' || status?.kind === 'verifying'
  const helpers = task.helperSummary?.active ? task.helperSummary : null
  // One line on what is happening. The chip already names the state, so its longer name shows only when it adds a next
  // step, and a working thread says how long and with what instead.
  const facts = [
    !working && status?.next ? t(status.next) : '',
    helpers && helpersWorking(helpers)
      ? t(helpersWorking(helpers) === 1 ? '1 helper working' : '{0} helpers working', { 0: helpersWorking(helpers) })
      : '',
    // Commands the agent waits on hold the thread too, but are terminals, not helpers.
    helpers?.commands
      ? t(helpers.commands === 1 ? '1 command running' : '{0} commands running', { 0: helpers.commands })
      : '',
    helpers?.waiting ? t('{0} waiting', { 0: helpers.waiting }) : '',
  ].filter(Boolean)
  const since = task.turnStartedAt && !offline ? task.turnStartedAt : null
  const titleNote = titleSourceNote(task.titleSource)
  return (
    <>
      {/* The title, then the state as a coloured word with how long it has worked, as the rows say it. */}
      <div className="flex flex-col gap-0.5">
        <strong
          className="line-clamp-2 min-w-0 font-semibold leading-snug [overflow-wrap:anywhere]"
          title={[task.title, titleNote && t(titleNote)].filter(Boolean).join('\n')}
        >
          {task.title}
        </strong>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-caption text-muted-foreground tabular-nums">
          <LifecycleChip task={task} size="caption" className="bg-transparent px-0 py-0 font-medium" />
          {since !== null && (
            <>
              <span aria-hidden="true">·</span>
              <WorkingFor since={since} goal={task.goalState?.status === 'active'} />
            </>
          )}
          {facts.map((fact) => (
            <span key={fact} className="contents">
              <span aria-hidden="true">·</span>
              <span>{fact}</span>
            </span>
          ))}
        </div>
      </div>
      {!!task.inputSummary?.count && (
        <div className="flex flex-col gap-1 text-caption" aria-label={t('Pending requests')}>
          <span className="text-muted-foreground">{inputCountText(task.inputSummary)}</span>
          {task.inputSummary.requests.map((request) => (
            <div
              key={`${request.sessionId}:${request.requestId}`}
              className="text-muted-foreground [overflow-wrap:anywhere]"
            >
              <Button
                variant="ghost"
                size="sm"
                className="h-auto min-h-8 w-full justify-start whitespace-normal px-1 text-left text-caption"
                onClick={(event) => {
                  event.stopPropagation()
                  ws.openTask(task.id)
                  ws.openView(task.id, {
                    kind: 'agent',
                    sessionId: request.sessionId,
                    focusRequestId: request.requestId,
                  })
                }}
              >
                {t(request.kind === 'approval' ? 'Approval needed' : 'Waiting for your input')}: {request.title}
              </Button>
              {request.source && (
                <span className="block text-muted-foreground">{t('From {0}', { 0: request.source.name })}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {task.goalState && <GoalLine goal={task.goalState} working={working} taskId={task.id} />}
      {/* What the row leaves out to stay short: which agents worked in it, who started it and on which host. */}
      {(hostName || task.startedFrom || !!task.providers?.length) && (
        <div className="flex items-start gap-2 text-caption text-muted-foreground">
          <Bot size={14} className="mt-0.5 flex-none" aria-hidden="true" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {[
              (task.providers ?? []).map((provider) => providerName(provider)).join(', '),
              task.startedFrom ? threadOriginLabel(task.startedFrom, t) : '',
              hostName ?? '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      )}
      {offline && <div className="text-caption text-need">{t('Offline · last-known activity')}</div>}
      <div className="-mx-3 h-px [background:var(--line)]" />
      {task.pullRequest && (
        <div className="flex items-center gap-2 text-caption text-muted-foreground">
          <PullRequestIcon pr={task.pullRequest} stage={task.pullRequest.stage} size={14} />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            #{task.pullRequest.number} {task.pullRequest.title}
          </span>
          <StageChip stage={task.pullRequest.stage} className="ml-auto" />
        </div>
      )}
      {task.pullRequest && pullRequestWaitingDetail(task.pullRequest.stage, task.pullRequest.waiting, t) && (
        <div className="text-caption text-muted-foreground">
          {pullRequestWaitingDetail(task.pullRequest.stage, task.pullRequest.waiting, t)}
        </div>
      )}
      {offline ? (
        <PlaceLine note={place}>{t('Branch unavailable while offline')}</PlaceLine>
      ) : places.isPending ? (
        <PlaceLine note={place}>{t('Loading…')}</PlaceLine>
      ) : places.isError ? (
        <PlaceLine note={place}>{t('Location unavailable')}</PlaceLine>
      ) : (
        list.slice(0, MAX_REPOSITORIES).map(({ binding, branch, detached, loading }, index) => (
          <div key={binding.repoId} className="flex flex-col gap-0.5">
            <PlaceLine note={index === 0 ? place : undefined}>
              {list.length > 1 && <span className="text-muted-foreground">{binding.repoName} · </span>}
              {binding.folderOnly
                ? t('Plain folder')
                : binding.notGit
                  ? t('Not a Git repository yet')
                  : loading && !branch
                    ? t('Loading…')
                    : detached
                      ? t('Detached HEAD')
                      : (branch ?? t('No commits yet'))}
            </PlaceLine>
            {/* Where it works, then the folder; the end of a path says which folder it is, so a long one loses its start. */}
            <div className="flex min-w-0 pl-[22px] text-caption text-muted-foreground/80">
              <span className="min-w-0 truncate text-left [direction:rtl]" title={binding.cwd}>
                <bdi>{binding.cwd}</bdi>
              </span>
            </div>
            {binding.setupState === 'failed' && (
              <div className="pl-[22px] text-caption text-bad">{binding.setupError || t('Workspace setup failed')}</div>
            )}
          </div>
        ))
      )}
      {list.length > MAX_REPOSITORIES && (
        <div className="text-caption text-muted-foreground">
          {t('+{0} more repositories', { '0': String(list.length - MAX_REPOSITORIES) })}
        </div>
      )}
    </>
  )
}

/**
 * How long the agent has worked on its current turn, counting up while the card is open. While a goal is active it is
 * the goal's time, which runs on across its turns.
 */
function WorkingFor({ since, goal }: { since: number; goal: boolean }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <>{workingHeadline([], t, { elapsed: formatDuration(Math.max(0, now - since)), goal })}</>
}

/** A repository's branch on a line of its own, so it shows whole; `note` says where it works while the folder is unknown. */
function PlaceLine({ note, children }: { note?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-caption text-muted-foreground">
      <GitBranch size={14} className="flex-none text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-foreground/90">{children}</span>
      {note && (
        <span className="max-w-[50%] flex-none truncate" title={note}>
          {note}
        </span>
      )}
    </div>
  )
}

/**
 * The thread's goal in two lines at most; pressing it opens the thread that owns it. What stopped it shows only while
 * it is stopped: beside a working agent it would describe an earlier moment.
 */
function GoalLine({
  goal,
  working,
  taskId,
}: {
  goal: NonNullable<Task['goalState']>
  working: boolean
  taskId: string
}) {
  const ws = useWorkspaceActions()
  const reason = working || goal.status === 'active' || isUserPaused(goal) ? '' : goalReason(goal.reason)
  const text = (
    <>
      <Target size={14} className="mt-0.5 flex-none text-muted-foreground" aria-hidden="true" />
      <span className="line-clamp-2 min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
        <span className="sr-only">{t('Goal')}: </span>
        {goal.objective}
      </span>
    </>
  )
  return (
    <div className="flex flex-col gap-0.5 text-caption">
      {goal.sessionId ? (
        <Button
          variant="ghost"
          size="sm"
          title={goal.objective}
          className="h-auto min-h-0 items-start justify-start gap-2 whitespace-normal bg-transparent! px-0 py-0 text-caption font-normal text-muted-foreground hover:text-foreground"
          onClick={(event) => {
            event.stopPropagation()
            ws.openTask(taskId)
            ws.openView(taskId, { kind: 'agent', sessionId: goal.sessionId! })
          }}
        >
          {text}
        </Button>
      ) : (
        <div className="flex items-start gap-2 text-muted-foreground" title={goal.objective}>
          {text}
        </div>
      )}
      {/* A paused goal beside a working agent is not what the agent is working on. */}
      {working && isUserPaused(goal) && <span className="pl-[22px] text-muted-foreground">{t('Goal paused')}</span>}
      {goal.verifying && <span className="pl-[22px] text-muted-foreground">{t('Verifying goal')}</span>}
      {!goal.verifying && goal.verificationFailed && (
        <span className="pl-[22px] text-need">{t('Verification failed')}</span>
      )}
      {reason && (
        <span className="line-clamp-2 pl-[22px] text-muted-foreground [overflow-wrap:anywhere]" title={reason}>
          {reason}
        </span>
      )}
    </div>
  )
}

const helpersWorking = (summary: { active: number; commands?: number }) =>
  Math.max(0, summary.active - (summary.commands ?? 0))
