import { useState, type ReactNode } from 'react'
import { ActionSheetIOS, Alert, Platform, View } from 'react-native'
import { useRouter } from 'expo-router'
import { cardAgent, sharedRunsOn, switchedFrom, threadNote, threadRunsOn } from '@ramu/shared/chat/threadCard'
import { askKey } from '@ramu/shared/asksOnScreen'
import { olderInGroup, threadKey, type RowNews } from '@ramu/shared/chat/reportPlaces'
import { questionPreview } from '@ramu/shared/chat/questions'
import { requestHeadline, requestProgress, requestSections } from '@ramu/shared/chat/requestReport'
import { pullRequestRepo, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { threadQuestionEnd } from '@ramu/shared/chat/threadQuestions'
import { reportDelivery, reportPictures, reportPullRequests, reportWords } from '@ramu/shared/chat/threadReport'
import { collapseReports, earlierReportLines, reportsHeadline } from '@ramu/shared/chat/threadReports'
import { startedHeading } from '@ramu/shared/chat/threadRow'
import {
  rowActionRequest,
  threadRowView,
  threadRowWork,
  type RowActionRequest,
  type ThreadRowWork,
} from '@ramu/shared/chat/threadRowView'
import type { MessageOrigin, StartedThread, ThreadReportOrigin } from '@ramu/shared/types'
import { mayReportMore, reportsHere } from '@ramu/shared/workspace/followTargets'
import { GitFork, MessageCircleQuestion } from '../icons'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { cardTask } from '../runtime/chatSettings'
import { openLink } from '../runtime/feedback'
import { useQuestionCardAsked, useQuestionOnCard } from '../runtime/questionForm'
import { reportPlacesOf } from '../runtime/reportPlaces'
import {
  STOP_STARTED_MAX,
  anyStoppable,
  followsStarted,
  openStartedIds,
  reportsBack,
  startedLive,
} from '../runtime/startedThreads'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat, TranscriptItem } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { CreatePullRequest } from './CreatePullRequest'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../runtime/pullRequestCreations'
import { EventIcon } from './EventIcon'
import { startLimitWords, startMoveWords } from './LimitMoves'
import { ActionAnswers, OpenThreadViewer } from './ActionPlaceButton'
import { Markdown, MarkdownThumbnail } from './Markdown'
import { useOpenThread } from './paneContext'
import { ChecksChip } from './PullRequestParts'
import { ReviewChanges } from './ReviewChanges'
import { ThreadPlaceLine, useThreadPlace } from './ThreadPlaceLine'
import { UndoNote, useNotedThreads } from './ThreadNotes'
import { cardTone, RowAction, TranscriptRow, TranscriptRowGroup, useRowDetails } from './TranscriptRow'
import { T, tap } from './ui'

export type ThreadQuestionItem = Extract<TranscriptItem, { kind: 'thread-question' }>
/** Draws the asking thread's question to answer in place. */
type AnswerForm = (item: ThreadQuestionItem, asking: Chat) => ReactNode

/** The chat as the store has it now: a row keeps the chat it was drawn with, which misses what arrived since. */
function useChatItems(chat: Chat): readonly TranscriptItem[] {
  const store = useStore()
  return store.chats.find((other) => other.id === chat.id)?.items ?? chat.items
}

/**
 * Don't report back, offered by holding a started thread's row or its report: asked first, then gone here before the host's list
 * says so; a refusal brings it back.
 */
function useStopReporting(computerId: string) {
  const say = useSay()
  const store = useStore()
  const [letGo, setLetGo] = useState<ReadonlySet<string>>(new Set())
  /** The phone's own sheet for one action: what it does, under the thread's name. */
  const offerAction = (name: string, label: string, hint: string, run: () => void) => {
    tap()
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        { title: name, message: hint, options: [label, say('Cancel')], cancelButtonIndex: 1 },
        (index) => index === 0 && run(),
      )
    else
      Alert.alert(name, hint, [
        { text: say('Cancel'), style: 'cancel' },
        { text: label, onPress: run },
      ])
  }
  const stopReporting = (taskId: string) => {
    setLetGo((current) => new Set(current).add(taskId))
    void store.invoke(computerId, 'threads.stopReporting', taskId).catch((reason: unknown) => {
      setLetGo((current) => {
        const next = new Set(current)
        next.delete(taskId)
        return next
      })
      showError(reason instanceof Error ? reason.message : String(reason), { again: true })
    })
  }
  const offerStopReporting = (taskId: string, name: string) =>
    offerAction(
      name,
      say("Don't report back"),
      say('It becomes your own thread and keeps running if this thread stops'),
      () => stopReporting(taskId),
    )
  return { letGo, offerStopReporting, offerAction }
}

