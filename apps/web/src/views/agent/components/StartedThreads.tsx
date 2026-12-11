import { useState } from 'react'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import type { StatusKind } from '@ramu/shared/tokens'
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleX,
  Copy,
  ExternalLink,
  Eye,
  GitFork,
  GitMerge,
  Hourglass,
  LoaderCircle,
  GitCommitHorizontal,
  MessageCircle,
  MessageSquareShare,
  MessageSquareOff,
  MoreHorizontal,
  Square,
  Undo2,
  X,
} from '@/icons'
import { channelOriginTitle } from '@ramu/shared/chat/channelOrigin'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import {
  REPORT_ASK_LABELS,
  REPORT_GLYPHS,
  REPORT_STATES,
  reportAsk,
  reportCheckSummary,
  reportCommit,
  reportChecks,
  reportDelivery,
  reportPictures,
  reportShow,
  reportState,
  reportWords,
  shortReport,
  type ReportCheck,
  type ReportLive,
  type ReportTone,
} from '@ramu/shared/chat/threadReport'
import { lifecycleChip, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import type { TranslationValues } from '@ramu/shared/i18n'
import { helperModelLabel } from '@ramu/shared/chat/helperPresentation'
import type { MessageOrigin, StartedThread, Task, ThreadReportOrigin, ThreadReportOutcome } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { MarkdownText } from '../../../chat/MarkdownText'
import { ChatMarkdownImage } from '../../../chat/ChatImage'
import { formatLocale, t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { useHost } from '../../../workspace/HostProvider'
import { openChannelPerson } from '../../../connectors/ChannelPeople'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { notifyError } from '../../../chat/Notifications'
import { errorText } from '../../../lib/errors'
import { GHOST_TEXT_BUTTON_CLASS, ICON_BUTTON_CLASS } from '../styles'
import { Menu } from '../../../Menu'
import { parentThreadId } from '@ramu/shared/workThreads'
import { stopReporting } from '../../../workspace/stopReporting'
import { CardActions, CardBody, CardFold, CardHeader, CardLine, TranscriptCard } from '../../../chat/TranscriptCard'
import { openReview, useReviews } from '../../../git/reviews'
import { copyText, invoke as openOnThisComputer } from '../../../ipc'
import { deliverThread, threadDeliverable } from '../../../workspace/deliverThread'

/** The header chip on a thread an agent started: it opens the starting thread. */
export function ThreadOriginChip({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const origin = ws.tasks.find((task) => task.id === taskId)?.startedFrom
  if (!origin) return null
  // A thread another host's agent started cannot be opened from here: it names that host and its thread there.
  if (origin.host)
    return (
      <span
        className="header-fit inline-flex max-w-[260px] items-center gap-1 text-caption text-muted-foreground"
        title={t('Started by an agent on {0}', { '0': origin.host })}
      >
        <GitFork size={13} aria-hidden="true" />
        <span className="min-w-0 truncate">
          {t('From {0} on {1}', { '0': origin.title ?? t('another thread'), '1': origin.host })}
        </span>
      </span>
    )
  if (!origin.taskId) return null
  const starter = origin.taskId
  const label = t('From {0}', { '0': origin.title ?? t('another thread') })
  return (
    <Button
      variant="ghost"
      size="sm"
      className={`${GHOST_TEXT_BUTTON_CLASS} header-fit max-w-[260px]`}
      title={threadOriginLabel(origin, t)}
      onClick={() => ws.openTask(starter)}
    >
      <GitFork size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  )
}

/**
 * A thread follows another it messaged without starting it, so that thread's reports go to it. The person sees that
 * here and can stop it; it follows again only if it messages the thread again.
 */
export function ThreadFollowersChip({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const followers = ws.tasks.find((task) => task.id === taskId)?.followedBy
  if (!taskId || !followers?.length) return null
  const names = followers.map((follower) => follower.title).join(', ')
  const label = t('{0} is following this thread', { 0: names })
  return (
    <span
      className="header-fit inline-flex max-w-[300px] items-center gap-1 text-caption text-muted-foreground"
      title={label}
    >
      <Eye size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{t('Followed by {0}', { 0: names })}</span>
      <Button
        variant="ghost"
        size="icon-xs"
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
        <X size={12} />
      </Button>
    </span>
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
 * card's action row.
 */
export function ThreadsStartedCard({ threads }: { threads: StartedThread[] }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const followed = threads.every((thread) => thread.followed)
  const title = followed
    ? threads.length === 1
      ? t('Following a thread')
      : t('Following {0} threads', { '0': threads.length })
    : threads.length === 1
      ? t('Started a thread')
      : t('Started {0} threads', { '0': threads.length })
  const estimate = threads.reduce((sum, thread) => sum + (thread.estimate ?? 0), 0)
  // A cost only when every thread has one; a partial sum would read as the whole.
  const estimateUsd = threads.every((thread) => thread.estimateUsd !== undefined)
    ? threads.reduce((sum, thread) => sum + thread.estimateUsd!, 0)
    : null
  return (
    <TranscriptCard label={title} data-started-threads="">
      <CardHeader
        icon={<GitFork />}
        title={title}
        meta={
          estimate > 0 ? (
            <span title={t('From what threads agents started on this host used over the last 30 days')}>
              {t(estimateUsd === null ? 'about {0} tokens' : 'about {0} tokens, {1}', {
                '0': new Intl.NumberFormat(formatLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(
                  estimate,
                ),
                '1':
                  estimateUsd === null
                    ? ''
                    : new Intl.NumberFormat(formatLocale(), { style: 'currency', currency: 'USD' }).format(estimateUsd),
              })}
            </span>
          ) : undefined
        }
      />
      <ul className="m-0 flex list-none flex-col px-1.5 pt-0 pb-1">
        {threads.map((thread, index) => {
          const task = thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined
          const status = task ? startedState(task) : null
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
                      : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : ''
          const name = task?.title || thread.title
          const where = [
            thread.projectName,
            thread.host ? t('on {0}', { '0': thread.host }) : '',
            helperModelLabel({ name, model: thread.model, effort: thread.effort }, t),
          ]
            .filter(Boolean)
            .join(' · ')
          // One line: what it is doing (or what went wrong), then where it runs and on what; why that model is on hover.
          const reason = thread.error ? (
            <span className="text-bad">{thread.error}</span>
          ) : (
            [
              status ? t(status.label, status.values) : '',
              thread.pending ? t('Waiting for {0}', { '0': thread.host ?? '' }) : '',
              task && !parentThreadId(task) ? t("Doesn't report back") : '',
            ]
              .filter(Boolean)
              .join(' · ')
          )
          const reporting = !!task && !viewOnly && !!parentThreadId(task)
          return (
            <li key={thread.taskId || index} className="group/started flex min-w-0 items-center">
              <Row
                className="min-w-0 flex-1"
                lead={
                  <StatusGlyph
                    status={thread.error ? 'failed' : (status?.glyph ?? (thread.pending ? 'idle' : 'running'))}
                    label={null}
                  />
                }
                title={name}
                reason={reason || undefined}
                meta={where || undefined}
                tooltip={[routing, thread.error ?? ''].filter(Boolean).join('\n')}
                {...(task ? { onClick: () => ws.openTask(task.id) } : {})}
              />
              {reporting && (
                <Menu
                  label={t('Actions for {0}', { '0': name })}
                  icon={<MoreHorizontal size={14} />}
                  className={`${ICON_BUTTON_CLASS} opacity-0 group-hover/started:opacity-100 group-focus-within/started:opacity-100 aria-expanded:opacity-100`}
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
                        if (canWrite()) stopReporting(host.invoke, task.id, t("Don't report back"))
                      },
                    },
                  ]}
                />
              )}
            </li>
          )
        })}
      </ul>
      <StartedThreadsActions threads={threads} row />
    </TranscriptCard>
  )
}

/**
 * Stop and Undo for threads an agent started by itself: Stop ends what they are doing now, Undo also marks them done.
 * Gone once every one of them is done or archived.
 */
export function StartedThreadsActions({
  threads,
  stop = true,
  row = false,
}: {
  threads: StartedThread[]
  /** Offer Stop as well as Undo; off where each thread's own card has its Stop. */
  stop?: boolean
  /** Drawn as the card's action row rather than beside a heading. */
  row?: boolean
}) {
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
  if (!undone && !open.length) return null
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
  const buttons = undone ? (
    <span className="px-2 text-caption text-muted-foreground">{t('Undone')}</span>
  ) : (
    <>
      {stop && (
        <Button variant="ghost" size="xs" disabled={busy || viewOnly} onClick={() => act(false)}>
          <Square data-icon="inline-start" />
          {t('Stop')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="xs"
        disabled={busy || viewOnly}
        title={t('Stops them and marks them done')}
        onClick={() => act(true)}
      >
        <Undo2 data-icon="inline-start" />
        {t('Undo')}
      </Button>
    </>
  )
  return row ? (
    <CardActions>{buttons}</CardActions>
  ) : (
    <span className="flex flex-none items-center gap-1">{buttons}</span>
  )
}

/**
 * How a started thread is doing now, so the starting thread shows progress without opening each one: the same state
 * its sidebar row reads (`threadStatus`), so a thread waiting on another reads as waiting here too, never as working or
 * finished; finished work that has not landed reads Ready to deliver rather than done.
 */
function startedState(task: Task): { label: string; values?: TranslationValues; glyph: StatusKind } | null {
  if (task.status === 'archived') return { label: 'Archived', glyph: 'idle' }
  const status = threadStatus(task, false, task.goalState)
  if (status) return { label: status.short, values: status.values, glyph: statusKind(status) }
  if (threadDeliverable(task)) return { label: 'Ready to deliver', glyph: 'idle' }
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  if (lifecycle.state === 'delivered' || lifecycle.state === 'verified' || lifecycle.outcome === 'finished') {
    const chip = lifecycleChip(lifecycle)
    return { label: chip.label, values: chip.values, glyph: 'done' }
  }
  return null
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
}: {
  from: Exclude<MessageOrigin, { kind: 'ramu' }>
  at?: number
  answered?: boolean
}) {
  useLanguage()
  if (from.kind === 'thread-report') return <ThreadReports report={from} at={at} answered={answered} />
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
function ThreadLink({ taskId, host, title }: { taskId?: string; host?: string; title: string }) {
  const ws = useWorkspace()
  const openable = !host && !!taskId && ws.tasks.some((task) => task.id === taskId)
  if (!openable) return <span className="min-w-0 truncate">{title}</span>
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto max-w-full min-w-0 shrink justify-start truncate p-0 font-medium text-foreground"
      title={t('Open thread')}
      onClick={() => ws.openTask(taskId!)}
    >
      <span className="min-w-0 truncate">{title}</span>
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
}: {
  report: Extract<MessageOrigin, { kind: 'thread-report' }>
  at?: number
  answered: boolean
}) {
  const { also, ...first } = report
  if (!also?.length) return <ThreadReportRow report={first} at={at} answered={answered} />
  const all = [first, ...also]
  const label = t('Updates from {0} threads', { '0': all.length })
  return (
    <div className="my-2 flex min-w-0 flex-col gap-1.5" role="group" aria-label={label} data-thread-reports="">
      <span className="px-1 text-caption text-muted-foreground">{label}</span>
      {all.map((entry) => (
        <ThreadReportRow key={entry.taskId} report={entry} at={at} answered={answered} grouped />
      ))}
    </div>
  )
}

/** Words longer than this, or on more lines, are clamped. */
const LONG_WORDS = 240

const CHECK_ICON: Record<ReportCheck['verdict'], typeof CircleCheck> = {
  passed: CircleCheck,
  failed: CircleX,
  running: LoaderCircle,
  stale: CircleAlert,
  masked: CircleHelp,
  'no-tests': CircleAlert,
}

/**
 * A thread's report as a thread card, the same card its start drew: the thread's status glyph, title and state word,
 * its branch and the time; then where its work stands, how its checks went and why it stopped, one line each; its own
 * words, clamped. The next step leads the action row (Deliver, Review request or Answer), then Open diff and Open
 * thread, with Show more at the end opening the words, each check and its notes. A report the chat already answered,
 * or one of a batch, folds to its header until opened.
 */
function ThreadReportRow({
  report,
  at,
  answered,
  grouped = false,
}: {
  report: ThreadReportOrigin
  at?: number
  answered: boolean
  grouped?: boolean
}) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const { reviews } = useReviews()
  const [open, setOpen] = useState(false)
  const [delivering, setDelivering] = useState(false)
  const show = reportShow(report, { answered, grouped })
  const local = !report.host && !!report.taskId
  const task = local ? ws.tasks.find((entry) => entry.id === report.taskId) : undefined
  const live: ReportLive | null = task
    ? { lifecycle: threadLifecycle(task, task.goalState, task.lifecycle), delivery: task.delivery }
    : null
  const stateKey = reportState(report, live)
  const state = REPORT_STATES[stateKey]
  const where = reportDelivery(report, t, live)
  const commit = reportCommit(report)
  const checks = reportChecks(report, t)
  const summary = reportCheckSummary(report, t)
  const words = reportWords(report)
  const short = shortReport(report, t)
  const notes = report.unobserved?.length ? short.notes.slice(-report.unobserved.length) : []
  const pullRequest = short.link?.kind === 'url' ? short.link : null
  const pictures = show === 'line' && !open ? [] : reportPictures(report)
  const review = local ? reviews.findLast((entry) => entry.taskId === report.taskId) : undefined
  const deliverable = !!task && !viewOnly && threadDeliverable(task)
  const folded = show === 'line' && !open
  const message = words.message ?? ''
  const longMessage = message.length > LONG_WORDS || message.split('\n').length > 3
  const expandable = folded || longMessage || checks.length > 0 || notes.length > 0
  const title = t(report.midWork ? '{0} stopped mid-work' : REPORT_TITLES[report.outcome], { '0': report.title })
  const ask = reportAsk(report, live)
  const deliver = () => {
    if (!canWrite()) return
    setDelivering(true)
    void deliverThread(invoke, report.taskId)
      .catch((error: unknown) => notifyError(errorText(error), t('Deliver')))
      .finally(() => setDelivering(false))
  }
  const meta = [report.branch, report.host ? t('on {0}', { '0': report.host }) : ''].filter(Boolean).join(' · ')
  return (
    <TranscriptCard
      label={title}
      role="note"
      className={grouped ? 'my-0' : undefined}
      data-thread-report={open ? 'open' : show}
    >
      <CardHeader
        icon={<StatusGlyph status={REPORT_GLYPHS[stateKey]} label={null} />}
        title={<ThreadLink taskId={report.taskId} host={report.host} title={report.title} />}
        meta={meta ? <span className="font-mono">{meta}</span> : undefined}
        trailing={
          <span className={`flex-none text-caption ${TONE[state.tone]}`} data-report-state="">
            {t(state.label)}
          </span>
        }
        at={at}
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
          {summary && (
            <CardLine
              icon={summary.tone === 'bad' ? <CircleX /> : summary.tone === 'good' ? <CircleCheck /> : <CircleHelp />}
              tone={summary.tone}
              data-report-checks=""
            >
              <span className="min-w-0 truncate">{summary.text}</span>
            </CardLine>
          )}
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
          {report.followUps?.map((note, index) => (
            <CardLine key={index} icon={<Hourglass />}>
              <span className="min-w-0 truncate">{t('Follow-up due: {0}', { '0': note })}</span>
            </CardLine>
          ))}
          {message && (
            <CardFold folded={longMessage && !open} data-report-message="">
              <MarkdownText className="msg assistant pt-1 text-foreground">{message}</MarkdownText>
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
          {open && checks.length > 0 && (
            <ul className="m-0 flex list-none flex-col p-0" aria-label={t('Checks')} data-report-check-rows="">
              {checks.map((check) => (
                <CheckRow key={check.command} check={check} />
              ))}
            </ul>
          )}
          {open && notes.length > 0 && (
            <ul className="m-0 list-none p-0 pl-6 text-caption text-need" aria-label={t('Notes')}>
              {notes.map((note) => (
                <li key={note} className="[overflow-wrap:anywhere]">
                  {note}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      )}
      {(deliverable || (ask && task) || task || review || expandable) && (
        <CardActions
          more={
            expandable
              ? {
                  open,
                  onToggle: () => setOpen(!open),
                  ...(notes.length ? { label: t('Show more · {0} notes', { 0: notes.length }) } : {}),
                }
              : undefined
          }
        >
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
          {deliverable && (
            <Button variant="secondary" size="xs" disabled={delivering} onClick={deliver} data-report-deliver="">
              {delivering ? (
                <LoaderCircle className="spin [animation:spin_0.9s_linear_infinite]" data-icon="inline-start" />
              ) : (
                <GitMerge data-icon="inline-start" />
              )}
              {t('Deliver')}
            </Button>
          )}
          {review && (
            <Button
              variant="ghost"
              size="xs"
              className="font-normal text-muted-foreground"
              onClick={() => openReview(ws, { id: review.id, taskId: review.taskId })}
            >
              {t('Open diff')}
            </Button>
          )}
          {task && !ask && (
            <Button
              variant="ghost"
              size="xs"
              className="font-normal text-muted-foreground"
              onClick={() => ws.openTask(report.taskId)}
            >
              {t('Open thread')}
            </Button>
          )}
        </CardActions>
      )}
    </TranscriptCard>
  )
}

/** One check when the card is open: its mark, short name and time, the full command on hover and copied with a click. */
function CheckRow({ check }: { check: ReportCheck }) {
  const Icon = CHECK_ICON[check.verdict]
  return (
    <li className="group/check flex min-h-6 min-w-0 items-center gap-2 text-caption" data-check-verdict={check.verdict}>
      <Icon
        size={13}
        className={`flex-none ${TONE[check.tone]}${check.verdict === 'running' ? ' spin [animation:spin_0.9s_linear_infinite]' : ''}`}
        aria-label={check.status}
      />
      <span className="min-w-0 truncate text-foreground" title={check.command}>
        {check.label}
      </span>
      {check.verdict !== 'passed' && check.verdict !== 'failed' && (
        <span className="flex-none text-muted-foreground">{check.status}</span>
      )}
      {check.duration && <span className="ml-auto flex-none text-muted-foreground tabular-nums">{check.duration}</span>}
      <Button
        variant="ghost"
        size="icon-xs"
        className={`${check.duration ? '' : 'ml-auto '}flex-none text-muted-foreground opacity-0 group-hover/check:opacity-100 focus-visible:opacity-100`}
        aria-label={t('Copy command: {0}', { 0: check.command })}
        title={check.command}
        onClick={() => void copyText(check.command)}
      >
        <Copy size={12} />
      </Button>
    </li>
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

/** Text longer than this folds to a few lines with Show more. */
const LONG_MESSAGE = 600

/**
 * A message from another thread (or an earlier host's main chat) or a linked chat app, as a card: who sent it (a link to that thread) and
 * when, then what it said, folded with Show more when long. It sits apart from the person's own messages, which keep
 * the message bubble.
 */
function MessageFrom({ from, at }: { from: Exclude<MessageOrigin, { kind: 'ramu' | 'thread-report' }>; at?: number }) {
  const [open, setOpen] = useState(false)
  const thread = from.kind === 'thread-message' ? from : null
  const label =
    from.kind === 'channel-message'
      ? channelOriginTitle(from, t)
      : from.ramuChat
        ? t('Message from Ramu’s chat')
        : t('Message from {0}', { '0': from.title })
  const Icon = from.kind === 'channel-message' ? MessageCircle : MessageSquareShare
  const detail = from.detail ?? ''
  const long = detail.length > LONG_MESSAGE || detail.split('\n').length > 10
  return (
    <TranscriptCard label={label} role="note" data-message-from="">
      <CardHeader
        icon={<Icon />}
        title={
          thread && !thread.ramuChat ? (
            <span className="flex min-w-0 items-center gap-1">
              <span className="flex-none font-normal text-muted-foreground">{t('From')}</span>
              <ThreadLink taskId={thread.taskId} host={thread.host} title={thread.title} />
            </span>
          ) : from.kind === 'channel-message' && from.personId && label.includes(from.sender) ? (
            <SenderLink label={label} sender={from.sender} personId={from.personId} />
          ) : from.kind === 'channel-message' ? (
            label
          ) : (
            t('From Ramu’s chat')
          )
        }
        meta={thread?.host ? t('on {0}', { '0': thread.host }) : undefined}
        at={at}
      />
      {detail && (
        <CardBody>
          <CardFold folded={long && !open}>
            <MarkdownText className="msg assistant text-foreground">{detail}</MarkdownText>
          </CardFold>
        </CardBody>
      )}
      {long && <CardActions more={{ open, onToggle: () => setOpen(!open) }} />}
    </TranscriptCard>
  )
}
