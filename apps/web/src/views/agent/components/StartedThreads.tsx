import { lazy, Suspense, Fragment, useState, type ReactNode } from 'react'
import { collapseReports, earlierReportLines, reportsHeadline } from '@ramu/shared/chat/threadReports'
import {
  REQUEST_SECTION_LABELS,
  requestHeadline,
  requestProgress,
  requestSections,
} from '@ramu/shared/chat/requestReport'
import { StatusGlyph } from '@/components/status-glyph'
import {
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Eye,
  GitFork,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  MessageCircle,
  MessageSquareShare,
  MessageSquareOff,
  MoreHorizontal,
  Square,
  Undo2,
  X,
} from '@/icons'
import { messageSender, senderLabel } from '@ramu/shared/chat/messageSender'
import { IncomingMessage, isLongMessage } from '../../../chat/IncomingMessage'
import { continuedFrom } from '@ramu/shared/continuation'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import {
  REPORT_ASK_LABELS,
  REPORT_GLYPHS,
  REPORT_STATES,
  reportStateLabel,
  reportOngoing,
  reportAsk,
  reportCommit,
  reportDelivery,
  reportPictures,
  reportShow,
  reportState,
  reportWords,
  shortReport,
  type ReportLive,
  type ReportTone,
  reportPullRequests,
} from '@ramu/shared/chat/threadReport'
import { pullRequestRepo, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { startLimitWords, startMoveWords } from './LimitMoves'
import { cardAgent, leadProvider, startedView, threadModelWords } from '@ramu/shared/chat/threadCard'
import { cn } from 'cn'
import { providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../../../models/ProviderIcon'
import type {
  AgentProvider,
  MessageOrigin,
  ReportRequest,
  StartedThread,
  ThreadReportOrigin,
  ThreadReportOutcome,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { MarkdownText } from '../../../chat/MarkdownText'
import { ChatMarkdownImage } from '../../../chat/ChatImage'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { Row } from '../../../workspace/summaryParts'
import { useHost } from '../../../workspace/HostProvider'
import { useHostSelection } from '../../../workspace/HostSelection'
import { useComputers } from '../../../workspace/computers'
import { openChannelPerson } from '../../../connectors/ChannelPeople'
import { openCreatePullRequest } from '../../../git/CreatePullRequestHost'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { notifyError } from '../../../chat/Notifications'
import { useAccountLabel } from '../../../settings/accountNames'
import { errorText } from '../../../lib/errors'
import { ICON_BUTTON_CLASS } from '../styles'
import { Menu } from '../../../Menu'
import { reportsHere } from '@ramu/shared/workspace/followTargets'
import { parentThreadId } from '@ramu/shared/workThreads'
import { stopReporting } from '../../../workspace/stopReporting'
import { CardActions, CardBody, CardFold, CardHeader, CardLine, TranscriptCard } from '../../../chat/TranscriptCard'
import { LineStats } from '../../../git/LineStats'
import { formatKeys, REVIEW_KEYS, useShortcutOverrides } from '../../../shortcutOverrides'
import { useThreadChanges } from '../reviewChanges'
import { isConversation } from '@ramu/shared/chat/conversations'
import { invoke as openOnThisComputer } from '../../../ipc'

// Loaded when Merge is chosen: the merge form brings the pull request page's code with it.
const ReportMergeDialog = lazy(() =>
  import('../../../git/ReportMergeDialog').then((module) => ({ default: module.ReportMergeDialog })),
)

/** Where a thread an agent started came from, in the summary; it opens that thread. */
export function ThreadOriginRow({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const origin = ws.tasks.find((task) => task.id === taskId)?.startedFrom
  const from = continuedFrom(origin)
  const computers = useComputers()?.computers
  const { select } = useHostSelection()
  if (!origin) return null
  const title = origin.title ?? t('another thread')
  // One the person continued here opens its original, on a host this device knows.
  const original = from && computers?.find((computer) => computer.id === from.hostId || computer.hostId === from.hostId)
  // A thread another host's agent started cannot be opened from here: it names that host and its thread there.
  const starter = origin.host ? undefined : origin.taskId
  if (!origin.host && !original && !starter) return null
  const open =
    from && original
      ? () => select(original.id, { kind: 'task', taskId: from.taskId })
      : starter
        ? () => ws.openTask(starter)
        : undefined
  const host = origin.host ?? original?.name
  return (
    <Row quiet icon={<GitFork aria-hidden="true" />} title={threadOriginLabel(origin, t)} onClick={open}>
      <span className="min-w-0 truncate">
        {host ? t('Started from {0} on {1}', { '0': title, '1': host }) : t('Started from {0}', { '0': title })}
      </span>
    </Row>
  )
}

/**
 * A thread follows another it messaged without starting it, so that thread's reports go to it. The person sees that
 * here and can stop it; it follows again only if it messages the thread again.
 */
export function ThreadFollowersRow({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const followers = ws.tasks.find((task) => task.id === taskId)?.followedBy
  if (!taskId || !followers?.length) return null
  const names = followers.map((follower) => follower.title).join(', ')
  return (
    <Row
      quiet
      icon={<Eye aria-hidden="true" />}
      title={t('{0} is following this thread', { 0: names })}
      value={
        <Button
          variant="ghost"
          size="icon-xs"
          className="-mr-1.5"
          disabled={busy}
          aria-label={t('Stop following')}
          title={t('Stop following: its reports no longer go to {0}', { 0: names })}
          onClick={() => {
            setBusy(true)
            void invoke('threads.unfollow', taskId)
              .catch((error: unknown) => notifyError(errorText(error), t('Stop following')))
              .finally(() => setBusy(false))
          }}
        >
          <X />
        </Button>
      }
    >
      <span className="min-w-0 truncate">{t('Followed by {0}', { 0: names })}</span>
    </Row>
  )
}

const ROUTING_SIZE: Record<NonNullable<StartedThread['routing']>['size'], string> = {
  strong: 'Strongest model for this task',
  mid: 'Mid-tier model for this task',
  small: 'Small model for this task',
}

/**
 * The threads the starting thread's agent started, as one card: a header saying how many, one row per thread with how
 * it is doing (each opens its thread, and its menu stops it reporting back), and Stop and Undo for all of them in the
 * card's action row. Threads started together for one request are headed by it, with how many have settled; their
 * one combined report follows when the last settles.
 */
export function ThreadsStartedCard({ threads, request }: { threads: StartedThread[]; request?: ReportRequest }) {
  useLanguage()
  const ws = useWorkspace()
  const followed = threads.every((thread) => thread.followed)
  const tasks = threads.flatMap((thread) => {
    const task = thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined
    return task ? [task] : []
  })
  const progress = request
    ? requestProgress(tasks.map((task) => threadLifecycle(task, task.goalState, task.lifecycle)))
    : null
  const local = threads.length === 1 ? tasks[0] : undefined
  const title = request
    ? request.text
    : followed
      ? threads.length === 1
        ? t('Following a thread')
        : t('Following {0} threads', { '0': threads.length })
      : threads.length === 1
        ? t('Started a thread')
        : t('Started {0} threads', { '0': threads.length })
  const single = threads.length === 1
  return (
    <TranscriptCard label={title} data-started-threads="" {...(request ? { 'data-request': '' } : {})}>
      <CardHeader
        icon={<GitFork />}
        title={request ? <span className="line-clamp-2 whitespace-normal">{title}</span> : title}
        {...(request
          ? {
              trailing: (
                <span className="flex-none text-caption text-muted-foreground" data-request-progress="">
                  {progress
                    ? t(progress.text, progress.values)
                    : t('{0} threads · one report when all settle', { '0': threads.length })}
                </span>
              ),
            }
          : {})}
      />
      <ul className="m-0 flex list-none flex-col gap-1 px-1.5 pt-0 pb-2.5">
        {threads.map((thread, index) => (
          <StartedRow key={thread.taskId || index} thread={thread} review={!single} />
        ))}
      </ul>
      <StartedThreadsActions threads={threads}>
        {single && local ? <ReviewChangesButton taskId={local.id} filled /> : null}
      </StartedThreadsActions>
    </TranscriptCard>
  )
}

/** A reason longer than this is clamped until opened. */
const LONG_REASON = 90

/**
 * One started thread: its status glyph, its title on up to two lines with the status word beside it, where it runs and
 * on what, why it stands there (opening to the whole story), and in a card of several threads its Review changes.
 */
function StartedRow({ thread, review }: { thread: StartedThread; review: boolean }) {
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const labelAccount = useAccountLabel('mention')
  const [open, setOpen] = useState(false)
  const task = thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined
  const view = startedView(thread, task, task?.goalState, t)
  // A limit that keeps it from starting says more than the line it waits in, and one that moved it says where to.
  const reason = task?.startLimit ? startLimitWords(task.startLimit) : view.reason
  const moved =
    task?.startMove && view.ongoing
      ? startMoveWords(task.startMove, labelAccount(task.startMove.to.provider, task.startMove.to.accountId))
      : null
  const routing = thread.routing
    ? [
        thread.routing.model,
        t(ROUTING_SIZE[thread.routing.size]),
        thread.routing.why === 'room'
          ? t('its provider has the most room')
          : thread.routing.why === 'rule'
            ? t('your model for this size')
            : thread.routing.why === 'allowed'
              ? t('on a provider you allow')
              : thread.routing.why === 'fallback'
                ? t('nothing in Models Ramu may pick fits, so it stays on this thread’s model')
                : '',
        thread.routing.fromList && thread.routing.why !== 'fallback' ? t('from Models Ramu may pick') : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const name = task?.title || thread.title
  const agent = cardAgent(task, thread)
  const provider = agent.provider
  const model = threadModelWords({ name, model: agent.model, effort: agent.effort, provider }, t)
  // A login the agent named is shown, on the one the thread is on now.
  const named = thread.namedLogin?.provider === provider ? thread.namedLogin : undefined
  const login = named && labelAccount(named.provider, task?.accountId ?? named.accountId)
  // One line: where it runs and on what.
  const meta: ReactNode[] = [
    thread.projectName === 'No project' ? (
      <span key="project" className="text-need" data-started-no-project="" title={t('Started without a project')}>
        {t('No project')}
      </span>
    ) : (
      thread.projectName
    ),
    model && provider ? <ProviderMark key="model" provider={provider} words={model} /> : model,
    login ? t('Login: {0}', { 0: login }) : '',
    thread.host ? t('on {0}', { '0': thread.host }) : '',
    task && !parentThreadId(task) ? t("Doesn't report back") : '',
  ].filter(Boolean)
  const reporting = !!task && !viewOnly && !!parentThreadId(task)
  const words = (
    <>
      <span
        className={cn(
          'line-clamp-2 [overflow-wrap:anywhere]',
          view.ongoing ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground',
        )}
        data-started-title=""
      >
        {name}
      </span>
      <span
        className="block max-w-full truncate text-caption font-normal text-muted-foreground"
        title={routing || undefined}
        data-started-meta=""
      >
        {meta.map((detail, at) => (
          <Fragment key={at}>
            {at ? ' · ' : ''}
            {detail}
          </Fragment>
        ))}
      </span>
    </>
  )
  const reasonTone = view.phase === 'failed' ? 'text-bad' : view.phase === 'needs-you' ? 'text-need' : 'text-soft'
  const expandable = !!view.detail || (reason?.length ?? 0) > LONG_REASON
  return (
    <li
      className="group/started flex min-w-0 gap-2 rounded-(--radius-s) px-2 py-1.5 hover:bg-hover"
      data-phase={view.phase}
    >
      <span className="grid h-5 w-4 flex-none place-items-center" aria-hidden="true">
        <StatusGlyph status={view.glyph} label={null} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <div className="flex w-full min-w-0 items-start gap-2">
          {task ? (
            <Button
              variant="link"
              className="h-auto min-w-0 flex-1 flex-col items-start gap-0 p-0 text-left whitespace-normal hover:no-underline"
              title={t('Open thread')}
              onClick={() => ws.openTask(task.id)}
            >
              {words}
            </Button>
          ) : (
            <div className="min-w-0 flex-1">{words}</div>
          )}
          {reporting && <ReportingMenu taskId={task.id} name={name} />}
          <span className={cn('flex-none text-caption font-medium', TONE[view.tone])} data-started-state="">
            {view.status}
          </span>
        </div>
        {moved && (
          <span className="text-caption text-soft [overflow-wrap:anywhere]" data-started-moved="">
            {moved}
          </span>
        )}
        {reason &&
          (expandable ? (
            <Button
              variant="link"
              className={cn(
                'h-auto max-w-full items-start gap-1 p-0 text-left text-caption font-normal whitespace-normal hover:no-underline',
                reasonTone,
              )}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              data-started-reason=""
            >
              <span className={cn('min-w-0 [overflow-wrap:anywhere]', !open && 'line-clamp-2')}>{reason}</span>
              <ChevronDown
                size={12}
                className={cn('mt-0.5 flex-none transition-transform', open && 'rotate-180')}
                aria-hidden="true"
              />
            </Button>
          ) : (
            <span className={cn('text-caption [overflow-wrap:anywhere]', reasonTone)} data-started-reason="">
              {reason}
            </span>
          ))}
        {open && view.detail && (
          <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]" data-started-detail="">
            {view.detail}
          </span>
        )}
        {review && task && <ReviewChangesButton taskId={task.id} filled />}
      </div>
    </li>
  )
}

/**
 * A thread's Review changes with its line counts: its review opens beside this chat, without going to that thread.
 * Absent while there is nothing to review.
 */
function ReviewChangesButton({ taskId, filled = false }: { taskId: string | null; filled?: boolean }) {
  const ws = useWorkspace()
  const changes = useThreadChanges(taskId)
  const [overrides] = useShortcutOverrides()
  if (!changes) return null
  // ⌘D reviews started threads from a chat; in a thread it reviews that thread, so no hint there.
  const shown = ws.tasks.find((task) => task.id === ws.ui.activeTaskId)
  const keys = 'chat.review' in overrides ? overrides['chat.review'] : REVIEW_KEYS
  const label = t('Review changes')
  return (
    <Button
      variant={filled ? 'secondary' : 'ghost'}
      size="xs"
      className={filled ? 'flex-none' : 'flex-none font-normal text-muted-foreground'}
      title={keys && shown && isConversation(shown) ? `${label} (${formatKeys(keys)})` : label}
      onClick={changes.open}
      data-review-changes=""
    >
      {label}
      <LineStats files={changes.files} />
    </Button>
  )
}

/**
 * The card's foot: what leads it, then Stop and Undo for threads an agent started by itself. Stop ends what they are
 * doing now, Undo also marks them done; both are gone once every one of them is done or archived.
 */
function StartedThreadsActions({ threads, children }: { threads: StartedThread[]; children?: ReactNode }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  const local = threads.filter((thread) => thread.taskId && !thread.host && !thread.error)
  const open = local.filter((thread) => {
    const task = ws.task(thread.taskId)
    return task && !task.doneAt && task.status !== 'archived'
  })
  // Stop is for threads with something to stop: one at work, asking, or waiting on its host. A thread that finished its
  // turn has nothing left for it.
  const stoppable = open.some((thread) => {
    const task = ws.task(thread.taskId)
    return !!task && (task.status === 'running' || task.status === 'needs-input' || !!task.hold)
  })
  const act = (undo: boolean) => {
    if (!canWrite()) return
    setBusy(true)
    void host
      .invoke(
        'threads.stopStarted',
        open.map((thread) => thread.taskId),
        undo,
      )
      .then(() => undo && setUndone(true))
      .catch((error) => notifyError(errorText(error), undo ? t('Undo') : t('Stop')))
      .finally(() => setBusy(false))
  }
  return (
    <CardActions>
      {children}
      {undone ? (
        <span className="px-2 text-caption text-muted-foreground">{t('Undone')}</span>
      ) : open.length ? (
        <>
          {stoppable && (
            <Button variant="secondary" size="xs" disabled={busy || viewOnly} onClick={() => act(false)}>
              <Square data-icon="inline-start" />
              {open.length > 1 ? t('Stop all') : t('Stop')}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            disabled={busy || viewOnly}
            title={t('Stops them and marks them done')}
            onClick={() => act(true)}
          >
            <Undo2 data-icon="inline-start" />
            {open.length > 1 ? t('Undo all') : t('Undo')}
          </Button>
        </>
      ) : null}
    </CardActions>
  )
}

/** A thread card's ⋯ menu, top right: Don't report back makes the thread the person's own. */
function ReportingMenu({ taskId, name }: { taskId: string; name: string }) {
  const host = useHost()
  const { canWrite } = useHostWriteAccess()
  return (
    <Menu
      label={t('Actions for {0}', { '0': name })}
      icon={<MoreHorizontal size={14} />}
      className={`${ICON_BUTTON_CLASS} -my-0.5 flex-none text-muted-foreground`}
      align="end"
      items={[
        {
          key: 'stop-reporting',
          label: (
            <>
              <MessageSquareOff size={14} /> {t("Don't report back")}
            </>
          ),
          title: t('It becomes your own thread and keeps running if this thread stops'),
          onSelect: () => {
            if (canWrite()) stopReporting(host.invoke, taskId, t("Don't report back"))
          },
        },
      ]}
    />
  )
}

/** A thread's provider mark beside the words that name its model or provider. */
function ProviderMark({ provider, words }: { provider: AgentProvider; words: string }) {
  return (
    <span title={providerName(provider)}>
      <ProviderIcon provider={provider} size={12} className="mr-1 inline-block align-[-2px]" />
      {words}
    </span>
  )
}

const REPORT_TITLES: Record<ThreadReportOutcome, string> = {
  completed: '{0} finished',
  'needs-input': '{0} is waiting for you',
  failed: '{0} failed',
  interrupted: '{0} was interrupted',
  cancelled: '{0} was stopped',
}

/**
 * A message this thread did not get from the person: another thread's report, a note its agent wrote, or
 * someone in a linked chat app. The agent here received the full message; the person reads who sent it, quieter than
 * their own messages, one click from that thread. `answered` folds a report the agent here has answered since.
 */
export function ThreadMessageCard({
  from,
  at,
  answered = false,
  here,
}: {
  from: Exclude<MessageOrigin, { kind: 'ramu' }>
  at?: number
  answered?: boolean
  /** The thread whose transcript shows the card, so a report there can stop coming. */
  here?: string
}) {
  useLanguage()
  if (from.kind === 'thread-report') return <ThreadReports report={from} at={at} answered={answered} here={here} />
  return <MessageFrom from={from} at={at} />
}

const TONE: Record<ReportTone, string> = {
  good: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  muted: 'text-muted-foreground',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
}

/** The sending thread's title, as a link to it where it is a thread on this host. */
export function ThreadLink({
  taskId,
  host,
  title,
  wrap = false,
}: {
  taskId?: string
  host?: string
  title: string
  /** Let the title take two lines, where a card gives it the room. */
  wrap?: boolean
}) {
  const clamp = wrap ? 'line-clamp-2 whitespace-normal [overflow-wrap:anywhere]' : 'truncate'
  const ws = useWorkspace()
  const openable = !host && !!taskId && ws.tasks.some((task) => task.id === taskId)
  if (!openable) return <span className={cn('min-w-0', clamp)}>{title}</span>
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto max-w-full min-w-0 shrink justify-start p-0 text-left font-medium whitespace-normal text-foreground"
      title={t('Open thread')}
      onClick={() => ws.openTask(taskId!)}
    >
      <span className={cn('min-w-0', clamp)}>{title}</span>
    </Button>
  )
}

/**
 * A report, or several that reached the chat close together: one card per thread, under one line when there are
 * several, so each says its result at a glance.
 */
function ThreadReports({
  report,
  at,
  answered,
  here,
}: {
  report: Extract<MessageOrigin, { kind: 'thread-report' }>
  at?: number
  answered: boolean
  here?: string
}) {
  const { also, request, ...first } = report
  if (!also?.length) return <ThreadReportRow report={first} at={at} answered={answered} here={here} />
  // Chats recorded before reports were joined by thread can hold one thread twice.
  const all = collapseReports([first, ...also])
  if (request) return <RequestReport request={request} reports={all} at={at} answered={answered} here={here} />
  if (all.length === 1) return <ThreadReportRow report={all[0]!} at={at} answered={answered} here={here} />
  const headline = reportsHeadline(all)
  const label = t(headline.text, headline.values)
  return (
    <div className="my-2 flex min-w-0 flex-col gap-1.5" role="group" aria-label={label} data-thread-reports="">
      <span className="px-1 text-caption text-muted-foreground">{label}</span>
      {all.map((entry) => (
        <ThreadReportRow key={entry.taskId} report={entry} at={at} answered={answered} here={here} grouped />
      ))}
    </div>
  )
}

/**
 * Every report of threads started together for one request, as one card: the request, how it went, then what needs the
 * person, what landed, what is done and what was skipped. Each thread is one line that opens to its full report.
 */
function RequestReport({
  request,
  reports,
  at,
  answered,
  here,
}: {
  request: ReportRequest
  reports: ThreadReportOrigin[]
  at?: number
  answered: boolean
  here?: string
}) {
  const headline = requestHeadline(reports)
  return (
    <TranscriptCard label={request.text} data-request-report="">
      <CardHeader
        icon={<GitFork />}
        stacked
        title={
          <span className="flex min-w-0 flex-col">
            <span className="line-clamp-2 whitespace-normal">{request.text}</span>
            <span className="truncate text-caption font-normal text-muted-foreground">
              {t(headline.text, headline.values)}
            </span>
          </span>
        }
        at={at}
      />
      <CardBody>
        {requestSections(reports).map(({ section, reports: entries }) => (
          <section
            key={section}
            className="flex min-w-0 flex-col gap-1.5"
            aria-label={t(REQUEST_SECTION_LABELS[section])}
            data-request-section={section}
          >
            <span className={`px-1 text-caption ${section === 'needs-you' ? 'text-need' : 'text-muted-foreground'}`}>
              {t(REQUEST_SECTION_LABELS[section])}
            </span>
            {entries.map((entry) => (
              <ThreadReportRow key={entry.taskId} report={entry} answered={answered} here={here} grouped />
            ))}
          </section>
        ))}
      </CardBody>
    </TranscriptCard>
  )
}

/** Words longer than this, or on more lines, are clamped. */
const LONG_WORDS = 240

/**
 * A thread's report as a thread card, the same card its start drew: the thread's status glyph, title and state word,
 * its branch and the time; then where its work stands and why it stopped, one line each; its own words, clamped. The
 * next step leads the action row (Review request or Answer), then Review changes and Open thread, with Show
 * more at the end opening the words. A report the chat already answered, or one of a batch, folds to its header until opened.
 */
function ThreadReportRow({
  report,
  at,
  answered,
  grouped = false,
  here,
}: {
  report: ThreadReportOrigin
  at?: number
  answered: boolean
  grouped?: boolean
  here?: string
}) {
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const [open, setOpen] = useState(false)
  const show = reportShow(report, { answered, grouped })
  const local = !report.host && !!report.taskId
  const task = local ? ws.tasks.find((entry) => entry.id === report.taskId) : undefined
  const live: ReportLive | null = task ? { lifecycle: threadLifecycle(task, task.goalState, task.lifecycle) } : null
  const stateKey = reportState(report, live)
  const state = REPORT_STATES[stateKey]
  const ongoing = reportOngoing(stateKey, live)
  const delivery = reportDelivery(report, t, live)
  const commitHash = reportCommit(report)
  const words = reportWords(report)
  const short = shortReport(report, t)
  const prs = reportPullRequests(task)
  // An open pull request's own line says it is in one, and carries the commit, so the delivery line says neither again.
  const where = prs.length && delivery?.state === 'pull-request' ? null : delivery
  const commit = prs.length ? null : commitHash
  // Its open pull requests have lines of their own, so the delivery line names one only once none is open.
  const pullRequest = !prs.length && short.link?.kind === 'url' ? short.link : null
  const [merging, setMerging] = useState<string | null>(null)
  const mergingPr = prs.find((pr) => pr.url === merging)
  const mergeable = viewOnly ? [] : prs.filter((pr) => pr.merge)
  const pictures = show === 'line' && !open ? [] : reportPictures(report)
  const folded = show === 'line' && !open
  const message = words.message ?? ''
  const longMessage = message.length > LONG_WORDS || message.split('\n').length > 3
  const expandable = folded || longMessage
  const title = t(
    report.unconfirmed
      ? 'Can’t confirm {0} is still running'
      : report.midWork
        ? '{0} stopped mid-work'
        : REPORT_TITLES[report.outcome],
    { '0': report.title },
  )
  const ask = reportAsk(report, live)
  const createRepo = task && !viewOnly && live ? pullRequestRepo(live.lifecycle) : null
  const provider = leadProvider(task)
  const elsewhere = report.host ? t('on {0}', { '0': report.host }) : ''
  const reporting = !!task && !viewOnly && reportsHere(task, here)
  const meta =
    provider || report.branch || elsewhere ? (
      <>
        {provider && <ProviderMark provider={provider} words={providerName(provider)} />}
        {report.branch && (
          <>
            {provider ? ' · ' : ''}
            <span className="font-mono">{report.branch}</span>
          </>
        )}
        {elsewhere && (provider || report.branch ? ` · ${elsewhere}` : elsewhere)}
      </>
    ) : undefined
  return (
    <TranscriptCard
      label={title}
      role="note"
      className={grouped ? 'my-0' : undefined}
      data-thread-report={open ? 'open' : show}
    >
      <CardHeader
        icon={<StatusGlyph status={REPORT_GLYPHS[stateKey]} label={null} />}
        stacked
        muted={!ongoing}
        title={
          <span className="flex min-w-0 flex-col items-start">
            <ThreadLink taskId={report.taskId} host={report.host} title={report.title} wrap />
            {meta && <span className="max-w-full truncate text-caption font-normal text-muted-foreground">{meta}</span>}
          </span>
        }
        trailing={
          <span className={`flex-none text-caption font-medium ${TONE[state.tone]}`} data-report-state="">
            {t(reportStateLabel(report, stateKey))}
          </span>
        }
        at={at}
        menu={reporting ? <ReportingMenu taskId={task.id} name={report.title} /> : undefined}
      />
      {!folded && (
        <CardBody>
          {(where || commit) && (
            <CardLine icon={<GitCommitHorizontal />} tone={where?.tone ?? 'muted'} data-report-delivery="">
              {where && <span className="flex-none">{where.text}</span>}
              {where && commit && (
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
              )}
              {commit && (
                <span className="flex-none font-mono text-muted-foreground" title={t('Commit {0}', { 0: commit })}>
                  {commit.slice(0, 7)}
                </span>
              )}
              {pullRequest && (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto flex-none p-0 text-caption"
                  onClick={() => void openOnThisComputer('app.openExternal', pullRequest.url)}
                >
                  {pullRequest.text}
                  <ExternalLink data-icon="inline-end" />
                </Button>
              )}
            </CardLine>
          )}
          {prs.map((pr) => (
            <CardLine key={pr.url} icon={<GitPullRequest />} tone={pr.tone} data-report-pull-request="">
              <Button
                variant="link"
                size="sm"
                className="h-auto flex-none p-0 text-caption"
                onClick={() => void openOnThisComputer('app.openExternal', pr.url)}
              >
                #{pr.number}
                <ExternalLink data-icon="inline-end" />
              </Button>
              <span className="min-w-0 truncate">{pr.status.map((key) => t(key)).join(' · ')}</span>
              {commitHash && pr === prs[0] && (
                <span className="flex-none font-mono text-muted-foreground" title={t('Commit {0}', { 0: commitHash })}>
                  {commitHash.slice(0, 7)}
                </span>
              )}
            </CardLine>
          ))}
          {words.reason && (
            <div
              className={`flex min-w-0 items-start gap-2 text-caption ${report.outcome === 'failed' ? 'text-bad' : 'text-need'}`}
              role="status"
              data-report-reason=""
            >
              <span className="grid h-4 w-4 flex-none place-items-center" aria-hidden="true">
                <CircleAlert size={13} />
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">{words.reason}</span>
            </div>
          )}
          {earlierReportLines(report).map((line, index) => (
            <CardLine key={`earlier-${index}`} icon={<CircleAlert />} tone="muted" data-report-earlier="">
              <span className="min-w-0 truncate">{t(line.text, line.values)}</span>
            </CardLine>
          ))}
          {message && (
            <CardFold folded={longMessage && !open} data-report-message="">
              <MarkdownText density="compact" className="msg assistant pt-1 text-foreground">
                {message}
              </MarkdownText>
            </CardFold>
          )}
          {pictures.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label={t('Screenshots')}>
              {pictures.map((picture) => (
                <ChatMarkdownImage
                  key={picture.src}
                  src={picture.src}
                  alt={picture.alt}
                  taskId={local ? report.taskId : undefined}
                  className="block h-16 max-w-28 rounded-(--radius-s) bg-fill object-cover"
                />
              ))}
            </div>
          )}
        </CardBody>
      )}
      {(task || expandable) && (
        <CardActions more={expandable ? { open, onToggle: () => setOpen(!open) } : undefined}>
          {mergeable.map((pr) => (
            <Button key={pr.url} variant="secondary" size="xs" onClick={() => setMerging(pr.url)} data-report-merge="">
              <GitMerge data-icon="inline-start" />
              {mergeable.length > 1 ? t('Merge #{0}', { 0: pr.number }) : t('Merge')}
            </Button>
          ))}
          {ask && task && (
            <Button
              variant="secondary"
              size="xs"
              className="text-need"
              onClick={() => ws.openTask(report.taskId)}
              data-report-ask={ask}
            >
              {t(REPORT_ASK_LABELS[ask])}
            </Button>
          )}
          {createRepo && (
            <Button variant="secondary" size="xs" onClick={() => void openCreatePullRequest(report.taskId, createRepo)}>
              <GitPullRequest data-icon="inline-start" />
              {t('Create pull request')}
            </Button>
          )}
          {task && <ReviewChangesButton taskId={report.taskId} filled />}
          {task && !ask && (
            <Button variant="secondary" size="xs" onClick={() => ws.openTask(report.taskId)}>
              {t('Open thread')}
            </Button>
          )}
        </CardActions>
      )}
      {task && mergingPr && (
        <Suspense fallback={null}>
          <ReportMergeDialog taskId={task.id} pr={mergingPr} onClose={() => setMerging(null)} />
        </Suspense>
      )}
    </TranscriptCard>
  )
}

/**
 * The card's "Budi in Team on Telegram" with the sender's name opening their entry in People, on the host the message
 * came to. Only a channel message with an entry draws it, so other messages never read the host.
 */
function SenderLink({ label, sender, personId }: { label: string; sender: string; personId: string }) {
  const hostId = useHost().id
  const at = label.indexOf(sender)
  return (
    <>
      {label.slice(0, at)}
      <InlineAction
        tone="muted"
        aria-label={t('Open {0} in People', { '0': sender })}
        onClick={() => openChannelPerson(personId, hostId)}
      >
        {sender}
      </InlineAction>
      {label.slice(at + sender.length)}
    </>
  )
}

/**
 * A message from another thread (or an earlier host's main chat) or someone in a linked chat app, as an incoming
 * message: who sent it (a link to that thread, or to the person in People) and when, then what it said, folded with
 * Show more when long. The person's own messages keep the message bubble.
 */
function MessageFrom({ from, at }: { from: Exclude<MessageOrigin, { kind: 'ramu' | 'thread-report' }>; at?: number }) {
  const ws = useWorkspace()
  const thread = from.kind === 'thread-message' ? from : null
  const provider = leadProvider(
    thread?.taskId && !thread.host ? ws.tasks.find((task) => task.id === thread.taskId) : undefined,
  )
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, t)
  const detail = from.detail ?? ''
  return (
    <IncomingMessage
      label={label}
      icon={
        from.kind === 'channel-message' ? (
          <MessageCircle />
        ) : provider ? (
          <span title={providerName(provider)}>
            <ProviderIcon provider={provider} size={14} />
          </span>
        ) : (
          <MessageSquareShare />
        )
      }
      sender={
        thread && !thread.ramuChat ? (
          <span className="flex min-w-0 items-center gap-1">
            <span className="flex-none font-normal">{t('From')}</span>
            <ThreadLink taskId={thread.taskId} host={thread.host} title={thread.title} />
          </span>
        ) : from.kind === 'channel-message' && from.personId && label.includes(from.sender) ? (
          <SenderLink label={label} sender={from.sender} personId={from.personId} />
        ) : (
          label
        )
      }
      meta={
        thread?.host
          ? t('on {0}', { '0': thread.host })
          : from.kind === 'channel-message'
            ? from.conversation
            : undefined
      }
      at={at}
      body={
        detail ? (
          <MarkdownText density="compact" className="msg assistant text-foreground">
            {detail}
          </MarkdownText>
        ) : undefined
      }
      more={isLongMessage(detail) ? 'long' : undefined}
      data-message-from=""
      data-incoming-kind={from.kind === 'channel-message' ? 'channel' : 'thread'}
    />
  )
}