/**
 * The threads this thread's agent started, as on the desktop: one row each, under a line saying how many when they
 * started together (or the request they were started for). A row changes in place as its thread works, asks and ends,
 * and holds its report until the person writes again.
 */
export function StartedThreadsCard({
  items: starts,
  chat,
  answerForm,
}: {
  /** One start, or several made back to back, which read as started together. */
  items: readonly Extract<TranscriptItem, { kind: 'threads' }>[]
  chat: Chat
  answerForm: AnswerForm
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const items = useChatItems(chat)
  const threads = starts.flatMap((start) => start.threads)
  const request = starts[0]?.request
  const places = reportPlacesOf(items)
  const news = new Map(starts.flatMap((start) => [...(places.rows.get(start.id) ?? [])]))
  const later = new Set(starts.flatMap((start) => [...(places.later.get(start.id) ?? [])]))
  const older = olderInGroup(
    places,
    starts.map((start) => ({ key: start.id, threads: start.threads })),
  )
  const actions = <StartedActions threads={threads} chat={chat} />
  const alone = threads.length === 1 && !request
  const shared = alone
    ? null
    : sharedRunsOn(
        threads.map((thread) => threadRunsOn(cardTask(startedLive(thread, store.chats, chat.computerId)), thread, say)),
      )
  const rows = threads.map((thread, index) => (
    <ThreadRow
      key={thread.taskId || index}
      thread={thread}
      news={news.get(threadKey(thread))}
      items={items}
      chat={chat}
      answerForm={answerForm}
      later={later.has(threadKey(thread))}
      older={older.has(threadKey(thread))}
      runsAbove={!!shared}
      foot={alone ? actions : undefined}
    />
  ))
  if (alone) return rows
  const heading = startedHeading(
    threads.length,
    threads.every((thread) => thread.followed),
  )
  // How many are done, in one line that changes in place; their one combined report follows once none works any more.
  const progress = request
    ? requestProgress(
        threads.flatMap((thread) => {
          const live = startedLive(thread, store.chats, chat.computerId)
          return live ? [threadLifecycle(live, live.goal ?? live.goalState, live.lifecycle)] : []
        }),
      )
    : null
  return (
    <TranscriptRowGroup
      title={request ? request.text : say(heading.text, heading.values)}
      icon={<GitFork size={14} color={c.text2} />}
      note={
        !request
          ? undefined
          : progress
            ? say(progress.text, progress.values)
            : say('{0} threads · one report when all are done', { '0': threads.length })
      }
      runs={shared}
      cards
      actions={actions}
    >
      {rows}
    </TranscriptRowGroup>
  )
}

/** Stop and Undo for the started threads still going; both are gone once every one of them is done or archived. */
function StartedActions({ threads, chat }: { threads: StartedThread[]; chat: Chat }) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  if (store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')) return null
  const open = openStartedIds(threads, store.chats, chat.computerId)
  const stop = async (undo: boolean) => {
    for (let at = 0; at < open.length; at += STOP_STARTED_MAX)
      await store.invoke(chat.computerId, 'threads.stopStarted', open.slice(at, at + STOP_STARTED_MAX), undo)
  }
  const act = (undo: boolean) => {
    setBusy(true)
    if (undo) setUndone(true)
    void stop(undo)
      .catch((reason: unknown) => {
        if (undo) setUndone(false)
        showError(reason instanceof Error ? reason.message : String(reason), { again: true })
      })
      .finally(() => setBusy(false))
  }
  const confirmUndo = () =>
    Alert.alert(
      open.length === 1 ? say('Undo this thread?') : say('Undo {0} threads?', { 0: open.length }),
      say('Stops them and marks them done'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Undo'), style: 'destructive', onPress: () => act(true) },
      ],
    )
  if (undone)
    return (
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.s }}>
        {say('Undone')}
      </T>
    )
  if (!open.length) return null
  return (
    <>
      {anyStoppable(threads, store.chats, chat.computerId) ? (
        <RowAction label={open.length > 1 ? say('Stop all') : say('Stop')} onPress={() => act(false)} busy={busy} />
      ) : null}
      <RowAction label={open.length > 1 ? say('Undo all') : say('Undo')} onPress={confirmUndo} busy={busy} />
    </>
  )
}

