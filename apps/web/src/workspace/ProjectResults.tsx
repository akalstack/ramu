import { createContext, useContext, type ReactNode } from 'react'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import { workArtifactFilter, workPullFilter, WORK_ARTIFACT_VIEW, WORK_PULL_VIEW } from '@ramu/shared/chat/workViews'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { AppWindow, CalendarClock, GitPullRequest } from '@/icons'
import { PullRequestStateMark } from '../git/PullRequestIcon'
import { formatCount, t, useLanguage } from '../i18n'
import { openRoutineBeside } from '../routines/routineLinks'
import { useHost } from './HostProvider'
import { openWorkList } from './panelOpen'
import { besidePulls, placeOfPull } from './PullRequestBeside'
import { useSummaryActions } from './summaryPane'
import { Row, ViewAllRow } from './summaryParts'
import { useLedThreads } from './threadGroups'
import { useWorkContents, useWorkList, type WorkContents } from './useWorkContents'
import { useWorkspace } from './workspace'

const Contents = createContext<WorkContents | null>(null)

/** Reads what came of a project's threads for the rows in it, while the card is open. */
export function ProjectContents({ taskId, children }: { taskId: string; children: ReactNode }) {
  const contents = useWorkContents(taskId, useLedThreads(taskId), undefined, true)
  return <Contents value={contents}>{children}</Contents>
}

/** The rows of a project's results; each is in a group of its own in the card. */
export function ProjectResultRows({ taskId, kind }: { taskId: string; kind: 'pulls' | 'artifacts' | 'routines' }) {
  const contents = useContext(Contents)
  if (!contents) return null
  if (kind === 'pulls') return <PullRows taskId={taskId} items={contents.pullRequests} />
  if (kind === 'artifacts') return <ArtifactRows taskId={taskId} items={contents.artifacts} />
  return <RoutineRows taskId={taskId} items={contents.routines} />
}

const PULLS = workPullFilter(WORK_PULL_VIEW)
const ARTIFACTS = workArtifactFilter(WORK_ARTIFACT_VIEW)

/** The first few of one kind and, past those, the way to the tab with all of them. */
function Few({
  total,
  icon,
  onAll,
  children,
}: {
  total: number
  icon: ReactNode
  onAll: () => void
  children: ReactNode[]
}) {
  return (
    <>
      {children}
      {total > children.length && <ViewAllRow icon={icon} total={formatCount(total)} onClick={onAll} />}
    </>
  )
}

/** The pull requests of a project's threads; one opens beside their list, in its tab. */
function PullRows({ taskId, items }: { taskId: string; items: WorkContents['pullRequests'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const { closePopover } = useSummaryActions(taskId)
  const { rows, total } = useWorkList(items, PULLS)
  if (!rows.length) return null
  const all = () => {
    closePopover()
    openWorkList(ws, taskId, 'pulls')
  }
  return (
    <Few total={total} icon={<GitPullRequest aria-hidden="true" />} onAll={all}>
      {rows.slice(0, SUMMARY_SHOWN).map((row) => {
        const { number, title, url } = row.pullRequest
        const state = taskPullRequestState(row.pullRequest)
        const words = t(state.label, state.values)
        return (
          <Row
            key={`${row.host}\n${url}`}
            icon={
              <span className="grid size-4 flex-none place-items-center">
                <PullRequestStateMark icon={state.icon} tone={state.tone} />
                <span className="sr-only">{words}</span>
              </span>
            }
            title={`#${number} ${title}\n${words}`}
            onClick={() => {
              besidePulls.set(host, taskId, placeOfPull(row))
              all()
            }}
          >
            <span className="min-w-0 truncate">
              #{number} {title}
            </span>
          </Row>
        )
      })}
    </Few>
  )
}

/** The artifacts a project and its threads made, the pinned ones first. */
function ArtifactRows({ taskId, items }: { taskId: string; items: WorkContents['artifacts'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { closePopover } = useSummaryActions(taskId)
  const { rows, total } = useWorkList(items, ARTIFACTS)
  if (!rows.length) return null
  return (
    <Few
      total={total}
      icon={<AppWindow aria-hidden="true" />}
      onAll={() => {
        closePopover()
        openWorkList(ws, taskId, 'outputs')
      }}
    >
      {rows.slice(0, SUMMARY_SHOWN).map(({ id, icon, title }) => (
        <Row
          key={id}
          icon={
            <span aria-hidden className="w-4 flex-none text-center">
              {icon}
            </span>
          }
          onClick={() => {
            closePopover()
            ws.openView(taskId, { kind: 'artifact', artifactId: id, title })
          }}
        >
          <span className="min-w-0 truncate">{title}</span>
        </Row>
      ))}
    </Few>
  )
}

/** The routines a project's threads made or run in; one opens beside their list, in its tab. */
function RoutineRows({ taskId, items }: { taskId: string; items: WorkContents['routines'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { closePopover } = useSummaryActions(taskId)
  const { routines } = items
  if (!routines.length) return null
  const all = () => {
    closePopover()
    openWorkList(ws, taskId, 'routines')
  }
  return (
    <Few total={routines.length} icon={<CalendarClock aria-hidden="true" />} onAll={all}>
      {routines.slice(0, SUMMARY_SHOWN).map(({ id, name }) => (
        <Row
          key={id}
          icon={<CalendarClock aria-hidden="true" />}
          onClick={() => {
            closePopover()
            openRoutineBeside(ws, taskId, id)
          }}
        >
          <span className="min-w-0 truncate">{name}</span>
        </Row>
      ))}
    </Few>
  )
}
