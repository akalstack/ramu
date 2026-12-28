import { useQueries, useQuery } from '@tanstack/react-query'
import { goalReason, isUserPaused } from '@ramu/shared/chat/goalHold'
import { describeInputCounts } from '@ramu/shared/chat/inputSummary'
import { runsOnText, threadRunsOn } from '@ramu/shared/chat/threadCard'
import { statusKind, titleSourceNote, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { threadTime } from '@ramu/shared/doneThreads'
import { outsideRepository, pullRequestWaitingDetail } from '@ramu/shared/pullRequests'
import { pullRequestGlance, pullRequestNeedsWords } from '@ramu/shared/pullRequestState'
import type { RepositoryBinding, Task, TaskPullRequest } from '@ramu/shared/types'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { MiddleCut } from '@/components/middle-cut'
import { ProjectIcon } from '@/components/project-icon'
import { StatusGlyph } from '@/components/status-glyph'
import { TONE_TEXT } from '@/components/tone'
import { ProviderIcon } from '../../models/ProviderIcon'
import { Bot, CircleHelp, FolderClosed, GitFork, GitPullRequest, RepositoryGlyph, Target } from '@/icons'
import { cachedDataOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { PullRequestTotals } from '../../git/PullRequestGlance'
import { PullRequestStateMark, StateWord } from '../../git/PullRequestIcon'
import { repositoryQueryKey } from '../../git/repositoryQueryKey'
import { t, useLanguage } from '../../i18n'
import { invoke as openOnThisComputer } from '../../ipc'
import { timeAgo } from '../../Menu'
import { useHost } from '../../workspace/HostProvider'
import { lifecycleLabel } from '../../workspace/lifecycleLabel'
import { useWorkspaceActions } from '../../workspace/workspace'
import { placesQuery } from './hoverCardData'
import { CardGroup, CardPath, CardRow, CardText, CardTitle, RowCard } from './HoverCardParts'
import { RunTime } from './TaskStateIcon'

interface Place {
  binding: RepositoryBinding
  /** The branch the thread is on now: the task branch of a worktree, or the checkout's current branch. */
  branch: string | null
  detached: boolean
  loading: boolean
}

/** Branches follow the live checkout, shared with the message box row and Source Control. */
function useThreadPlaces(task: Task, enabled: boolean): Place[] | undefined {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const bindings = useQuery({
    ...placesQuery(host.id, task),
    enabled,
    initialData: () => cachedDataOn(host.id, 'tasks.bindings', task.id),
  })
  const statuses = useQueries({
    queries: (bindings.data ?? []).map((binding) => ({
      queryKey: repositoryQueryKey(host.id, 'git.status', binding),
      enabled: enabled && !binding.folderOnly && !binding.notGit && binding.setupState === 'ready',
      queryFn: () => call('git.status', task.id, binding.repoId),
    })),
  })
  return bindings.data?.map((binding, index): Place => {
    const status = statuses[index]?.data
    return {
      binding,
      // The host names the checked-out branch with the bindings, so the card has it before Git status answers.
      branch: status ? status.branch : (binding.taskBranch ?? binding.checkedOut ?? null),
      detached: !!status?.detached,
      loading: (statuses[index]?.isLoading ?? false) && !binding.checkedOut,
    }
  })
}

type CardProps = {
  task: Task
  status: ThreadStatus | null
  /** Marked done, which is all there is to say of how it stands. */
  done?: boolean
  /** The project as the sidebar names it; left out for a thread outside any project. */
  projectName?: string
  projectIcon?: { id: string; name: string }
  hostName?: string
  workspaceName?: string
  sharedWorkspace: boolean
  offline: boolean
  /** Whether its list is already that of the project that started it, so the card need not say so. */
  listedUnderOrigin?: () => boolean
  /** Runs before anything the card opens, to put the card away. */
  onAct?: () => void
  /** Left out where it cannot be pinned from here. */
  onPin?: () => void
  /** Opens the thread's list of pull requests; left out where it cannot be changed or reached. */
  onPullRequests?: () => void
}

/**
 * A thread beside its row: what it is and how it stands, then where it works and what came of it. Inspecting the card
 * changes nothing; the row's menu has every action.
 */
export function ThreadHoverCard({ instant, ...props }: CardProps & { instant?: boolean }) {
  return (
    <RowCard instant={instant}>
      <ThreadCardBody {...props} />
    </RowCard>
  )
}

function ThreadCardBody({
  task,
  status,
  done = false,
  projectName,
  projectIcon,
  hostName,
  workspaceName,
  sharedWorkspace,
  offline,
  listedUnderOrigin,
  onAct,
  onPin,
  onPullRequests,
}: CardProps) {
  useLanguage()
  const ws = useWorkspaceActions()
  const places = useThreadPlaces(task, !offline)
  const then = (act: () => void) => () => {
    onAct?.()
    act()
  }
  const goal = task.goalState
  const titleNote = titleSourceNote(task.titleSource)
  const runs = threadRunsOn(task, {}, t)
  const startedFrom = task.startedFrom && !listedUnderOrigin?.() ? threadOriginLabel(task.startedFrom, t) : ''
  const request = task.inputSummary?.requests[0]
  return (
    <>
      <CardGroup>
        <CardTitle
          title={task.title}
          note={titleNote ? t(titleNote) : undefined}
          lines={2}
          pinned={!!task.pinnedAt}
          pinLabel={task.pinnedAt ? t('Unpin thread') : t('Pin thread')}
          onPin={onPin && then(onPin)}
        />
        <StateRow task={task} status={status} done={done} offline={offline} />
        {request && (
          <CardRow
            icon={<CircleHelp className="text-need" aria-hidden="true" />}
            name={t(request.kind === 'approval' ? 'Approval needed' : 'Waiting for your input')}
            title={[
              request.title,
              request.source && t('From {0}', { 0: request.source.name }),
              inputCountText(task.inputSummary!),
            ]
              .filter(Boolean)
              .join('\n')}
            onOpen={then(() => {
              ws.openTask(task.id)
              ws.openView(task.id, { kind: 'agent', sessionId: request.sessionId, focusRequestId: request.requestId })
            })}
          >
            <CardText>{request.title}</CardText>
          </CardRow>
        )}
        {goal && (
          <CardRow
            icon={<Target aria-hidden="true" />}
            name={t('Goal')}
            title={goal.objective}
            onOpen={
              goal.sessionId
                ? then(() => {
                    ws.openTask(task.id)
                    ws.openView(task.id, { kind: 'agent', sessionId: goal.sessionId! })
                  })
                : undefined
            }
          >
            <CardText>{goal.objective}</CardText>
          </CardRow>
        )}
      </CardGroup>
      <CardGroup>
        {projectName && (
          <RepositoryRow
            name={projectName}
            icon={projectIcon}
            hostName={hostName}
            places={places}
            known={offline ? (task.branch ?? null) : null}
          />
        )}
        {task.mode === 'worktree' && (
          <CardRow
            icon={<FolderClosed aria-hidden="true" />}
            name={sharedWorkspace ? t('Shared workspace') : t('Worktree')}
            title={[workspaceName, ...(places ?? []).map(({ binding }) => binding.cwd)].filter(Boolean).join('\n')}
          >
            {/* The path once it is read, in the row that waits for it. */}
            {places?.[0] ? (
              <CardPath path={places[0].binding.cwd} />
            ) : (
              <CardText className="text-muted-foreground">{workspaceName}</CardText>
            )}
          </CardRow>
        )}
        {runs && (
          <CardRow
            icon={runs.provider ? <ProviderIcon provider={runs.provider} /> : <Bot aria-hidden="true" />}
            name={t('Model')}
            title={runsOnText(runs)}
          >
            <CardText>{runs.words}</CardText>
          </CardRow>
        )}
        {startedFrom && (
          <CardRow icon={<GitFork aria-hidden="true" />} name={t('Started from')} title={startedFrom}>
            <CardText>{startedFrom}</CardText>
          </CardRow>
        )}
        {task.pullRequest && (
          <PullRequestRows
            pr={task.pullRequest}
            onOpen={(url) => then(() => void openOnThisComputer('app.openExternal', url).catch(() => {}))()}
            onAll={onPullRequests && then(onPullRequests)}
          />
        )}
      </CardGroup>
    </>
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

/** How the thread stands and for how long: "Working · 2h 16m", with what else holds it or helps it after. */
function StateRow({
  task,
  status,
  done,
  offline,
}: {
  task: Task
  status: ThreadStatus | null
  done: boolean
  offline: boolean
}) {
  const working = status?.kind === 'working' || status?.kind === 'goal'
  const chip = lifecycleLabel(task)
  // At work it reads as its time does, "Working · 2h 16m".
  const label = chip && working ? { ...chip, text: t('Working') } : chip
  const goal = task.goalState
  const helpers = task.helperSummary?.active ? task.helperSummary : null
  const agents = helpers ? Math.max(0, helpers.active - (helpers.commands ?? 0)) : 0
  // What stopped a goal shows only while it is stopped: beside a working agent it would describe an earlier moment.
  const stopped = goal && !working && goal.status !== 'active' && !isUserPaused(goal) ? goalReason(goal.reason) : ''
  const facts = [
    offline ? t('Offline · last-known activity') : '',
    // A paused goal beside a working agent is not what the agent is working on.
    working && goal && isUserPaused(goal) ? t('Goal paused') : '',
    stopped,
    !working && status?.next ? t(status.next) : '',
    agents ? t(agents === 1 ? '1 helper working' : '{0} helpers working', { 0: agents }) : '',
    // Commands the agent waits on hold the thread too, but are terminals, not helpers.
    helpers?.commands
      ? t(helpers.commands === 1 ? '1 command running' : '{0} commands running', { 0: helpers.commands })
      : '',
    helpers?.waiting ? t('{0} waiting', { 0: helpers.waiting }) : '',
  ].filter(Boolean)
  return (
    <CardRow
      icon={
        <StatusGlyph
          status={done ? 'done' : status ? statusKind(status) : 'idle'}
          goal={status?.kind === 'goal'}
          label={null}
        />
      }
      name={t('Status')}
      title={[label?.text, ...facts].filter(Boolean).join(' · ')}
    >
      <CardText className="text-muted-foreground tabular-nums">
        {label && (
          <>
            <span className={TONE_TEXT[label.tone]}>{label.text}</span>
            {' · '}
          </>
        )}
        {task.turnStartedAt && (working || task.turnPaused?.since !== undefined) && !offline ? (
          <RunTime startedAt={task.turnStartedAt} paused={task.turnPaused} goal={status?.kind === 'goal'} />
        ) : (
          timeAgo(threadTime(task))
        )}
        {facts.map((fact) => ` · ${fact}`)}
      </CardText>
    </CardRow>
  )
}

/** The repository and the branch the thread is on, in one row; several repositories are counted, named on hover. */
function RepositoryRow({
  name,
  icon,
  hostName,
  places,
  known,
}: {
  name: string
  icon?: { id: string; name: string }
  hostName?: string
  places: Place[] | undefined
  /** The branch the thread's list names, while its host cannot be asked. */
  known: string | null
}) {
  const only = places?.length === 1 ? places[0]! : null
  const failed = places?.find(({ binding }) => binding.setupState === 'failed')?.binding
  const branch = only ? branchOf(only) : known ? { label: known, named: true } : null
  const lines = (places ?? []).map((place) =>
    places!.length > 1 ? `${place.binding.repoName}: ${branchOf(place).label}` : branchOf(place).label,
  )
  return (
    <CardRow
      icon={icon ? <ProjectIcon project={icon} size={14} /> : <RepositoryGlyph aria-hidden="true" />}
      name={t('Repository')}
      title={[name, ...lines, failed && (failed.setupError || t('Workspace setup failed')), hostName]
        .filter(Boolean)
        .join('\n')}
    >
      <CardText className="max-w-[55%] flex-none">{name}</CardText>
      {failed ? (
        <>
          <span aria-hidden="true">·</span>
          <CardText className="text-bad">{t('Workspace setup failed')}</CardText>
        </>
      ) : branch ? (
        <>
          <span aria-hidden="true">·</span>
          {branch.named ? <MiddleCut text={branch.label} /> : <CardText>{branch.label}</CardText>}
        </>
      ) : places && places.length > 1 ? (
        <>
          <span aria-hidden="true">·</span>
          <CardText>{t('{0} repositories', { 0: places.length })}</CardText>
        </>
      ) : null}
    </CardRow>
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

/** A thread's pull requests as a glance: how they stand on one line, over the three that matter most now. */
function PullRequestRows({
  pr,
  onOpen,
  onAll,
}: {
  pr: TaskPullRequest
  onOpen: (url: string) => void
  onAll?: () => void
}) {
  const { rows, totals, moreOpen } = pullRequestGlance(pr)
  const several = totals.length > 0
  const waiting = several || pr.reviewStage ? null : pullRequestWaitingDetail(pr.stage, pr.waiting, t)
  return (
    <>
      {several && (
        <CardRow icon={<GitPullRequest aria-hidden="true" />} name={t('Pull requests')}>
          <PullRequestTotals totals={totals} />
        </CardRow>
      )}
      {rows.map(({ pr: one, badge }) => {
        const state = t(badge.label, badge.values)
        // Its status is in words only for a single one that needs attention; otherwise its mark says it.
        const said = !several && pullRequestNeedsWords(badge)
        return (
          <CardRow
            key={one.url}
            icon={<PullRequestStateMark icon={badge.icon} tone={badge.tone} />}
            name={said ? t('Pull request') : state}
            title={[`#${one.number} ${one.title}`, outsideRepository(one.repoId), waiting || state]
              .filter(Boolean)
              .join('\n')}
            onOpen={() => onOpen(one.url)}
          >
            <span className="flex-none text-muted-foreground tabular-nums">#{one.number}</span>
            <CardText className="flex-1">{one.title}</CardText>
            {said && <StateWord state={badge} mark={false} />}
          </CardRow>
        )
      })}
      {moreOpen > 0 && (
        <CardRow onOpen={onAll}>
          <CardText className="text-muted-foreground">{t('{0} more open', { 0: moreOpen })}</CardText>
        </CardRow>
      )}
    </>
  )
}
