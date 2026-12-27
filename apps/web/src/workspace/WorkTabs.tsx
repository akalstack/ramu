import { useState, type ReactNode } from 'react'
import {
  narrowing,
  WORK_ARTIFACT_VIEW,
  WORK_PULL_VIEW,
  workArtifactChoices,
  workArtifactFilter,
  workPullChoices,
  workPullFilter,
} from '@ramu/shared/chat/workViews'
import { pullRepository } from '@ramu/shared/chat/workPages'
import { threadPullRequestMark } from '@ramu/shared/chat/threadStates'
import { pullRequestChecksChip, taskPullRequestState } from '@ramu/shared/pullRequestState'
import { listSteps, type ListSteps } from '@ramu/shared/listSteps'
import { ROUTINE_VIEW, showsRoutineTools, viewRoutines } from '@ramu/shared/routineList'
import { Row } from '@/components/list-row'
import { ListDetail } from '@/components/list-detail'
import { LoadMoreRow } from '@/components/load-more-row'
import { LoadingLine } from '@/components/loading-line'
import { QuietNote } from '@/components/quiet-note'
import { AppWindow, CalendarClock, GitPullRequest, Pin } from '@/icons'
import { ChecksChip, PullRequestStateMark, StateWord } from '../git/PullRequestIcon'
import { t, useLanguage } from '../i18n'
import { useKeptState } from '../lib/folds'
import { timeAgo } from '../Menu'
import { ArtifactKindMark, artifactKindLabel } from '../pages/ArtifactKindMark'
import { RoutineBeside } from '../routines/RoutineBeside'
import { setRoutineBeside, useRoutineBeside } from '../routines/routineLinks'
import { RoutineRow } from '../routines/RoutinesPage'
import { listedRoutines, RoutineToolbar } from '../routines/RoutineTools'
import { useHost } from './HostProvider'
import { Pinnable } from './pinned'
import { besidePulls, PullRequestBeside, readsThrough, type PullRequestPlace } from './PullRequestBeside'
import { isOpenPull, PullRequestSwitcher } from './PullRequestSwitcher'
import { NoMatches, TabList, TabTools } from './TabList'
import { useWorkList, type WorkContents } from './useWorkContents'
import { useWorkspace } from './workspace'
import type { ViewInput } from './workspaceModel'

/** The end of a list read a page at a time: the next rows, or another try at what could not be read. */
const More = ({
  label,
  list: { more, loading, error, next },
}: {
  label: string
  list: { more: boolean; loading: boolean; error: string | null; next: () => void }
}) => (
  <LoadMoreRow
    label={more ? label : t('Try again')}
    more={more || !!error}
    loading={loading}
    error={error}
    onLoadMore={next}
  />
)

/** What stands in the rows' place while there are none; nothing while a failed read offers another try. */
function noteFor(
  list: { rows: unknown[]; waiting: boolean; error: string | null; total: number },
  none: ReactNode,
  noMatch: ReactNode,
  narrowed: boolean,
): ReactNode {
  if (list.rows.length || list.error) return undefined
  if (list.waiting) return <LoadingLine />
  return narrowed && list.total ? noMatch : none
}