/** A settled thread's pull requests in one phrase: its one pull request opens from it, several open the card's list. */
function RowWork({ work }: { work: ThreadRowWork }) {
  const details = useRowDetails()
  const { url } = work
  return (
    <T
      size={font.caption}
      tone={cardTone(work.tone)}
      numberOfLines={1}
      style={{ flexShrink: 1 }}
      accessibilityRole="button"
      onPress={url ? () => void openLink(url) : details}
    >
      {work.text}
    </T>
  )
}

/** A button that opens the card it stands on. */
function DetailsAction({ label }: { label: string }) {
  return <RowAction label={label} onPress={useRowDetails()} />
}

/** Hands what stops the pull request to the thread that made it, or resolves its conflicts; its page where none can. */
function FixAction({ live, fix }: { live: Chat; fix: Extract<NonNullable<ThreadRowWork['act']>, { kind: 'fix' }> }) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const { pr, why } = fix
  const run = async () => {
    if (why === 'conflicts')
      return void (await store.invoke(live.computerId, 'forge.updateBranch', live.taskId, pr.repoId, pr.url))
    const session = await store.invoke(live.computerId, 'forge.sendFeedback', live.taskId, pr.repoId, 'checks')
    if (!session) await openLink(pr.url)
  }
  return (
    <RowAction
      label={say(why === 'conflicts' ? 'Resolve conflicts' : 'Fix checks')}
      primary
      busy={busy}
      onPress={() => {
        setBusy(true)
        void run()
          .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
          .finally(() => setBusy(false))
      }}
    />
  )
}

/** A thread that asks the person to act somewhere: what it asks, then where to go and its own answers. */
function ThreadAction({ text, request, live }: { text: string; request: RowActionRequest; live: Chat }) {
  const openThread = useOpenThread()
  return (
    // The place is the asking thread's browser or screen, not this one's.
    <OpenThreadViewer.Provider value={(viewer, tabId) => openThread(live.id, { viewer, tabId })}>
      <View style={{ gap: space.s }}>
        {text ? <Markdown text={text} density="compact" /> : null}
        <ActionAnswers request={request} computerId={live.computerId} />
      </View>
    </OpenThreadViewer.Provider>
  )
}

/**
 * One thread, from its start to its report, as on the desktop: a card that opens it, with its title and state, where it
 * runs and its pull request, then what it asks or why it failed. Its arrow shows where its work stands and its report
 * with the pictures in it. Once its card is further up (`later`), what comes since is a card that says only that.
 */
