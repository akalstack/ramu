import { lazy, Suspense, useContext, useId, useState, type ReactNode } from 'react'
import { collapseReports, earlierReportLines, reportsHeadline } from '@ramu/shared/chat/threadReports'
import { requestHeadline, requestProgress, requestSections } from '@ramu/shared/chat/requestReport'
import {
  CircleAlert,
  Eye,
  GitCommitHorizontal,
  GitFork,
  GitMerge,
  GitPullRequest,
  MessageCircle,
  MessageSquareOff,
  MoreHorizontal,
  ProjectGlyph,
  Square,
  ThreadGlyph,
  Undo2,
  X,
} from '@/icons'
import { chatAppQuote } from '@ramu/shared/chat/chatAppQuote'
import { messageSender, senderLabel, senderName } from '@ramu/shared/chat/messageSender'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { askKey } from '@ramu/shared/asksOnScreen'
import { threadKey, type RowNews } from '@ramu/shared/chat/reportPlaces'
import { rowActionRequest, threadRowView, threadRowWork, type ThreadRowWork } from '@ramu/shared/chat/threadRowView'
import type { ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { EventIcon } from '../../../chat/EventIcon'
import { IncomingMessage } from '../../../chat/IncomingMessage'
import { continuedFrom } from '@ramu/shared/continuation'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import {
  reportDelivery,
  reportPictures,
  reportWords,
  type ReportLive,
  reportPullRequests,
} from '@ramu/shared/chat/threadReport'
import { pullRequestRepo, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { startLimitWords, startMoveWords } from './LimitMoves'
import {
  cardAgent,
  leadProvider,
  sharedRunsOn,
  switchedFrom,
  threadNote,
  threadRunsOn,
  type RunsOn,
} from '@ramu/shared/chat/threadCard'
import { startedHeading, threadPlace } from '@ramu/shared/chat/threadRow'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import { cn } from 'cn'
import { providerName } from '@ramu/shared/providers/providers'
import { ThreadPlaceLine } from '../../../chat/ThreadPlaceLine'
import { RowDetailsButton, TONE, TranscriptRow, TranscriptRowGroup } from '../../../chat/TranscriptRow'
import { ActionAnswers } from '../../../chat/ActionAnswers'
import { RowQuestion } from './RowAsk'
import { TranscriptShown } from '../lib/transcriptShown'
import { useQuestionOnCard, type QuestionFocus } from '../../../chat/questionForms'
import { UndoNote } from './UndoNote'
import type {
  MessageOrigin,
  ReportDelivery,
  ReportRequest,
  StartedThread,
  Task,
  ThreadReportOrigin,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { MarkdownText } from '../../../chat/MarkdownText'
import { ChatMarkdownImage } from '../../../chat/ChatImage'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { BesideChat } from '../../../workspace/summaryPane'
import { Row } from '../../../workspace/summaryParts'
import { useHost } from '../../../workspace/HostProvider'
import { useHostSelection } from '../../../workspace/HostSelection'
import { useComputers } from '../../../workspace/computers'
import { openChannelPerson } from '../../../connectors/ChannelPeople'
import { openCreatePullRequest } from '../../../git/CreatePullRequestHost'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../../../git/pullRequestCreations'
import { ChecksChip } from '../../../git/PullRequestIcon'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { notifyError } from '../../../chat/Notifications'
import { useAccountLabel } from '../../../settings/accountNames'
import { errorText } from '../../../lib/errors'
import { ICON_BUTTON_CLASS } from '../styles'
import { Menu } from '../../../Menu'
import { mayReportMore, reportsHere } from '@ramu/shared/workspace/followTargets'
import { parentThreadId } from '@ramu/shared/workThreads'
import { stopReporting } from '../../../workspace/stopReporting'
import { CardLine } from '../../../chat/CardLine'
import { CardTime } from '../../../chat/CardTime'
import { LineStats } from '../../../git/LineStats'
import { formatKeys, REVIEW_KEYS, useShortcutOverrides } from '../../../shortcutOverrides'
import { useThreadChanges } from '../reviewChanges'
import { isConversation } from '@ramu/shared/chat/conversations'
import { invoke as openOnThisComputer } from '../../../ipc'

// Loaded when Merge is chosen: the merge form brings the pull request page's code with it.
const ReportMergeDialog = lazy(() =>
  import('../../../git/ReportMergeDialog').then((module) => ({ default: module.ReportMergeDialog })),
)

/**
 * Where a thread an agent started came from, in the summary; it opens that thread. Left out while the thread stands
 * beside the project that started it.
 */
export function ThreadOriginRow({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const origin = ws.tasks.find((task) => task.id === taskId)?.startedFrom
  const from = continuedFrom(origin)
  const computers = useComputers()?.computers
  const { select } = useHostSelection()
  const beside = useContext(BesideChat)
  if (!origin || (beside && origin.taskId === beside.taskId)) return null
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

/** What the news of a started thread's row is filed under: the transcript block it arrived in. */
export type ThreadNews = ReadonlyMap<string, RowNews<ChatBlock>>

/**
 * The threads the starting thread's agent started: one row each, as sub-agents are, under a line saying how many when
 * they started together (or the request they were started for). A row changes in place as its thread works, asks and
 * ends, and holds its report (`news`) until the person writes again.
 */
export function ThreadsStartedCard({
  threads,
  request,
  news,
  later,
  older,
  here,
}: {
  threads: StartedThread[]
  request?: ReportRequest
  news?: ThreadNews
  /** The threads whose card is further up; see `ReportPlaces.later`. */
  later?: ReadonlySet<string>
  /** The threads with a newer card further down; see `ReportPlaces.older`. */
  older?: ReadonlySet<string>
  here?: string
}) {
  useLanguage()
  const ws = useWorkspace()
  const alone = threads.length === 1 && !request
  const isLater = (thread: StartedThread) => !!later?.has(threadKey(thread))
  const shared = alone ? null : sharedRunsOn(threads.map((thread) => threadRunsOn(localTask(ws, thread), thread, t)))
  const rows = threads.map((thread, index) => {
    const at = threadKey(thread)
    return (
      <ThreadRow
        key={thread.taskId || index}
        thread={thread}
        news={news?.get(at)}
        here={here}
        later={isLater(thread)}
        older={!!older?.has(at)}
        runsAbove={!!shared}
        foot={alone ? <StartedThreadsActions threads={threads} /> : undefined}
      />
    )
  })
  if (alone) return <div data-started-threads="">{rows}</div>
  const heading = startedHeading(
    threads.length,
    threads.every((thread) => thread.followed),
  )
  const progress = request
    ? requestProgress(
        threads.flatMap((thread) => {
          const task = localTask(ws, thread)
          return task ? [threadLifecycle(task, task.goalState, task.lifecycle)] : []
        }),
      )
    : null
  return (
    <TranscriptRowGroup
      label={request ? request.text : t(heading.text, heading.values)}
      icon={<GitFork />}
      note={
        request ? (
          <span data-request-progress="">
            {progress
              ? t(progress.text, progress.values)
              : t('{0} threads · one report when all are done', { '0': threads.length })}
          </span>
        ) : undefined
      }
      runs={shared}
      actions={<StartedThreadsActions threads={threads} />}
      cards
      data-started-threads=""
      {...(request ? { 'data-request': '' } : {})}
    >
      {rows}
    </TranscriptRowGroup>
  )
}

/** The thread a card names, where it is on this host. */
const localTask = (ws: ReturnType<typeof useWorkspace>, thread: { taskId?: string; host?: string }) =>
  thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined

/** Why Ramu picked the model a started thread runs on, in one line. */
function routingWords(routing: StartedThread['routing']): string {
  if (!routing) return ''
  const why = {
    size: '',
    room: t('its provider has the most room'),
    rule: t('your model for this size'),
    allowed: t('on a provider you allow'),
    fallback: t('nothing in Models Ramu may pick fits, so it stays on this thread’s model'),
  }[routing.why]
  return [
    routing.model,
    t(ROUTING_SIZE[routing.size]),
    why,
    routing.fromList && routing.why !== 'fallback' ? t('from Models Ramu may pick') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * One thread, from its start to its report: its state and title, what it asks or why it failed under them, and at the
 * right its pull request, the next step and Open. Opened, it says where it runs and where its work stands, then its
 * report with the pictures in it.
 */
export function ThreadRow({
  thread,
  news,
  report = news?.report,
  at = news?.at,
  question: arrived,
  here,
  later = false,
  older = false,
  runsAbove = false,
  foot,
}: {
  thread?: StartedThread
  news?: RowNews<ChatBlock>
  report?: ThreadReportOrigin
  at?: number
  question?: ThreadQuestionEvent
  /** The thread whose transcript shows the row, so a report there can stop coming. */
  here?: string
  /** Its card is further up, so this one says only what came since, unless it needs the person. */
  later?: boolean
  /** A newer card further down speaks for the thread, so this one asks for nothing. */
  older?: boolean
  /** The line above its group already says what it runs on. */
  runsAbove?: boolean
  /** More actions, inside the opened row. */
  foot?: ReactNode
}) {
  useLanguage()
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const { id: hostId } = useHost()
  const labelAccount = useAccountLabel('mention')
  const [answerPress, setAnswerPress] = useState<QuestionFocus | null>(null)
  const [merging, setMerging] = useState<string | null>(null)
  const [undone, setUndone] = useState(false)
  // The newest question comes as news to the row the first one was drawn on.
  const question = (news?.question && questionOf(news.question)) ?? arrived
  const named = (thread ?? report ?? question)!
  const task = localTask(ws, named as { taskId?: string; host?: string })
  const live: ReportLive | null = task ? { lifecycle: threadLifecycle(task, task.goalState, task.lifecycle) } : null
  // One deleted since is on no list of this host, which has read its threads.
  const gone = !!named.taskId && !task && !thread?.host && !report?.host && !thread?.error && ws.tasks.length > 0
  const view = threadRowView({ thread, report, task, goal: task?.goalState, question, later, older, gone }, t)
  const name = task?.title || named.title
  const host = thread?.host ?? report?.host
  const delivery = reportDelivery(report ?? {}, t, live)
  const prs = reportPullRequests(task)
  const words = report ? reportWords(report) : {}
  const pictures = report ? reportPictures(report) : []
  const agent = cardAgent(task, thread ?? {})
  // A login the agent named is shown, on the one the thread is on now.
  const login = thread?.namedLogin?.provider === agent.provider ? thread?.namedLogin : undefined
  const noProject = thread?.projectName === 'No project'
  const { place, project } = useThreadPlace({
    task,
    login: (login && labelAccount(login.provider, task?.accountId ?? login.accountId)) || undefined,
    projectName: noProject ? undefined : thread?.projectName,
    host: host || undefined,
    branch: report?.branch,
    delivery: delivery?.state,
    here,
  })
  // A limit that keeps it from starting says more than the line it waits in, and one that moved it says where to.
  const note = task?.startLimit
    ? startLimitWords(task.startLimit)
    : task?.startMove && view.ongoing
      ? startMoveWords(task.startMove, labelAccount(task.startMove.to.provider, task.startMove.to.accountId))
      : view.note
  const work = threadRowWork(task, view, t)
  const acts = !viewOnly && task ? work?.act : undefined
  const asked = view.ask === 'input' ? view.request : undefined
  const action = rowActionRequest(asked)
  // From the thread itself, else from the question it passed on, where this host has no live word on it.
  const form =
    asked?.kind === 'question'
      ? { sessionId: asked.sessionId, requestId: asked.requestId }
      : !asked && question?.open && view.ask === 'input'
        ? { sessionId: question.sessionId, requestId: question.request.requestId }
        : undefined
  const mergingPr = prs.find((pr) => pr.url === merging)
  const createRepo = task && report && !viewOnly && live ? pullRequestRepo(live.lifecycle) : null
  const reporting =
    !!task &&
    !!live &&
    !viewOnly &&
    mayReportMore(task, live.lifecycle) &&
    (report ? reportsHere(task, here) : !!parentThreadId(task))
  const reason = words.reason ?? thread?.error
  const open = task ? () => ws.openTask(task.id) : undefined
  // At what it asks, with its form open and marked, so it shows also when the thread is already open beside this one.
  const openRequest =
    task && open
      ? () => {
          open()
          const request = view.request ?? form
          if (request)
            ws.openView(task.id, {
              kind: 'agent',
              sessionId: request.sessionId,
              focusRequestId: request.requestId,
            })
        }
      : undefined
  const begun = later && view.begun
  const mark = begun ? 'started' : view.mark
  const asks = !viewOnly && !!view.ask && !!(form || openRequest)
  const line = later && !asks
  const rowKey = here
    ? `${here}:${thread ? 'start' : report ? `report:${at ?? ''}` : 'asks'}:${threadKey(named)}`
    : undefined
  const ownKey = useId()
  // Kept by question, so the thread's next one starts closed.
  const { open: answersHere, setOpen: setAnswersHere } = useQuestionOnCard(
    form && !action ? form.requestId : null,
    `card:${hostId}:${rowKey ?? ownKey}`,
    useContext(TranscriptShown),
  )
  // A place to go to has no form, so its whole question stands on the card.
  const actionAsks = asks && action ? asked!.title : ''
  const runs = runsAbove ? null : threadRunsOn(task, thread ?? {}, t)
  const switched = switchedFrom(task, thread ?? {}, t)
  const noted = news?.note?.kind === 'event' ? threadNoteOf(news.note.event) : null
  const undoable = noted && !undone && threadNote(noted, task).undoable ? noted : null
  return (
    <>
      <TranscriptRow
        label={`${name}: ${view.state}`}
        role={report ? 'note' : 'group'}
        glyph={mark ? undefined : view.glyph}
        icon={mark && <EventIcon mark={mark} />}
        asks={asks}
        asksFor={task && asks ? askKey({ host: hostId, taskId: task.id }) : undefined}
        card
        // With its form open here, the thread opens at that form, which takes over what is filled in.
        onPress={answersHere ? openRequest : open}
        data-thread-asks={task && asks && (form || action) ? askKey({ host: hostId, taskId: task.id }) : undefined}
        meta={[
          t('Thread'),
          place.project && <ThreadPlaceLine key="project" place={{ project: place.project }} project={project} />,
          asks && prs.length > 0 && `#${prs[0]!.number}`,
          host && t('on {0}', { 0: host }),
          at !== undefined && <CardTime key="at" at={at} />,
          note,
        ]}
        runs={line ? null : runs}
        state={{ text: view.state, tone: view.tone }}
        title={name}
        ongoing={view.ongoing}
        // The question itself is below, so a cut copy of it would only repeat it.
        line={answersHere || actionAsks ? undefined : view.line}
        aside={work && <RowWork work={work} />}
        actions={
          <>
            {acts?.kind === 'merge' && (
              <Button variant="secondary" size="xs" onClick={() => setMerging(acts.url)} data-row-merge="">
                <GitMerge data-icon="inline-start" />
                {t('Merge')}
              </Button>
            )}
            {acts?.kind === 'fix' && <FixButton taskId={task!.id} fix={acts} />}
            {acts?.kind === 'review' && (
              <RowDetailsButton variant="secondary">
                {t('Review {0} pull requests', { 0: acts.count })}
              </RowDetailsButton>
            )}
            {asks && action ? (
              <ActionAnswers request={action} taskId={task!.id} onOpenThread={open} />
            ) : (
              asks && (
                <Button
                  variant={answersHere ? 'ghost' : 'default'}
                  size="xs"
                  className="mr-1"
                  aria-expanded={form ? answersHere : undefined}
                  onClick={
                    form
                      ? () => {
                          if (!answersHere) setAnswerPress({ requestId: form.requestId, at: Date.now() })
                          setAnswersHere(!answersHere)
                        }
                      : openRequest
                  }
                  data-row-ask={view.ask!}
                >
                  {answersHere ? t('Hide question') : form ? t('Answer') : t('Open thread')}
                </Button>
              )
            )}
            {undoable && <UndoNote event={undoable} title={name} onUndone={() => setUndone(true)} />}
          </>
        }
        menu={reporting && <ReportingMenu taskId={task.id} name={name} />}
        below={
          form && answersHere ? (
            <RowQuestion
              key={form.requestId}
              request={form}
              taskId={task?.id ?? named.taskId ?? ''}
              text={asked?.title ?? question?.request.questions.map((one) => one.question).join('\n\n') ?? ''}
              focus={answerPress}
              onOpenThread={openRequest}
            />
          ) : actionAsks ? (
            <p className="m-0 wrap-anywhere">{actionAsks}</p>
          ) : undefined
        }
        holds={report?.detail ?? ''}
        memoryKey={rowKey}
        data-thread-row={report ? 'report' : 'started'}
        data-phase={view.glyph}
      >
        <span title={routingWords(thread?.routing) || undefined} className="flex min-w-0 max-w-full gap-2 text-caption">
          <ThreadPlaceLine place={line && runs ? { ...place, runs } : place} project={project} />
          {noProject && (
            <span className="flex-none text-need" data-started-no-project="" title={t('Started without a repository')}>
              {t('No repository')}
            </span>
          )}
          {thread && task && !parentThreadId(task) && (
            <span className="flex-none text-muted-foreground">{t("Doesn't report back")}</span>
          )}
        </span>
        {switched && <Quiet>{switched}</Quiet>}
        {note && note.length > LONG_NOTE && <Quiet>{note}</Quiet>}
        {view.detail && <Quiet>{view.detail}</Quiet>}
        {thread?.note && <Quiet>{thread.note}</Quiet>}
        <DeliveryLines delivery={delivery} prs={prs} onMerge={viewOnly || !task ? undefined : setMerging} />
        {reason && (
          <div
            className={cn(
              'text-caption [overflow-wrap:anywhere] whitespace-pre-wrap',
              view.tone === 'warn' ? 'text-need' : view.tone === 'bad' ? 'text-bad' : 'text-muted-foreground',
            )}
            data-report-reason=""
          >
            {reason}
          </div>
        )}
        {report &&
          earlierReportLines(report).map((line, index) => (
            <CardLine key={`earlier-${index}`} icon={<CircleAlert />} tone="muted" data-report-earlier="">
              <span className="min-w-0 truncate">{t(line.text, line.values)}</span>
            </CardLine>
          ))}
        {words.message && (
          <div className="max-h-[360px] w-full overflow-y-auto" data-report-message="">
            <MarkdownText density="compact" className="msg assistant text-foreground">
              {words.message}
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
                taskId={task?.id}
                className="block h-16 max-w-28 rounded-(--radius-s) bg-fill object-cover"
              />
            ))}
          </div>
        )}
        {task && (
          <div className="-ml-0.5 flex flex-wrap items-center gap-1 empty:hidden" data-row-foot="">
            <ReviewChangesButton taskId={task.id} filled />
            {createRepo && <CreatePullRequestRowButton taskId={task.id} repoId={createRepo} />}
            {foot}
          </div>
        )}
      </TranscriptRow>
      {task && mergingPr && (
        <Suspense fallback={null}>
          <ReportMergeDialog taskId={task.id} pr={mergingPr} onClose={() => setMerging(null)} />
        </Suspense>
      )}
    </>
  )
}

/** Its own component, so only a row that offers one reads what is being created. */
function CreatePullRequestRowButton({ taskId, repoId }: { taskId: string; repoId: string }) {
  const creating = creationFor(usePullRequestCreations(), taskId)?.state === 'running'
  return (
    <Button
      variant="secondary"
      size="xs"
      disabled={creating}
      onClick={() => void openCreatePullRequest(taskId, repoId)}
    >
      <GitPullRequest data-icon="inline-start" />
      {creating ? t('Creating pull request…') : t('Create pull request')}
    </Button>
  )
}

/** Words after the state longer than this may be cut there, so the opened row says them whole. */
const LONG_NOTE = 40

const Quiet = ({ children }: { children: ReactNode }) => (
  <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">{children}</span>
)

/** The question a row's news names. */
const questionOf = (block: ChatBlock) =>
  block.kind === 'event' && block.event.kind === 'thread-question' ? block.event : undefined

/**
 * A settled thread's pull requests in one phrase: its one pull request opens from it, and several open the list in the
 * row.
 */
function RowWork({ work }: { work: ThreadRowWork }) {
  const { url } = work
  if (!url) return <RowDetailsButton data-row-work="">{work.text}</RowDetailsButton>
  return (
    <Button
      variant="link"
      size="sm"
      className={cn('h-auto min-w-0 shrink p-0 text-caption font-normal', TONE[work.tone])}
      onClick={() => void openOnThisComputer('app.openExternal', url)}
      data-row-work=""
    >
      <span className="min-w-0 truncate">{work.text}</span>
    </Button>
  )
}

/** Hands what stops the pull request to the thread that made it, or resolves its conflicts; its page where none can. */
function FixButton({
  taskId,
  fix,
}: {
  taskId: string
  fix: Extract<NonNullable<ThreadRowWork['act']>, { kind: 'fix' }>
}) {
  const host = useHost()
  const [busy, setBusy] = useState(false)
  const { pr, why } = fix
  const run = async () => {
    if (why === 'conflicts') return void (await host.invoke('forge.updateBranch', taskId, pr.repoId, pr.url))
    const session = await host.invoke('forge.sendFeedback', taskId, pr.repoId, 'checks')
    if (!session) await openOnThisComputer('app.openExternal', pr.url)
  }
  const label = why === 'conflicts' ? t('Resolve conflicts') : t('Fix checks')
  return (
    <Button
      variant="secondary"
      size="xs"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void run()
          .catch((error: unknown) => notifyError(errorText(error), label))
          .finally(() => setBusy(false))
      }}
      data-row-fix=""
    >
      {label}
    </Button>
  )
}

/**
 * Where a thread's work stands, in the opened row: one phrase and its commit, then each of its pull requests with its
 * number, checks, stage and Merge.
 */
function DeliveryLines({
  delivery,
  prs,
  onMerge,
}: {
  delivery: ReturnType<typeof reportDelivery>
  prs: ReturnType<typeof reportPullRequests>
  onMerge?: (url: string) => void
}) {
  const commit = delivery?.commit ?? (delivery?.link?.kind === 'commit' ? delivery.link : undefined)
  const words = prs.length ? undefined : delivery?.text
  return (
    <>
      {(commit || words) && (
        <CardLine icon={<GitCommitHorizontal />} tone={words ? delivery!.tone : 'muted'} data-report-delivery="">
          {words && <span className="min-w-0 truncate">{words}</span>}
          {commit && (
            <span className="flex-none font-mono text-muted-foreground" title={commit.label}>
              {commit.text}
            </span>
          )}
        </CardLine>
      )}
      {prs.map((pr) => (
        <CardLine key={pr.url} icon={<GitPullRequest />} tone="muted" data-row-pull-request="">
          <Button
            variant="link"
            size="sm"
            className="h-auto flex-none p-0 text-caption font-normal"
            onClick={() => void openOnThisComputer('app.openExternal', pr.url)}
          >
            {`#${pr.number}`}
          </Button>
          {pr.checks && <ChecksChip pr={{ state: 'open', checks: pr.checks }} />}
          <span className={cn('min-w-0 truncate', TONE[pr.tone])}>{t(pr.status.at(-1)!)}</span>
          {pr.merge && onMerge && (
            <Button variant="secondary" size="xs" onClick={() => onMerge(pr.url)}>
              {t('Merge')}
            </Button>
          )}
        </CardLine>
      ))}
    </>
  )
}

/** The place line's inputs for a thread: its project (with icon where it is a local one) and what it runs on. */
export function useThreadPlace(input: {
  task: Task | undefined
  login?: string
  projectName?: string
  host?: string
  branch?: string
  delivery?: ReportDelivery | null
  here?: string
}) {
  const ws = useWorkspace()
  const found = input.task ? ws.projects.find((each) => each.id === input.task!.projectId) : undefined
  const named = found?.name ?? input.projectName
  const project = named ? { ...(found ? { id: found.id } : {}), name: named } : undefined
  const there = ws.task(input.here ?? ws.ui.activeTaskId ?? '')
  const place = threadPlace({
    ...(project ? { project } : {}),
    here: there ? { projectId: there.projectId } : null,
    login: input.login,
    host: input.host,
    branch: input.branch,
    delivery: input.delivery,
  })
  return { place, project }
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
 * Stop and Undo for threads an agent started by itself. Stop ends what they are
 * doing now, Undo also marks them done; both are gone once every one of them is done or archived.
 */
function StartedThreadsActions({ threads }: { threads: StartedThread[] }) {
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
    <>
      {undone ? (
        <span className="px-2 text-caption text-muted-foreground">{t('Undone')}</span>
      ) : open.length ? (
        <>
          {stoppable && (
            <Button variant="ghost" size="xs" disabled={busy || viewOnly} onClick={() => act(false)}>
              <Square data-icon="inline-start" />
              {open.length > 1 ? t('Stop all') : t('Stop')}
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
            {open.length > 1 ? t('Undo all') : t('Undo')}
          </Button>
        </>
      ) : null}
    </>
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

/**
 * A message this thread did not get from the person: another thread's report, a note its agent wrote, or
 * someone in a linked chat app. The agent here received the full message; the person reads who sent it, quieter than
 * their own messages, one click from that thread. `reports` are the ones still to draw here, when a started row above
 * shows the others.
 */
export function ThreadMessageCard({
  from,
  at,
  reports,
  news,
  later,
  older,
  here,
  status,
  steered,
  follows,
}: {
  from: Exclude<MessageOrigin, { kind: 'ramu' }>
  at?: number
  steered?: boolean
  /** The message right above is from the same sender, whose header names both. */
  follows?: boolean
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
  reports?: readonly ThreadReportOrigin[]
  /** What has come since for the threads drawn here. */
  news?: ThreadNews
  later?: ReadonlySet<string>
  older?: ReadonlySet<string>
  /** The thread whose transcript shows the card, so a report there can stop coming. */
  here?: string
}) {
  useLanguage()
  if (from.kind === 'thread-report')
    return (
      <>
        <ThreadReports from={from} reports={reports} news={news} later={later} older={older} at={at} here={here} />
        {status && <div className="pr-1 pl-8">{status}</div>}
      </>
    )
  return <MessageFrom from={from} at={at} status={status} steered={steered} follows={follows} />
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
 * Reports drawn where they arrived: one row per thread, under one line when there are several, or under the request
 * they were started together for, with what needs the person first.
 */
function ThreadReports({
  from,
  reports,
  news,
  later,
  older,
  at,
  here,
}: {
  from: Extract<MessageOrigin, { kind: 'thread-report' }>
  reports?: readonly ThreadReportOrigin[]
  news?: ThreadNews
  later?: ReadonlySet<string>
  older?: ReadonlySet<string>
  at?: number
  here?: string
}) {
  const ws = useWorkspace()
  const { also, request, ...first } = from
  // Chats recorded before reports were joined by thread can hold one thread twice.
  const all = reports ?? collapseReports([first, ...(also ?? [])])
  if (!all.length) return null
  const alone = all.length === 1 && !request
  const shared: RunsOn | null = alone
    ? null
    : sharedRunsOn(all.map((report) => threadRunsOn(localTask(ws, report), {}, t)))
  const row = (report: ThreadReportOrigin) => {
    const key = threadKey(report)
    const since = news?.get(key)
    return (
      <ThreadRow
        key={key}
        runsAbove={!!shared}
        news={since}
        report={since?.report ?? report}
        at={since?.at ?? at}
        here={here}
        later={!!later?.has(key)}
        older={!!older?.has(key)}
      />
    )
  }
  if (alone) return row(all[0]!)
  const liveOf = (report: ThreadReportOrigin) => {
    const task = localTask(ws, report)
    return task && threadLifecycle(task, task.goalState, task.lifecycle)
  }
  const headline = request ? requestHeadline(all, liveOf) : reportsHeadline(all)
  const words = t(headline.text, headline.values)
  return (
    <TranscriptRowGroup
      label={request?.text ?? words}
      icon={<GitFork />}
      note={request ? words : undefined}
      runs={shared}
      cards
      data-thread-reports=""
      {...(request ? { 'data-request-report': '' } : {})}
    >
      {(request ? requestSections(all).flatMap((section) => section.reports) : all).map(row)}
    </TranscriptRowGroup>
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
 * A message from another thread or project or someone in a linked chat app, as an incoming message: who sent it (a
 * link to that thread, or to the person in People) and when, then what it said.
 */
function MessageFrom({
  from,
  at,
  status,
  steered,
  follows,
}: {
  from: Exclude<MessageOrigin, { kind: 'ramu' | 'thread-report' }>
  at?: number
  status?: ReactNode
  steered?: boolean
  follows?: boolean
}) {
  const ws = useWorkspace()
  const thread = from.kind === 'thread-message' ? from : null
  const sender = messageSender(from) as Extract<ReturnType<typeof messageSender>, { kind: 'thread' | 'channel' }>
  const label = senderLabel(sender, t)
  const name = senderName(sender, t)
  const task = thread?.taskId && !thread.host ? ws.task(thread.taskId) : undefined
  const { place, project } = useThreadPlace({ task, host: thread?.host })
  const provider = leadProvider(task)
  return (
    <IncomingMessage
      label={label}
      icon={
        from.kind === 'channel-message' ? (
          <MessageCircle />
        ) : from.ramuChat || (task && isConversation(task)) ? (
          <ProjectGlyph />
        ) : (
          <ThreadGlyph />
        )
      }
      name={name}
      sender={
        thread && !thread.ramuChat ? (
          <span title={[name, provider && providerName(provider)].filter(Boolean).join(' · ')}>
            <ThreadLink taskId={thread.taskId} host={thread.host} title={thread.title} />
          </span>
        ) : from.kind === 'channel-message' && from.personId && name.includes(from.sender) ? (
          <SenderLink label={name} sender={from.sender} personId={from.personId} />
        ) : undefined
      }
      meta={from.kind === 'channel-message' ? from.conversation : <ThreadPlaceLine place={place} project={project} />}
      at={at}
      text={from.detail ?? ''}
      quote={chatAppQuote(from, t)}
      status={status}
      steered={steered}
      follows={follows}
      data-message-from=""
      data-incoming-kind={from.kind === 'channel-message' ? 'channel' : 'thread'}
    />
  )
}
