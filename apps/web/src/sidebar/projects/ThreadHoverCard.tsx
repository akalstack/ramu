import { useEffect, useState, type ReactNode } from 'react'
import { LifecycleChip } from '../../workspace/LifecycleChip'
import { pullRequestWaitingDetail } from '@ramu/shared/pullRequests'
import { useQueries, useQuery } from '@tanstack/react-query'
import { goalReason, isUserPaused } from '@ramu/shared/chat/goalHold'
import { titleSourceNote } from '@ramu/shared/chat/threadStatus'
import { Target } from '@/icons'
import { pullRequestGlance } from '@ramu/shared/pullRequestState'
import { invoke as openOnThisComputer } from '../../ipc'
import { PullRequestLine, PullRequestTotals } from '../../git/PullRequestGlance'
import { HoverCardContent } from '@/components/ui/hover-card'
import { Button } from '@/components/desktop-button'
import { MiddleCut } from '@/components/middle-cut'
import { ProjectIcon } from '@/components/project-icon'
import type { RepositoryBinding, Task, TaskPullRequest } from '@ramu/shared/types'
import type { ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { describeInputCounts } from '@ramu/shared/chat/inputSummary'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { providerName } from '@ramu/shared/providers/providers'
import { t, useLanguage } from '../../i18n'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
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
  /** The project as the sidebar names it; left out for a thread outside any project. */
  projectName?: string
  projectIcon?: { id: string; name: string }
  hostName?: string
  workspaceName?: string
  sharedWorkspace: boolean
  offline: boolean
  /** Whether its list is already that of the project that started it, so the card need not say so. */
  listedUnderOrigin?: () => boolean
  /** Opens the thread's list of pull requests; left out where it cannot be changed or reached. */
  onPullRequests?: () => void
}