function ThreadRow({
  thread,
  news,
  report: arrived,
  at: arrivedAt,
  question: arrivedQuestion,
  items,
  chat,
  answerForm,
  later = false,
  older = false,
  runsAbove = false,
  foot,
}: {
  thread?: StartedThread
  news?: RowNews<string>
  report?: ThreadReportOrigin
  at?: number
  question?: ThreadQuestionItem
  items?: readonly TranscriptItem[]
  chat: Chat
  answerForm?: AnswerForm
  /** Its card is further up, so this one says only what came since, unless it needs the person. */
  later?: boolean
  /** A newer card further down speaks for the thread, so this one asks for nothing. */
  older?: boolean
  /** The line above its group already says what it runs on. */
  runsAbove?: boolean
  /** More actions, inside the opened row. */
  foot?: ReactNode
}) {
  const report = arrived ?? news?.report
  const at = arrivedAt ?? news?.at
  const say = useSay()
  const store = useStore()
  const latestStore = useLatestStore()
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [unfollowed, setUnfollowed] = useState(false)
  const { letGo, offerStopReporting, offerAction } = useStopReporting(chat.computerId)
  const mention = useAccountLabel(chat.computerId, 'mention')
  // The newest question comes as news to the row the first one was drawn on.
  const question =
    items?.find(
      (entry): entry is ThreadQuestionItem => entry.kind === 'thread-question' && entry.id === news?.question,
    ) ?? arrivedQuestion
  const named = (thread ?? report ?? question)!
  const host = thread?.host ?? report?.host
  const live =
    host || !named.taskId || thread?.error
      ? undefined
      : store.chats.find((other) => other.computerId === chat.computerId && other.taskId === named.taskId)
  const goal = live ? (live.goal ?? live.goalState) : undefined
  const lifecycle = live ? threadLifecycle(live, goal, live.lifecycle) : null
  // One deleted or archived since is on no list this phone has read.
  const gone =
    !!named.taskId &&
    !live &&
    !host &&
    !thread?.error &&
    store.chats.some((other) => other.computerId === chat.computerId && other.id !== chat.id)
  const view = threadRowView(
    {
      thread,
      report,
      task: live,
      goal,
      later,
      older,
      gone,
      ...(question
        ? {
            question: {
              open: question.open,
              ...(question.outcome ? { outcome: question.outcome } : {}),
              request: {
                requestId: question.requestId,
                questions: question.questions,
                ...(question.dependsOn ? { dependsOn: question.dependsOn } : {}),
              },
            },
          }
        : {}),
    },
    say,
  )
  const name = live?.title || named.title
  const delivery = reportDelivery(report ?? {}, say, lifecycle ? { lifecycle } : null)
  const prs = reportPullRequests(live)
  const words = report ? reportWords(report) : {}
  const pictures = report ? reportPictures(report) : []
  const agent = cardAgent(cardTask(live), thread ?? {})
  // A login the agent named is shown, on the one the thread is on now.
  const login = thread?.namedLogin?.provider === agent.provider ? thread?.namedLogin : undefined
  const noProject = thread?.projectName === 'No project'
  const { place, project } = useThreadPlace({
    live,
    computerId: chat.computerId,
    login: (login && mention(login.provider, live?.accountId ?? login.accountId)) || undefined,
    projectName: noProject ? undefined : thread?.projectName,
    host: host || undefined,
    branch: report?.branch,
    delivery: delivery?.state,
    here: chat,
  })
  // A limit that keeps it from starting says more than the line it waits in, and one that moved it says where to.
  const note = live?.startLimit
    ? startLimitWords(live.startLimit, say, store.language)
    : live?.startMove && view.ongoing
      ? startMoveWords(
          live.startMove,
          mention(live.startMove.to.provider, live.startMove.to.accountId),
          say,
          store.language,
        )
      : view.note
  const writable = store.computers.find((computer) => computer.id === chat.computerId)?.access !== 'viewer'
  const createRepo = writable && live && report && lifecycle ? pullRequestRepo(lifecycle) : null
  // Read only for a row that could offer it.
  const [creations] = usePullRequestCreations(createRepo ? chat.computerId : '')
  const creationState = live ? creationFor(creations, live.taskId)?.state : undefined
  const go = live
    ? () =>
        router.push({
          pathname: '/chat/[id]',
          params: { id: latestStore().resolveChat(chat.computerId, live.taskId) },
        })
    : undefined
  const asked = view.ask === 'input' ? view.request : undefined
  const action = rowActionRequest(asked)
  // The question it passed on holds its choices. One that has not arrived here, or that is not a question to answer in
  // place, is answered in the thread, which opens with it up.
  const inPlace = question?.open && (!asked || asked.requestId === question.requestId) ? question : undefined
  const form = inPlace && view.ask === 'input' && live && answerForm ? answerForm(inPlace, live) : null
  const goAnswer = live
    ? () =>
        router.push({
          pathname: '/chat/[id]',
          params: {
            id: latestStore().resolveChat(chat.computerId, live.taskId),
            ...(view.ask === 'approval' ? { approve: '1' } : { asks: '1' }),
          },
        })
    : undefined
  const following = !!thread && writable && !!live && !unfollowed && followsStarted(live, chat.taskId)
  const reporting =
    writable &&
    !!live &&
    !!lifecycle &&
    !letGo.has(live.taskId) &&
    mayReportMore(live, lifecycle) &&
    (report ? reportsHere(live, chat.taskId) : reportsBack(live))
  const unfollow = () => {
    setUnfollowed(true)
    void store.invoke(chat.computerId, 'threads.unfollow', live!.taskId, chat.taskId).catch((reason: unknown) => {
      setUnfollowed(false)
      showError(reason instanceof Error ? reason.message : String(reason), { again: true })
    })
  }
  // Rarely wanted, so holding the row offers it instead of a button.
  const hold = following
    ? {
        label: say('Unfollow'),
        run: () => offerAction(name, say('Unfollow'), say('Its reports no longer come to this thread'), unfollow),
      }
    : reporting
      ? { label: say("Don't report back"), run: () => offerStopReporting(live.taskId, name) }
      : undefined
  const reason = words.reason ?? thread?.error
  const work = threadRowWork(live, view, say)
  const acts = writable && live ? work?.act : undefined
  const commit = delivery?.commit ?? (delivery?.link?.kind === 'commit' ? delivery.link : undefined)
  const begun = later && view.begun
  const mark = begun ? 'started' : view.mark
  const asks = writable && !!view.ask && !!(form || goAnswer)
  const small = later && !asks
  const rowKey = `${chat.id}:${thread ? 'start' : report ? `report:${at ?? ''}` : 'asks'}:${threadKey(named)}`
  // Kept by question, so the thread's next one starts closed.
  const { open: answersHere, setOpen: setAnswersHere } = useQuestionOnCard(
    form && !action ? inPlace?.requestId : undefined,
    `card:${rowKey}`,
  )
  useQuestionCardAsked(asks && form ? inPlace?.id : undefined, () => setAnswersHere(true))
  // A place to go to has no form, so its whole question stands on the card over its buttons.
  const acting = asks && live ? action : null
  const actionAsks = acting ? inPlace?.questions[0]?.question || asked!.title : ''
  const runs = runsAbove ? null : threadRunsOn(cardTask(live), thread ?? {}, say)
  const switched = switchedFrom(cardTask(live), thread ?? {}, say)
  const notedThreads = useNotedThreads(chat)
  const [undone, setUndone] = useState(false)
  const notedItem = items?.find((entry) => entry.kind === 'note' && entry.id === news?.note)
  const noted = notedItem?.kind === 'note' ? notedItem.thread : undefined
  const undoable = noted && !undone && threadNote(noted, live).undoable ? noted : undefined
  const stands = prs.length ? '' : (delivery?.text ?? '')
  const merge = (url: string) => {
    const pr = prs.find((one) => one.url === url)
    if (!live || !pr) return
    router.push({
      pathname: '/chat/[id]/pull-request',
      params: { id: live.id, repoId: pr.repoId, url, merge: '1' },
    })
  }
  return (
    <>
      <TranscriptRow
        label={[name, view.state, work?.text, view.line?.text ?? note].filter(Boolean).join(', ')}
        glyph={mark ? undefined : view.glyph}
        icon={mark ? <EventIcon mark={mark} /> : undefined}
        state={{ text: view.state, tone: view.tone }}
        title={name}
        titleLines={2}
        asks={asks}
        asksFor={live && asks ? askKey({ host: live.computerId, taskId: live.taskId }) : undefined}
        card
        meta={[
          say('Thread'),
          place.project,
          asks && prs.length > 0 && `#${prs[0]!.number}`,
          host && say('on {0}', { 0: host }),
        ]}
        runs={small ? null : runs}
        // With its form open here, the thread opens at the question, whose form takes over what is filled in.
        onPress={
          answersHere && goAnswer
            ? () => {
                setAnswersHere(false)
                goAnswer()
              }
            : go
        }
        hint={go ? say('Open thread') : undefined}
        note={note}
        ongoing={view.ongoing}
        // The question itself is below, so a cut copy of it would only repeat it.
        line={answersHere || actionAsks ? undefined : view.line}
        at={at}
        aside={work ? <RowWork work={work} /> : null}
        actions={
          <>
            {live && acts?.kind === 'merge' ? (
              <RowAction label={say('Merge…')} primary onPress={() => merge(acts.url)} />
            ) : null}
            {live && acts?.kind === 'fix' ? <FixAction live={live} fix={acts} /> : null}
            {acts?.kind === 'review' ? (
              <DetailsAction label={say('Review {0} pull requests', { 0: acts.count })} />
            ) : null}
            {asks && !acting ? (
              <RowAction
                label={answersHere ? say('Hide question') : form ? say('Answer') : say('Open thread')}
                tone={answersHere ? 'text2' : 'need'}
                primary={!answersHere}
                expanded={form ? answersHere : undefined}
                onPress={form ? () => setAnswersHere(!answersHere) : goAnswer!}
              />
            ) : null}
            {undoable ? (
              <UndoNote
                title={name}
                disabled={notedThreads.viewer}
                undo={() => notedThreads.undo(undoable)}
                onUndone={() => setUndone(true)}
              />
            ) : null}
          </>
        }
        below={
          answersHere ? form : acting ? <ThreadAction text={actionAsks} request={acting} live={live!} /> : undefined
        }
        memoryKey={rowKey}
        hold={hold}
      >
        <ThreadPlaceLine place={small && runs ? { ...place, runs } : place} project={project} />
        {switched ? <Quiet>{switched}</Quiet> : null}
        {noProject ? (
          <T size={font.caption} tone="need">
            {say('No repository')}
          </T>
        ) : null}
        {thread && live && !reportsBack(live) ? <Quiet>{say("Doesn't report back")}</Quiet> : null}
        {note ? <Quiet>{note}</Quiet> : null}
        {view.detail ? <Quiet>{view.detail}</Quiet> : null}
        {stands || commit ? (
          <T size={font.caption} tone="text2">
            {stands}
            {stands && commit ? ' · ' : ''}
            {commit ? (
              <T size={font.caption} tone="text2" mono accessibilityLabel={commit.label}>
                {commit.text}
              </T>
            ) : null}
          </T>
        ) : null}
        {prs.map((pr) => (
          <View key={pr.url} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.caption} tone="accent" onPress={() => void openLink(pr.url)}>
              {`#${pr.number}`}
            </T>
            {pr.checks ? <ChecksChip pr={{ state: 'open', checks: pr.checks }} /> : null}
            <T size={font.caption} tone={cardTone(pr.tone)} numberOfLines={1} style={{ flexShrink: 1 }}>
              {say(pr.status.at(-1)!)}
            </T>
            {pr.merge && writable && live ? <RowAction label={say('Merge…')} onPress={() => merge(pr.url)} /> : null}
          </View>
        ))}
        {reason ? (
          <T
            size={font.caption}
            tone={view.tone === 'bad' ? 'bad' : view.tone === 'warn' ? 'need' : 'text2'}
            selectable
          >
            {reason}
          </T>
        ) : null}
        {report
          ? earlierReportLines(report).map((line, index) => (
              <Quiet key={`earlier-${index}`}>{say(line.text, line.values)}</Quiet>
            ))
          : null}
        {words.message ? <Markdown text={words.message} density="compact" /> : null}
        {pictures.length ? (
          <View
            accessibilityLabel={say('Screenshots')}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}
          >
            {pictures.map((picture) => (
              <MarkdownThumbnail key={picture.src} src={picture.src} alt={picture.alt} />
            ))}
          </View>
        ) : null}
        {live ? (
          // The actions carry their own touch padding, so their words line up with those above. Each may draw nothing,
          // so the line takes back the gap above it and an empty one leaves no space.
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              marginLeft: -space.s,
              marginTop: -space.s,
            }}
          >
            <ReviewChanges thread={live} />
            {createRepo ? (
              <RowAction
                label={say(creationState === 'running' ? 'Creating pull request…' : 'Create pull request')}
                onPress={() => setCreating(true)}
              />
            ) : null}
            {foot}
          </View>
        ) : null}
      </TranscriptRow>
      {createRepo && live ? (
        <CreatePullRequest
          computerId={live.computerId}
          taskId={live.taskId}
          repoId={createRepo}
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            void store.refresh(live.computerId, new Set([live.taskId]))
          }}
        />
      ) : null}
    </>
  )
}