/** The pull requests of the thread, or of the chat's threads, each opening beside the list in this same tab. */
export function PullRequestsTab({ taskId, items }: { taskId: string; items: WorkContents['pullRequests'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const [view, setView] = useKeptState(`work-pulls:${host}:${taskId}`, WORK_PULL_VIEW)
  const list = useWorkList(items, workPullFilter(view))
  const narrowed = narrowing(view)
  const open = besidePulls.use(host, taskId)
  const show = (place: PullRequestPlace | null) => besidePulls.set(host, taskId, place)
  const place = ({ host, pullRequest, threadId }: (typeof list.rows)[number]): PullRequestPlace => ({
    host,
    threadId,
    ...(pullRequest.repoId ? { repoId: pullRequest.repoId } : null),
    url: pullRequest.url,
    number: pullRequest.number,
    title: pullRequest.title,
    done: pullRequest.state !== 'open',
  })
  const [steps, setSteps] = useState<ListSteps | null>(null)
  const now =
    open &&
    listSteps(steps, {
      view: JSON.stringify(view),
      current: open.url,
      currentDone: open.done,
      open: list.rows.filter(isOpenPull).map(({ pullRequest }) => pullRequest.url),
      done: list.rows.filter((row) => !isOpenPull(row)).map(({ pullRequest }) => pullRequest.url),
    })
  // Until the hosts answered, the rows are those of before; the order is taken from the answer.
  if (!list.waiting && now !== steps) setSteps(now)
  const close = () => show(null)
  return (
    <ListDetail
      label={t('Pull requests')}
      pane="beside"
      onClose={close}
      tools={
        open &&
        now && (
          <PullRequestSwitcher
            items={items}
            list={list}
            view={view}
            narrowed={narrowed > 0}
            open={open.url}
            steps={now}
            onShow={(row) => show(place(row))}
            onAll={close}
          />
        )
      }
      detail={
        open && <PullRequestBeside key={`${open.host}\n${open.url}`} chatId={taskId} place={open} onOpen={show} />
      }
      list={
        <TabList
          label={t('Pull requests')}
          reveal={open?.url}
          tools={
            <TabTools
              label={t('Search pull requests')}
              total={list.total}
              view={view}
              empty={WORK_PULL_VIEW}
              narrowed={narrowed}
              filters={workPullChoices(list.values, view, t)}
              onChange={setView}
            />
          }
          note={noteFor(
            list,
            <QuietNote icon={GitPullRequest}>{t('No pull requests yet')}</QuietNote>,
            <NoMatches icon={GitPullRequest} onClear={() => setView(WORK_PULL_VIEW)}>
              {t('No pull requests match these filters')}
            </NoMatches>,
            narrowed > 0,
          )}
        >
          {list.rows.map((row) => {
            const { host: on, pullRequest, threadId, threadTitle, updatedAt } = row
            const read =
              on === host
                ? readsThrough(ws, {
                    threadId,
                    url: pullRequest.url,
                    ...(pullRequest.repoId ? { repoId: pullRequest.repoId } : null),
                  })
                : null
            const { url, number, title } = pullRequest
            const tab: ViewInput | null = read && {
              kind: 'pull-request',
              repoId: read.repoId,
              url,
              number,
              title,
              ...(read.taskId === taskId ? null : { taskId: read.taskId }),
            }
            return (
              <Pinnable key={url} taskId={taskId} view={tab} label={t('Pull request actions')}>
                {(props) => (
                  <Row
                    {...props}
                    data-key={pullRequest.url}
                    lines={2}
                    selected={pullRequest.url === open?.url}
                    lead={<PullRequestStateMark {...threadPullRequestMark(pullRequest)} />}
                    title={pullRequest.title}
                    reason={[
                      `${pullRepository(pullRequest.url)} #${pullRequest.number}`.trim(),
                      on === host && threadId === taskId ? null : threadTitle,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    aside={
                      <>
                        {/* Checks that failed or still run are what the state already says. */}
                        {pullRequestChecksChip(pullRequest)?.state === 'success' && <ChecksChip pr={pullRequest} />}
                        <StateWord state={taskPullRequestState(pullRequest)} />
                      </>
                    }
                    meta={updatedAt ? timeAgo(updatedAt) : undefined}
                    onClick={() => {
                      // Opened from the list, previous and next are the list's as it stands.
                      setSteps(null)
                      show(place(row))
                    }}
                  />
                )}
              </Pinnable>
            )
          })}
          <More label={t('Load more pull requests')} list={list} />
        </TabList>
      }
    />
  )
}

/** The artifacts made here, the pinned ones first and then the latest changed. */
export function OutputsTab({ taskId, items }: { taskId: string; items: WorkContents['artifacts'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const [view, setView] = useKeptState(`work-artifacts:${host}:${taskId}`, WORK_ARTIFACT_VIEW)
  const list = useWorkList(items, workArtifactFilter(view))
  const narrowed = narrowing(view)
  return (
    <TabList
      label={t('Artifacts')}
      tools={
        <TabTools
          label={t('Search artifacts')}
          total={list.total}
          view={view}
          empty={WORK_ARTIFACT_VIEW}
          narrowed={narrowed}
          filters={workArtifactChoices(list.values, view, t)}
          onChange={setView}
        />
      }
      note={noteFor(
        list,
        <QuietNote icon={AppWindow}>{t('No artifacts yet')}</QuietNote>,
        <NoMatches icon={AppWindow} onClear={() => setView(WORK_ARTIFACT_VIEW)}>
          {t('No artifacts match these filters')}
        </NoMatches>,
        narrowed > 0,
      )}
    >
      {list.rows.map((artifact) => (
        <Pinnable
          key={artifact.id}
          taskId={taskId}
          view={artifact.host === host ? { kind: 'artifact', artifactId: artifact.id, title: artifact.title } : null}
          label={t('Artifact actions')}
        >
          {(props) => (
            <Row
              {...props}
              lines={2}
              lead={<span aria-hidden>{artifact.icon}</span>}
              title={artifact.title}
              reason={
                <span className="flex min-w-0 items-center gap-1.5">
                  <ArtifactKindMark kind={artifact.kind} size={12} className="flex-none" named={false} />
                  <span className="truncate">{artifactKindLabel(artifact.kind)}</span>
                </span>
              }
              meta={
                <span className="flex items-center justify-end gap-2">
                  {artifact.pinned && <Pin size={12} className="flex-none" aria-label={t('Pinned')} />}
                  {timeAgo(artifact.changedAt)}
                </span>
              }
              onClick={() => ws.openView(taskId, { kind: 'artifact', artifactId: artifact.id, title: artifact.title })}
            />
          )}
        </Pinnable>
      ))}
      <More label={t('Load more artifacts')} list={list} />
    </TabList>
  )
}

/** The routines made here or running here; each opens in this same tab, which edits and runs it. */
export function RoutinesTab({ taskId, items }: { taskId: string; items: WorkContents['routines'] }) {
  useLanguage()
  const { id: host } = useHost()
  const { projects } = useWorkspace()
  const open = useRoutineBeside(taskId)
  const [view, setView] = useKeptState(`work-routines:${host}:${taskId}`, ROUTINE_VIEW)
  const entries = listedRoutines(
    host,
    items.routines,
    items.runs,
    (id) => projects.find((project) => project.id === id)?.name,
  )
  const shown = viewRoutines(entries, view)
  const close = () => setRoutineBeside(taskId, null)
  return (
    <ListDetail
      label={t('Routines')}
      pane="beside"
      onClose={close}
      detail={open && <RoutineBeside key={open} id={open} onClose={close} />}
      list={
        <TabList
          label={t('Routines')}
          tools={
            showsRoutineTools(entries.length, view) && (
              <RoutineToolbar entries={entries} view={view} onChange={setView} without={['host']} />
            )
          }
          note={
            shown.length ? undefined : entries.length ? (
              <NoMatches icon={CalendarClock} onClear={() => setView({ ...ROUTINE_VIEW, sort: view.sort })}>
                {t('No routines match')}
              </NoMatches>
            ) : (
              <QuietNote icon={CalendarClock}>{t('No routines here yet')}</QuietNote>
            )
          }
        >
          {shown.map(({ routine, lastRun }) => (
            <Pinnable
              key={routine.id}
              taskId={taskId}
              view={{ kind: 'routine', routineId: routine.id, title: routine.name }}
              label={t('Routine actions')}
            >
              {(props) => (
                <RoutineRow
                  {...props}
                  selected={routine.id === open}
                  id={routine.id}
                  routine={routine}
                  lastRun={lastRun}
                  onSelect={() => setRoutineBeside(taskId, routine.id)}
                />
              )}
            </Pinnable>
          ))}
        </TabList>
      }
    />
  )
}