export function ThreadHoverCard({ instant, ...props }: CardProps & { instant?: boolean }) {
  return (
    <HoverCardContent
      data-warm={instant || undefined}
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

function ThreadCardBody({
  task,
  status,
  projectName,
  projectIcon,
  hostName,
  workspaceName,
  sharedWorkspace,
  offline,
  listedUnderOrigin,
  onPullRequests,
}: CardProps) {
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
  const working = status?.kind === 'working' || status?.kind === 'goal'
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
  // One agent is what a thread has; only several say something.
  const agentsText =
    (task.providers?.length ?? 0) > 1 ? task.providers!.map((provider) => providerName(provider)).join(', ') : ''
  const startedFromText = task.startedFrom && !listedUnderOrigin?.() ? threadOriginLabel(task.startedFrom, t) : ''
  const only = !offline && list.length === 1 ? list[0]! : null
  const branch = offline
    ? { label: t('Branch unavailable while offline'), named: false }
    : places.isPending
      ? { label: t('Loading…'), named: false }
      : places.isError
        ? { label: t('Location unavailable'), named: false }
        : only
          ? branchOf(only)
          : null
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
      {offline && <div className="text-caption text-need">{t('Offline · last-known activity')}</div>}
      {/* What the row leaves out to stay short, as named facts: a label beside each value, so the card reads like the
          thread's record rather than a list of icons. */}
      <dl className="m-0 grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-(--radius-s) bg-muted/40 px-2.5 py-2 text-caption">
        {projectName && (
          <Fact label={t('Repository')}>
            <span className="flex min-w-0 items-center gap-1" title={projectName}>
              {projectIcon && <ProjectIcon project={projectIcon} size={12} className="flex-none" />}
              <span className="min-w-0 truncate">{projectName}</span>
            </span>
          </Fact>
        )}
        {agentsText && (
          <Fact label={t('Agents')}>
            <span className="block min-w-0 truncate" title={agentsText}>
              {agentsText}
            </span>
          </Fact>
        )}
        {startedFromText && (
          <Fact label={t('Started from')}>
            <span className="block min-w-0 truncate" title={startedFromText}>
              {startedFromText}
            </span>
          </Fact>
        )}
        {hostName && (
          <Fact label={t('Host')}>
            <span className="block min-w-0 truncate" title={hostName}>
              {hostName}
            </span>
          </Fact>
        )}
        <Fact label={t('Where')}>
          <span className="flex min-w-0 items-center gap-1" title={[place, branch?.label].filter(Boolean).join(' · ')}>
            <span className={branch ? 'max-w-[55%] flex-none truncate' : 'min-w-0 truncate'}>{place}</span>
            {branch && (
              <>
                <span aria-hidden="true">·</span>
                {branch.named ? (
                  <MiddleCut text={branch.label} title={branch.label} />
                ) : (
                  <span className="min-w-0 truncate">{branch.label}</span>
                )}
              </>
            )}
          </span>
          {only && worktree && <FolderPath path={only.binding.cwd} />}
          {only && <SetupError binding={only.binding} />}
        </Fact>
        {/* Several repositories are told apart by name; one is just the thread's branch, beside where it works. */}
        {!offline &&
          !only &&
          list.slice(0, MAX_REPOSITORIES).map((entry) => {
            const { label, named } = branchOf(entry)
            return (
              <Fact key={entry.binding.repoId} label={entry.binding.repoName}>
                {named ? (
                  <MiddleCut text={label} title={`${label}\n${entry.binding.cwd}`} />
                ) : (
                  <span className="block min-w-0 truncate" title={`${label}\n${entry.binding.cwd}`}>
                    {label}
                  </span>
                )}
                <SetupError binding={entry.binding} />
              </Fact>
            )
          })}
      </dl>
      {list.length > MAX_REPOSITORIES && (
        <div className="text-caption text-muted-foreground">
          {t('+{0} more repositories', { '0': String(list.length - MAX_REPOSITORIES) })}
        </div>
      )}
      {task.pullRequest && <PullRequestSection pr={task.pullRequest} onAll={onPullRequests} />}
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
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  return <>{workingHeadline(t, { elapsed: elapsedText(Math.max(0, now - since)), goal })}</>
}

/** A thread's pull requests as a glance: how they stand on one line, over the three that matter most now. */
function PullRequestSection({ pr, onAll }: { pr: TaskPullRequest; onAll?: () => void }) {
  const { rows, totals, moreOpen } = pullRequestGlance(pr)
  const more = moreOpen ? t('{0} more open', { 0: moreOpen }) : ''
  const waiting = totals.length || pr.reviewStage ? null : pullRequestWaitingDetail(pr.stage, pr.waiting, t)
  return (
    <section
      className="flex min-w-0 flex-col gap-0.5 px-2.5 text-caption"
      aria-label={t(totals.length ? 'Pull requests' : 'Pull request')}
    >
      {totals.length > 0 && (
        <>
          <span className="text-muted-foreground">{t('Pull requests')}</span>
          <PullRequestTotals totals={totals} />
        </>
      )}
      {rows.map((row) => (
        <PullRequestLine
          key={row.pr.url}
          row={row}
          words={!totals.length}
          detail={waiting}
          onOpen={() => void openOnThisComputer('app.openExternal', row.pr.url).catch(() => {})}
        />
      ))}
      {more &&
        (onAll ? (
          <Button
            variant="ghost"
            size="sm"
            className="m-0 h-5 min-h-0 justify-start rounded-none border-0 bg-transparent! p-0 text-caption font-normal text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground hover:underline"
            onClick={(event) => {
              event.stopPropagation()
              onAll()
            }}
          >
            {more}
          </Button>
        ) : (
          <span className="text-muted-foreground">{more}</span>
        ))}
    </section>
  )
}

/** The branch a place is on, or what it is instead; `named` for a real branch's name. */
function branchOf({ binding, branch, detached, loading }: Place): { label: string; named: boolean } {
  if (binding.folderOnly) return { label: t('Plain folder'), named: false }
  if (binding.notGit) return { label: t('Not a Git repository yet'), named: false }
  if (loading && !branch) return { label: t('Loading…'), named: false }
  if (detached) return { label: t('Detached HEAD'), named: false }
  return branch ? { label: branch, named: true } : { label: t('No commits yet'), named: false }
}

/** The end of a path says which folder it is, so a long one loses its start. */
const FolderPath = ({ path }: { path: string }) => (
  <span className="block min-w-0 truncate text-left text-muted-foreground [direction:rtl]" title={path}>
    <bdi>{path}</bdi>
  </span>
)

function SetupError({ binding }: { binding: RepositoryBinding }) {
  if (binding.setupState !== 'failed') return null
  const error = binding.setupError || t('Workspace setup failed')
  return (
    <span className="line-clamp-2 min-w-0 break-words text-bad" title={error}>
      {error}
    </span>
  )
}

/** One named fact: its label in the left column, the value beside it. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="max-w-[108px] truncate text-muted-foreground" title={label}>
        {label}
      </dt>
      <dd className="m-0 min-w-0 break-words text-foreground/90">{children}</dd>
    </>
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