const Quiet = ({ children }: { children: string }) => (
  <T size={font.caption} tone="text2">
    {children}
  </T>
)

/**
 * Reports drawn where they arrived: one row per thread, under one line when there are several, or under the request
 * they were started together for, with what needs the person first. A report its thread's own row shows draws nothing.
 */
export function ThreadReports({
  from,
  chat,
  at,
  itemId,
  children,
}: {
  from: Extract<MessageOrigin, { kind: 'thread-report' }>
  chat: Chat
  at?: number
  /** Its row in the transcript; absent while it waits to be sent. */
  itemId?: string
  /** What goes under a report that is drawn. */
  children?: ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  const items = useChatItems(chat)
  const { chats } = useStore()
  const { also, request, ...first } = from
  // Chats recorded before reports were joined by thread can hold one thread twice.
  const all = (itemId ? reportPlacesOf(items).left.get(itemId) : undefined) ?? collapseReports([first, ...(also ?? [])])
  if (!all.length) return null
  const places = reportPlacesOf(items)
  const news = itemId ? places.rows.get(itemId) : undefined
  const alone = all.length === 1 && !request
  const shared = alone
    ? null
    : sharedRunsOn(
        all.map((report) =>
          threadRunsOn(
            cardTask(
              report.host
                ? undefined
                : chats.find((each) => each.computerId === chat.computerId && each.taskId === report.taskId),
            ),
            {},
            say,
          ),
        ),
      )
  const row = (report: ThreadReportOrigin) => {
    const key = threadKey(report)
    const since = news?.get(key)
    return (
      <ThreadRow
        key={key}
        runsAbove={!!shared}
        report={since?.report ?? report}
        news={since}
        items={items}
        later={!!itemId && !!places.later.get(itemId)?.has(key)}
        older={!!itemId && !!places.older.get(itemId)?.has(key)}
        chat={chat}
        at={since?.at ?? at}
      />
    )
  }
  if (alone)
    return (
      <>
        {row(all[0]!)}
        {children}
      </>
    )
  const liveOf = (report: ThreadReportOrigin) => {
    const live = report.host
      ? undefined
      : chats.find((each) => each.computerId === chat.computerId && each.taskId === report.taskId)
    return live && threadLifecycle(live, live.goal ?? live.goalState, live.lifecycle)
  }
  const headline = request ? requestHeadline(all, liveOf) : reportsHeadline(all)
  const words = say(headline.text, headline.values)
  return (
    <>
      <TranscriptRowGroup
        title={request?.text ?? words}
        icon={<GitFork size={14} color={c.text2} />}
        note={request ? words : undefined}
        runs={shared}
        cards
      >
        {(request ? requestSections(all).flatMap((section) => section.reports) : all).map(row)}
      </TranscriptRowGroup>
      {children}
    </>
  )
}

/**
 * A question a started thread asks the person, drawn where it arrived when that thread's own row is no longer in this
 * part of the conversation: the same thread row, answered in place. Once it no longer waits, it is one quiet line
 * saying how it ended.
 */
export function ThreadQuestionRow({
  item,
  chat,
  answerForm,
}: {
  item: ThreadQuestionItem
  chat: Chat
  answerForm: AnswerForm
}) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const latestStore = useLatestStore()
  const items = useChatItems(chat)
  const places = reportPlacesOf(items)
  if (places.asked.has(item.id)) return null
  if (item.open) {
    const key = threadKey(item)
    return (
      <ThreadRow
        question={item}
        news={places.rows.get(item.id)?.get(key)}
        items={items}
        chat={chat}
        answerForm={answerForm}
        later={!!places.later.get(item.id)?.has(key)}
        older={!!places.older.get(item.id)?.has(key)}
      />
    )
  }
  const ended = say(threadQuestionEnd(item.outcome))
  return (
    <TranscriptRow
      label={`${say('{0} asks', { 0: item.title })}, ${ended}`}
      icon={<MessageCircleQuestion size={14} color={c.text2} />}
      state={{ text: ended, tone: 'muted' }}
      title={item.title}
      card
      meta={[say('Question')]}
      note={questionPreview(item.dependsOn || item.questions[0]?.question || '')}
      hint={say('Open thread')}
      onPress={() =>
        router.push({ pathname: '/chat/[id]', params: { id: latestStore().resolveChat(chat.computerId, item.taskId) } })
      }
    />
  )
}
