import { Info } from 'luxon'
import { useMemo, type ReactNode } from 'react'
import { pullRequestChecksChip, taskPullRequestState } from '@ramu/shared/pullRequestState'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { QuietNote } from '@/components/quiet-note'
import { CalendarClock, GitPullRequest, Paperclip } from '@/icons'
import { Attachments } from '../composer/Attachments'
import { ChecksChip, PullRequestStateMark, StateWord } from '../git/PullRequestIcon'
import { openWorkPullRequest } from '../git/openThreadPullRequest'
import { formatLocale, t, useLanguage } from '../i18n'
import { describeRule, routineNextLabel } from '../routines/routineForm'
import { RoutineBeside } from '../routines/RoutineBeside'
import { setRoutineBeside, useRoutineBeside } from '../routines/routineLinks'
import { threadPullRequestMark } from '@ramu/shared/chat/threadStates'
import { useHost } from './HostProvider'
import type { WorkContents } from './useWorkContents'
import { useWorkspace } from './workspace'

const weekdayName = (day: number) => Info.weekdays('short', { locale: formatLocale() })[day - 1] ?? String(day)

const Page = ({ label, children }: { label: string; children: ReactNode }) => (
  <OverlayScrollArea className="min-h-0 flex-1" contentClassName="px-2 pb-3">
    <div role="group" aria-label={label} className="mx-auto flex max-w-[760px] flex-col gap-0.5">
      {children}
    </div>
  </OverlayScrollArea>
)

const Head = ({ children }: { children: ReactNode }) => (
  <h3 className="m-0 flex h-8 items-center px-2 text-caption font-medium text-muted-foreground">{children}</h3>
)

/** A row of these lists: what it is on one line, where it came from under it, its state at the right. */
function Line({
  icon,
  title,
  note,
  value,
  onClick,
}: {
  icon: ReactNode
  title: string
  note?: string
  value?: ReactNode
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      title={title}
      onClick={onClick}
      className="h-auto min-h-10 w-full min-w-0 justify-start gap-2.5 px-2 py-1.5 text-control font-normal text-foreground"
    >
      <span className="grid size-4 flex-none place-items-center text-muted-foreground" aria-hidden="true">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate">{title}</span>
        {note && <span className="truncate text-caption text-muted-foreground">{note}</span>}
      </span>
      {value && <span className="flex flex-none items-center gap-1.5 text-caption">{value}</span>}
    </Button>
  )
}

/** The pull requests of the thread, or of the chat's threads, each opening in this same panel. */
export function PullRequestsTab({ taskId, items }: { taskId: string; items: WorkContents['pullRequests'] }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  if (!items.length) return <QuietNote icon={GitPullRequest}>{t('No pull requests yet')}</QuietNote>
  return (
    <Page label={t('Pull requests')}>
      {items.map(({ pullRequest, thread }) => {
        const checks = pullRequestChecksChip(pullRequest)
        const state = taskPullRequestState(pullRequest)
        return (
          <Line
            key={pullRequest.url}
            icon={<PullRequestStateMark {...threadPullRequestMark(pullRequest)} />}
            title={`#${pullRequest.number} ${pullRequest.title}`}
            note={thread.task.id === taskId ? undefined : thread.task.title}
            value={
              <>
                {/* Checks that failed or still run are what the state already says. */}
                {checks?.state === 'success' && <ChecksChip pr={pullRequest} />}
                <StateWord state={state} />
              </>
            }
            onClick={() => openWorkPullRequest(ws, host, taskId, thread, pullRequest)}
          />
        )
      })}
    </Page>
  )
}

/** The artifacts made here and the files the person added, the newest first. */
export function OutputsTab({
  taskId,
  artifacts,
  added,
}: { taskId: string } & Pick<WorkContents, 'artifacts' | 'added'>) {
  useLanguage()
  const ws = useWorkspace()
  const files = useMemo(() => added.map(({ taskId: _taskId, at: _at, ...file }) => file), [added])
  if (!artifacts.length && !files.length)
    return <QuietNote icon={Paperclip}>{t('Files you add and artifacts made here show in this list.')}</QuietNote>
  return (
    <Page label={t('Attachments & artifacts')}>
      {artifacts.length > 0 && <Head>{t('Artifacts')}</Head>}
      {artifacts.map((artifact) => (
        <Line
          key={artifact.id}
          icon={<span className="text-[length:14px] leading-none">{artifact.icon}</span>}
          title={artifact.title}
          onClick={() => ws.openView(taskId, { kind: 'artifact', artifactId: artifact.id, title: artifact.title })}
        />
      ))}
      {files.length > 0 && (
        <>
          <Head>{t('Added by you')}</Head>
          <Attachments files={files} size="small" className="px-2" />
        </>
      )}
    </Page>
  )
}

/** The routines made here or running here; each opens in this same tab, which edits and runs it. */
export function RoutinesTab({ taskId, routines }: { taskId: string; routines: WorkContents['routines'] }) {
  useLanguage()
  const open = useRoutineBeside(taskId)
  if (open)
    return (
      <Page label={t('Routines')}>
        <RoutineBeside key={open} id={open} onBack={() => setRoutineBeside(taskId, null)} />
      </Page>
    )
  if (!routines.length) return <QuietNote icon={CalendarClock}>{t('No routines here yet')}</QuietNote>
  return (
    <Page label={t('Routines')}>
      {routines.map((routine) => (
        <Line
          key={routine.id}
          icon={<CalendarClock size={14} />}
          title={routine.name}
          note={describeRule(routine.rule, t, weekdayName)}
          value={<span className="text-muted-foreground">{routineNextLabel(routine, t, formatLocale())}</span>}
          onClick={() => setRoutineBeside(taskId, routine.id)}
        />
      ))}
    </Page>
  )
}
