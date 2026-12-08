import { useState } from 'react'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import type { StatusKind } from '@ramu/shared/tokens'
import {
  ChevronDown,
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
  MessageCircle,
  MessageSquareShare,
  X,
} from '@/icons'
import { channelOriginTitle } from '@ramu/shared/chat/channelOrigin'
import {
  REPORT_STATES,
  reportCheckSummary,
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
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import type {
  MessageOrigin,
  StartedThread,
  TaskStatus,
  ThreadReportOrigin,
  ThreadReportOutcome,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { Pill, type Tone } from '@/components/tone'
import { MarkdownText } from '../../../chat/MarkdownText'
import { ChatMarkdownImage } from '../../../chat/ChatImage'
import { formatLocale, t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { useHost } from '../../../workspace/HostProvider'
import { openChannelPerson } from '../../../connectors/ChannelPeople'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { notifyError } from '../../../chat/Notifications'
import { errorText } from '../../../lib/errors'
import { GHOST_TEXT_BUTTON_CLASS } from '../styles'
import { MessageTime } from './MessageTime'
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
        className="inline-flex max-w-[260px] items-center gap-1 text-caption text-muted-foreground"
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
      className={`${GHOST_TEXT_BUTTON_CLASS} max-w-[260px]`}
      title={t('Started by the agent in {0}', { '0': origin.title ?? '' })}
      onClick={() => ws.openTask(starter)}
    >
      <GitFork size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  )
}

/**
 * Ramu's chat follows a thread it messaged without starting it, so the thread's reports go to the chat. The person sees
 * that here and can stop it; the chat follows again only if it messages the thread again.
 */
export function ThreadFollowersChip({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const followers = ws.tasks.find((task) => task.id === taskId)?.followedBy
  if (!taskId || !followers?.length) return null
  const label = t('Ramu’s chat is following this thread')
  return (
    <span className="inline-flex max-w-[300px] items-center gap-1 text-caption text-muted-foreground" title={label}>
      <Eye size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{t('Followed by Ramu’s chat')}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={busy}
        aria-label={t('Stop following')}
        title={t('Stop following: its reports no longer go to Ramu’s chat')}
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
 * The threads the starting thread's agent started, each one a click away: a quiet heading and one line per thread with
 * how it is doing, like the agents it starts, since this is progress to glance at rather than something to decide.
 */
export function ThreadsStartedCard({ threads }: { threads: StartedThread[] }) {
  useLanguage()
  const ws = useWorkspace()
  const title = threads.length === 1 ? t('Started a thread') : t('Started {0} threads', { '0': threads.length })
  const estimate = threads.reduce((sum, thread) => sum + (thread.estimate ?? 0), 0)
  return (
    <div className="my-1 text-control" role="group" aria-label={title}>
      <div className="flex min-h-7 items-center gap-2 px-1.5 text-muted-foreground">
        <GitFork size={14} className="flex-none" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-muted-foreground">
          {title}
          {estimate > 0 && (
            <span
              className="font-normal text-muted-foreground"
              title={t('From what threads agents started on this host used over the last 30 days')}
            >
              {' · '}
              {t('about {0} tokens', {
                '0': new Intl.NumberFormat(formatLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(
                  estimate,
                ),
              })}
            </span>
          )}
        </span>
        <StartedThreadsActions threads={threads} />
      </div>
      <ul className="m-0 ml-3 flex list-none flex-col [border-left:1px_solid_var(--line)] py-0 pr-0 pl-1.5">
        {threads.map((thread, index) => {
          const task = thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined
          const status = task ? STATUS[task.status] : undefined
          const routing = thread.routing
            ? [
                thread.routing.model,
                t(ROUTING_SIZE[thread.routing.size]),
                thread.routing.why === 'room' ? t('its provider has the most room') : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : ''
          const where = [thread.projectName, thread.host ? t('on {0}', { '0': thread.host }) : '']
            .filter(Boolean)
            .join(' · ')
          // One line: what it is doing (or what went wrong), then where it runs; the model is on hover.
          const reason = thread.error ? (
            <span className="text-bad">{thread.error}</span>
          ) : (
            [status ? t(status.label) : '', thread.pending ? t('Waiting for {0}', { '0': thread.host ?? '' }) : '']
              .filter(Boolean)
              .join(' · ')
          )
          return (
            <li key={thread.taskId || index}>
              <Row
                lead={
                  <StatusGlyph
                    status={thread.error ? 'failed' : (status?.glyph ?? (thread.pending ? 'idle' : 'running'))}
                    label={null}
                  />
                }
                title={task?.title || thread.title}
                reason={reason || undefined}
                meta={where || undefined}
                tooltip={[task ? t('Open thread') : '', routing, thread.error ?? ''].filter(Boolean).join('\n')}
                {...(task ? { onClick: () => ws.openTask(task.id) } : {})}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * Stop and Undo for threads an agent started by itself: Stop ends what they are doing now, Undo also marks them done.
 * Gone once every one of them is done or archived.
 */
export function StartedThreadsActions({ threads }: { threads: StartedThread[] }) {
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
  if (undone) return <span className="flex-none text-caption">{t('Undone')}</span>
  if (!open.length) return null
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
    <span className="flex flex-none items-center gap-1">
      <Button variant="ghost" size="xs" disabled={busy || viewOnly} onClick={() => act(false)}>
        {t('Stop')}
      </Button>
      <Button variant="secondary" size="xs" disabled={busy || viewOnly} onClick={() => act(true)}>
        {t('Undo')}
      </Button>
    </span>
  )
}

/** How a started thread is doing now, so the starting thread shows progress without opening each one. */
const STATUS: Partial<Record<TaskStatus, { label: string; glyph: StatusKind }>> = {
  running: { label: 'Working', glyph: 'running' },
  'needs-input': { label: 'Needs input', glyph: 'needs-you' },
  'ready-for-review': { label: 'Ready for review', glyph: 'done' },
  failed: { label: 'Failed', glyph: 'failed' },
  archived: { label: 'Archived', glyph: 'idle' },
}

const REPORT_TITLES: Record<ThreadReportOutcome, string> = {
  completed: '{0} finished',
  'needs-input': '{0} is waiting for you',
  failed: '{0} failed',
  interrupted: '{0} was interrupted',
  cancelled: '{0} was stopped',
}

/**
 * A message this thread did not get from the person: another thread's report, a note its agent or Ramu's chat wrote, or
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

/** The card's state chip in the app's pill tones, so every state reads in the same component. */
const PILL_TONE: Record<ReportTone, Tone> = {
  good: 'ok',
  warn: 'warn',
  bad: 'bad',
  muted: 'neutral',
  accent: 'accent',
}

/** The sending thread's title, as a link to it where it is a thread on this host. */
function ThreadLink({ taskId, host, title }: { taskId?: string; host?: string; title: string }) {
  const ws = useWorkspace()
  const openable = !host && !!taskId && ws.tasks.some((task) => task.id === taskId)
  if (!openable) return <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto min-w-0 shrink justify-start truncate p-0 text-control font-medium text-foreground"
      title={t('Open thread')}
      onClick={() => ws.openTask(taskId!)}
    >
      <span className="min-w-0 truncate">{title}</span>
    </Button>
  )
}

/**
 * A report, or several that reached the chat close together: one row per thread, grouped under one line when there are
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
    <div className="m-[8px_0] flex min-w-0 flex-col gap-1" role="group" aria-label={label} data-thread-reports="">
      <span className="text-caption text-muted-foreground">{label}</span>
      {all.map((entry) => (
        <ThreadReportRow key={entry.taskId} report={entry} at={at} answered={answered} grouped />
      ))}
    </div>
  )
}

/** The thread's own words, clamped to a few lines until Show more. */
const CLAMP_CLASS = 'max-h-[4.5rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]'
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
 * A thread's report as a card. Folded: its title, one state chip, its short commit and time; a line with its branch and
 * where the work stands; how its checks went in a few words; why it stopped, once, with what to do; and its own words
 * as Markdown, clamped. One Show more opens the words in full, each check as a row (its full command on hover and
 * behind a copy button) and its notes. Deliver, Answer and Open diff sit in one row of ghost buttons. A report the chat
 * already answered, or one of a batch, folds to its first line until opened.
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
  const state = REPORT_STATES[reportState(report, live)]
  const where = reportDelivery(report, t, live)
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
  const deliver = () => {
    if (!canWrite()) return
    setDelivering(true)
    void deliverThread(invoke, report.taskId)
      .catch((error: unknown) => notifyError(errorText(error), t('Deliver')))
      .finally(() => setDelivering(false))
  }
  const answer = report.outcome === 'needs-input' || live?.lifecycle.waiting?.on === 'person'
  return (
    <div
      className={`${grouped ? '' : 'm-[8px_0] '}flex min-w-0 items-start gap-2.5 rounded-(--radius-m) bg-fill p-[8px_12px] text-control`}
      role="note"
      aria-label={title}
      data-thread-report={open ? 'open' : show}
    >
      <GitFork size={14} className="mt-1 flex-none text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          <ThreadLink taskId={report.taskId} host={report.host} title={report.title} />
          <Pill tone={PILL_TONE[state.tone]} data-report-state="">
            {t(state.label)}
          </Pill>
          {report.commit && where?.state !== 'none' && (
            <span
              className="flex-none font-mono text-caption text-muted-foreground"
              title={t('Commit {0}', { 0: report.commit })}
            >
              {report.commit.slice(0, 7)}
            </span>
          )}
          {report.host && (
            <span className="flex-none text-caption text-muted-foreground">{t('on {0}', { '0': report.host })}</span>
          )}
          <span className="ml-auto flex-none text-caption text-muted-foreground">
            <MessageTime at={at} />
          </span>
        </div>
        {!folded && (report.branch || where) && (
          <div className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground" data-report-delivery="">
            {report.branch && (
              <span className="min-w-0 truncate font-mono" title={t('Branch {0}', { 0: report.branch })}>
                {report.branch}
              </span>
            )}
            {report.branch && where && <span aria-hidden="true">·</span>}
            {where && <span className={`flex-none ${TONE[where.tone]}`}>{where.text}</span>}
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
          </div>
        )}
        {!folded && summary && (
          <div className={`flex min-w-0 items-center gap-1.5 text-caption ${TONE[summary.tone]}`} data-report-checks="">
            {summary.tone === 'bad' ? (
              <CircleX size={13} aria-hidden="true" className="flex-none" />
            ) : summary.tone === 'good' ? (
              <CircleCheck size={13} aria-hidden="true" className="flex-none" />
            ) : (
              <CircleHelp size={13} aria-hidden="true" className="flex-none" />
            )}
            <span className="min-w-0 truncate">{summary.text}</span>
          </div>
        )}
        {!folded && words.reason && (
          <div
            className={`flex min-w-0 items-start gap-2 rounded-(--radius-s) p-[6px_8px] text-caption ${
              report.outcome === 'failed' ? 'bg-(--bad-wash) text-bad' : 'bg-(--need-wash) text-need'
            }`}
            role="status"
            data-report-reason=""
          >
            <CircleAlert size={13} className="mt-px flex-none" aria-hidden="true" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">{words.reason}</span>
          </div>
        )}
        {!folded && message && (
          <div className={longMessage && !open ? CLAMP_CLASS : 'max-h-[360px] overflow-y-auto'} data-report-message="">
            <MarkdownText density="compact" className="msg assistant text-muted-foreground">
              {message}
            </MarkdownText>
          </div>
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
        {report.followUps?.map((note, index) => (
          <div key={index} className="flex min-w-0 items-start gap-1.5 text-caption text-muted-foreground">
            <Hourglass size={12} className="mt-0.5 flex-none text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0">{t('Follow-up due: {0}', { '0': note })}</span>
          </div>
        ))}
        {open && checks.length > 0 && (
          <ul className="m-0 flex list-none flex-col p-0" aria-label={t('Checks')} data-report-check-rows="">
            {checks.map((check) => (
              <CheckRow key={check.command} check={check} />
            ))}
          </ul>
        )}
        {open && notes.length > 0 && (
          <ul className="m-0 list-none p-0 text-caption text-need" aria-label={t('Notes')}>
            {notes.map((note) => (
              <li key={note} className="[overflow-wrap:anywhere]">
                {note}
              </li>
            ))}
          </ul>
        )}
        {(deliverable || (answer && task) || (!answer && show === 'open' && task) || review || expandable) && (
          <div className="-ml-2 flex min-w-0 flex-wrap items-center gap-1" data-report-actions="">
            {deliverable && (
              <Button
                variant="ghost"
                size="xs"
                className="gap-1 text-caption font-medium text-foreground"
                disabled={delivering}
                onClick={deliver}
                data-report-deliver=""
              >
                {delivering ? (
                  <LoaderCircle size={12} className="spin [animation:spin_0.9s_linear_infinite]" aria-hidden="true" />
                ) : (
                  <GitMerge size={12} aria-hidden="true" />
                )}
                {t('Deliver')}
              </Button>
            )}
            {task && (answer || show === 'open') && (
              <Button
                variant="ghost"
                size="xs"
                className={`text-caption ${answer ? 'font-medium text-need' : 'font-normal text-muted-foreground'}`}
                onClick={() => ws.openTask(report.taskId)}
              >
                {answer ? t('Answer') : t('Open thread')}
              </Button>
            )}
            {review && (
              <Button
                variant="ghost"
                size="xs"
                className="text-caption font-normal text-muted-foreground"
                onClick={() => openReview(ws, { id: review.id, taskId: review.taskId })}
              >
                {t('Open diff')}
              </Button>
            )}
            {expandable && (
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto gap-1 text-caption font-normal text-muted-foreground"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                {open
                  ? t('Show less')
                  : notes.length
                    ? t('Show more · {0} notes', { 0: notes.length })
                    : t('Show more')}
                <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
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
 * A message from another thread, Ramu's chat or a linked chat app: a header naming who sent it, then what it said,
 * folded with Show more when long. It sits apart from the person's own messages, which keep the message bubble.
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
    <div
      className="m-[10px_0] flex min-w-0 flex-col gap-1 border-l-2 border-(--line) py-0.5 pl-3 text-control"
      role="note"
      aria-label={label}
      data-message-from=""
    >
      <div className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
        <Icon size={13} className="flex-none" aria-hidden="true" />
        {thread && !thread.ramuChat ? (
          <span className="flex min-w-0 items-center gap-1">
            <span className="flex-none">{t('From')}</span>
            <ThreadLink taskId={thread.taskId} host={thread.host} title={thread.title} />
          </span>
        ) : (
          <span className="min-w-0 truncate">
            {from.kind === 'channel-message' && from.personId && label.includes(from.sender) ? (
              <SenderLink label={label} sender={from.sender} personId={from.personId} />
            ) : from.kind === 'channel-message' ? (
              label
            ) : (
              t('From Ramu’s chat')
            )}
          </span>
        )}
        {thread?.host && <span className="flex-none">{t('on {0}', { '0': thread.host })}</span>}
        <span className="ml-auto flex-none">
          <MessageTime at={at} />
        </span>
      </div>
      {detail && (
        <>
          <div
            className={
              long && !open
                ? 'max-h-36 overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]'
                : undefined
            }
          >
            <MarkdownText density="compact" className="msg assistant text-muted-foreground">
              {detail}
            </MarkdownText>
          </div>
          {long && (
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2 self-start text-caption font-normal text-muted-foreground"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? t('Show less') : t('Show more')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
