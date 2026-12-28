import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { retryThread } from '@ramu/shared/chat/threadActions'
import { waitingThreads } from '@ramu/shared/chat/bulkModelChange'
import { roomActionLabel } from '@ramu/shared/chat/threadStatus'
import {
  finishedStateKeys,
  threadPullRequestMark,
  threadStateWords,
  type ThreadState,
} from '@ramu/shared/chat/threadStates'
import { offersConflictWork } from '@ramu/shared/pullRequestConflicts'
import { REASON_STEP_LABELS, reasonStep, type NeedsYouReason } from '@ramu/shared/needsYouReasons'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { routineReminder } from '@ramu/shared/reminders'
import type { ParkedThread, PullRequestCreation, TaskPullRequest } from '@ramu/shared/types'
import { CircleCheck, CirclePause, Clock3, GitPullRequest, Hourglass, Target } from '../icons'
import { pausedByLine } from '@ramu/shared/chat/chatPause'
import { ago, useSay } from '../i18n'
import { limitWaitOf } from '../runtime/limitTray'
import { useHeldThreads, useTriageItems } from '../runtime/needsYouWaiting'
import { plainErrorText } from '../runtime/plainError'
import { afterDismissals } from '../runtime/presentation'
import { usePullRequestCreations } from '../runtime/pullRequestCreations'
import { markStatesSeen, useStateSeen } from '../runtime/seenStates'
import { pullRequestRoute } from '../runtime/splitLayout'
import { useAppLanguage, useLatestStore, useStore } from '../runtime/store'
import { runChatAction } from '../runtime/threadActions'
import { goalContinues, goalRowStatus } from '@ramu/shared/chat/goalHold'
import { chatStates, saysGoal } from '../runtime/threadStates'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { CreatePullRequest } from './CreatePullRequest'
import { LimitDetails, useLimit, type LimitFollow } from './LimitTray'
import { WaitingThreadsRow } from './LimitMoves'
import { useHoldWait, WaitingDetails } from './ParkedThread'
import { PullRequestStateMark } from './PullRequestParts'
import { ReminderActions } from './Reminders'
import { StateNotice, type StateNoticeAction } from './StateNotice'
import { StatusGlyph } from './StatusGlyph'
import { Sheet, T } from './ui'

/** What one state shows on its row and what the row opens. */
interface Row {
  mark: ReactNode
  title: string
  detail?: string
  action?: StateNoticeAction | null
  /** The rest of it, in the strip's sheet. */
  details?: ReactNode
  /** Somewhere else the words lead instead. */
  open?: () => void
  dismiss?: () => void
}

const LIST = 'list'

/** Marks the finished states a person had before them as seen once they leave the screen. */
function useSeenOnLeaving(chatId: string, keys: string[]) {
  const over = useRef<string[]>([])
  useEffect(() => {
    over.current = keys
  })
  useFocusEffect(useCallback(() => () => markStatesSeen(chatId, over.current), [chatId]))
}

/**
 * What is true of the thread now, as one row above the message box: the state that matters most and its action, with how
 * many more there are, which open as a list. The states, their order and their words are the desktop's. The row under it
 * is drawn by `children`, told whether the goal is said here already.
 */
export function ThreadStateStrip({
  chat,
  asked,
  sending,
  viewer,
  parked,
  follow,
  onMoveOn,
  onContinue,
  onShowGoal,
  children,
}: {
  chat: Chat
  /** The thread's open requests have their chip, or are still being read. */
  asked: boolean
  /** A message sent here is on its way. */
  sending: boolean
  viewer: boolean
  parked: ParkedThread | null
  follow: LimitFollow
  /** Told what to call when the person sends: they have moved on from what is finished. */
  onMoveOn: (seen: (() => void) | null) => void
  /** The thread is about to go on, so the conversation follows its end again. */
  onContinue: () => void
  onShowGoal: () => void
  children: (goalSaid: boolean) => ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const latest = useLatestStore()
  const router = useRouter()
  const { reload: rereadHeld } = useHeldThreads()
  const items = useTriageItems(null)
  const [creations, rereadCreations] = usePullRequestCreations(chat.computerId)
  const limit = useLimit(chat, follow)
  const wait = useHoldWait(chat)
  const seen = useStateSeen(chat.id)
  const [opened, setOpened] = useState<string | null>(null)
  const [fromList, setFromList] = useState(false)
  const [creatingIn, setCreatingIn] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const online = store.isOnline(chat.computerId)
  const limitWait = limitWaitOf(chat.items, chat.doneAt)
  const movedWith =
    limitWait && !limitWait.network ? { provider: chat.provider, accountId: chat.settings?.accountId } : undefined
  const threadsAtLimit = !!waitingThreads(
    chat,
    store.chats,
    (entry) => entry.computerId,
    (entry) => entry.taskId,
    viewer ? undefined : movedWith,
  )
  const states = chatStates(
    chat,
    {
      items,
      asked,
      creation: creationFor(creations, chat.taskId),
      sending,
      atLimit: !!limit,
      threadsAtLimit,
      viewer,
    },
    seen,
  )
  const [first, ...rest] = states
  // What runs all the same while the chat is paused, read once the pause shows.
  const pausedChat = states.some((state) => state.kind === 'paused' && state.chat)
  const [stillRunning, setStillRunning] = useState('')
  const [pausedBy, setPausedBy] = useState('')
  const language = useAppLanguage()
  useEffect(() => {
    if (!pausedChat || !online) return
    let gone = false
    void latest()
      .invoke(chat.computerId, 'chats.pauseState', chat.taskId)
      .then(({ running, ...pause }) => {
        if (gone) return
        setPausedBy(pausedByLine(pause, language))
        setStillRunning(running.map((thread) => `${thread.title} (${thread.host})`).join(', '))
      })
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [pausedChat, online, latest, chat.computerId, chat.taskId, language])

  // Behind another state a finished one was only counted, so it waits for its turn.
  useSeenOnLeaving(chat.id, first?.tier === 'finished' ? finishedStateKeys(states) : [])
  useEffect(() => {
    onMoveOn(() => markStatesSeen(chat.id, finishedStateKeys(states)))
    return () => onMoveOn(null)
  })
  // Said once when it changes, after whatever is being read; what was there on opening is read where it stands.
  const said = first ? threadStateWords(first, say).title : ''
  const spoken = useRef(said)
  useEffect(() => {
    if (spoken.current === said) return
    spoken.current = said
    if (said) AccessibilityInfo.announceForAccessibilityWithOptions(said, { queue: true })
  }, [said])

  // A sheet whose state has gone closes by itself rather than staying open on nothing.
  const stands = opened === LIST ? rest.length > 0 : states.some((state) => state.key === opened)
  const emptied = opened !== null && !stands
  useEffect(() => {
    if (emptied) setOpened(null)
  }, [emptied])

  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  /** Out of the sheet first: iOS shows nothing pushed or presented beneath one. */
  const go = (to: () => void) => {
    if (opened === null) return to()
    setOpened(null)
    afterDismissals(to)
  }
  const off = busy || !online
  const act = (label: string, onPress: () => void, primary = false): StateNoticeAction | null =>
    viewer ? null : { label, primary, disabled: off, onPress }
  const openPullRequest = (pr: Pick<TaskPullRequest, 'repoId' | 'url'>) =>
    go(() =>
      router.push({ pathname: '/chat/[id]/pull-request', params: { id: chat.id, repoId: pr.repoId, url: pr.url } }),
    )

  /** Merges the base branch in, or hands its conflicts to an agent. */
  const resolveConflicts = (pr: TaskPullRequest) =>
    store.invoke(chat.computerId, 'forge.updateBranch', chat.taskId, pr.repoId, pr.url)
  const openThread = (taskId: string) =>
    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(chat.computerId, taskId) } })

  const reasonRow = (reason: NeedsYouReason, title: string): Row => {
    const step = reasonStep(reason)
    const label = step ? say(REASON_STEP_LABELS[step]) : ''
    const mark = <StatusGlyph status={reason.kind === 'failure' ? 'failed' : 'needs-you'} size={14} label={null} />
    switch (reason.kind) {
      // A request is answered from its own chip or sheet; here it only says that it waits.
      case 'request':
        return { mark, title }
      case 'turn-limit':
        return {
          mark,
          title,
          open: () => go(onShowGoal),
          action: act(
            label,
            () => {
              onContinue()
              run(async () => store.toggleGoal(chat.id))
            },
            true,
          ),
        }
      case 'failure':
        return {
          mark,
          title,
          details: reason.error ? <DetailText>{reason.error}</DetailText> : undefined,
          action: act(
            label,
            () => {
              onContinue()
              run(() =>
                retryThread(store.invoke as unknown as Parameters<typeof retryThread>[0], {
                  hostId: chat.computerId,
                  taskId: chat.taskId,
                }),
              )
            },
            true,
          ),
        }
      case 'pull-request':
        if (step === 'resolve-conflicts')
          return {
            mark,
            title,
            open: () => openPullRequest(reason.pullRequest),
            action: act(label, () => run(() => resolveConflicts(reason.pullRequest)), true),
          }
        return {
          mark,
          title,
          action: {
            label,
            primary: true,
            onPress: () => go(() => router.push(pullRequestRoute(chat.id, reason.pullRequest))),
          },
        }
      case 'held':
        return {
          mark,
          title,
          action: act(
            label,
            () =>
              run(() =>
                store
                  .invoke(chat.computerId, step === 'push' ? 'threads.pushHeld' : 'threads.keep', chat.taskId)
                  .then(rereadHeld),
              ),
            true,
          ),
        }
      case 'reminder': {
        const { notice } = reason
        if (!routineReminder(notice)) return { mark, title }
        return {
          mark,
          title,
          details: viewer ? undefined : (
            <View style={{ padding: space.l }}>
              <ReminderActions host={chat.computerId} notice={notice} inThread acted={() => setOpened(null)} />
            </View>
          ),
          action: act(
            label,
            () =>
              run(async () => {
                await store.invoke(chat.computerId, 'routines.markDone', notice.routineId)
                await store.dismissNotice(chat.computerId, notice.id)
              }),
            true,
          ),
        }
      }
    }
  }

  const creationRow = (creation: PullRequestCreation, words: { title: string; detail: string }): Row => {
    const failed = creation.state === 'failed'
    const reason = failed ? plainErrorText(creation.error ?? '', say) : creation.setupError
    const { url } = creation
    return {
      ...words,
      detail: reason ?? words.detail,
      mark: (
        <StatusGlyph
          status={creation.state === 'running' ? 'running' : failed ? 'failed' : 'done'}
          size={14}
          label={null}
        />
      ),
      details: reason ? <DetailText>{reason}</DetailText> : undefined,
      action: failed
        ? act(say('Try again'), () => go(() => setCreatingIn(creation.repoId)))
        : url
          ? { label: say('Open PR'), onPress: () => openPullRequest({ repoId: creation.repoId, url }) }
          : null,
      // A failed try is over once the person takes it away; the thread is then ready for a pull request again.
      ...(failed && online
        ? {
            dismiss: () =>
              run(() =>
                store.invoke(chat.computerId, 'forge.dismissPullRequestCreation', creation.id).then(rereadCreations),
              ),
          }
        : {}),
    }
  }

  const rowOf = (state: ThreadState): Row => {
    const words = threadStateWords(state, say)
    const dismiss = state.seenKey ? { dismiss: () => markStatesSeen(chat.id, [state.seenKey!]) } : {}
    switch (state.kind) {
      case 'reason':
        return reasonRow(state.reason, words.title)
      case 'limit': {
        if (!limit) return { mark: null, ...words }
        const { move } = limit
        return {
          mark: <Clock3 size={15} color={limit.warn ? c.need : c.text2} />,
          title: limit.title,
          detail: limit.detail,
          // A place with room comes before trying a limit whose end is known.
          action: viewer
            ? null
            : move?.words && !limit.action.primary
              ? {
                  label: say(move.words.text, move.words.values),
                  primary: true,
                  disabled: move.busy,
                  onPress: move.move,
                }
              : limit.action,
          details: <LimitDetails chat={chat} limit={limit} onDone={() => setOpened(null)} />,
        }
      }
      case 'paused': {
        const still = state.chat && stillRunning ? say('Still running: {0}', { 0: stillRunning }) : ''
        return {
          mark: <CirclePause size={15} color={c.text2} />,
          ...words,
          detail: still || words.detail,
          action: state.chat
            ? act(say('Resume'), () => run(() => store.invoke(chat.computerId, 'chats.resume', chat.taskId)), true)
            : null,
          details: state.chat ? (
            <>
              {pausedBy ? <DetailText>{pausedBy}</DetailText> : null}
              {still ? <DetailText>{still}</DetailText> : null}
              <DetailText>{words.detail}</DetailText>
              <DetailText>{say('Development servers and other commands left running keep running.')}</DetailText>
            </>
          ) : undefined,
        }
      }
      case 'threads-at-limit':
        return {
          mark: <Clock3 size={15} color={c.text2} />,
          ...words,
          details: <WaitingThreadsRow chat={chat} movedWith={movedWith} />,
        }
      case 'creation':
        return { ...creationRow(state.creation, words), ...dismiss }
      case 'pull-request': {
        const { pullRequest: pr, resolver } = state
        return {
          mark: <PullRequestStateMark {...threadPullRequestMark(pr)} />,
          ...words,
          open: () => openPullRequest(pr),
          action: resolver
            ? { label: say('Open'), onPress: () => go(() => openThread(resolver.taskId)) }
            : ((offersConflictWork(pr)
                ? act(say('Resolve conflicts'), () => run(() => resolveConflicts(pr)))
                : null) ?? {
                label: say('Open PR'),
                onPress: () => openPullRequest(pr),
              }),
          ...dismiss,
        }
      }
      case 'queue-paused': {
        const { sessionId } = chat
        return {
          mark: <CirclePause size={15} color={c.text2} />,
          ...words,
          action: sessionId
            ? act(say('Resume messages'), () =>
                run(() => store.invoke(chat.computerId, 'agent.resumeQueue', sessionId)),
              )
            : null,
        }
      }
      case 'goal':
        return {
          mark: <Target size={15} color={goalRowStatus(state.goal).tone === 'need' ? c.need : c.text2} />,
          ...words,
          open: () => go(onShowGoal),
          action: goalContinues(state.goal)
            ? null
            : act(say('Resume goal'), () => run(async () => store.toggleGoal(chat.id))),
        }
      case 'ready':
        return {
          mark: <GitPullRequest size={15} color={c.text2} />,
          ...words,
          action: act(say('Create pull request'), () => go(() => setCreatingIn(state.repoId))),
        }
      case 'room':
        return {
          mark: <Hourglass size={15} color={c.text2} />,
          title: wait?.compact ?? words.title,
          action: act(say(roomActionLabel(state.action)), () =>
            run(() => store.invoke(chat.computerId, 'threads.startNow', chat.taskId)),
          ),
          details: <WaitingDetails chat={chat} parked={parked} readOnly={viewer} onDone={() => setOpened(null)} />,
        }
      case 'after-thread': {
        const other = store.resolveChat(chat.computerId, state.threadId)
        return {
          mark: <Hourglass size={15} color={c.text2} />,
          ...words,
          action: store.chats.some((entry) => entry.id === other)
            ? {
                label: say('Open thread'),
                onPress: () => go(() => router.push({ pathname: '/chat/[id]', params: { id: other } })),
              }
            : null,
        }
      }
      case 'pushed':
        return { mark: <CircleCheck size={15} color={c.text2} />, ...words, ...dismiss }
      case 'done':
        return {
          mark: <CircleCheck size={15} color={c.text2} />,
          ...words,
          title: say('Done · {time}', { time: ago(state.at) }),
          action: act(say('Reopen'), () =>
            run(() =>
              runChatAction(
                latest,
                chat.id,
                { doneAt: null },
                () => latest().invoke(chat.computerId, 'tasks.done', chat.taskId, false),
                `${chat.id}:done`,
              ),
            ),
          ),
          ...dismiss,
        }
    }
  }
  const show = (state: ThreadState, end?: ReactNode) => {
    const { details, open, dismiss, ...row } = rowOf(state)
    return (
      <StateNotice
        key={state.key}
        {...row}
        onOpen={
          open ??
          (details
            ? () => {
                setFromList(opened === LIST)
                setOpened(state.key)
              }
            : undefined)
        }
        onDismiss={dismiss}
        end={end}
      />
    )
  }
  const detailed = states.find((state) => state.key === opened)
  const shown = detailed ? rowOf(detailed) : null
  return (
    <>
      {first
        ? show(
            first,
            rest.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Show {0} more', { 0: rest.length })}
                onPress={() => setOpened(LIST)}
                style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <T size={font.caption} tone="text2">
                  {`+${rest.length}`}
                </T>
              </Pressable>
            ) : undefined,
          )
        : null}
      {children(saysGoal(states))}
      <Sheet
        open={opened !== null && stands}
        onClose={() => setOpened(null)}
        onBack={shown && fromList && rest.length ? () => setOpened(LIST) : undefined}
        title={shown ? shown.title : say('Thread status')}
      >
        {shown ? shown.details : rest.map((state) => show(state))}
      </Sheet>
      {creatingIn ? (
        <CreatePullRequest
          computerId={chat.computerId}
          taskId={chat.taskId}
          repoId={creatingIn}
          open
          onClose={() => setCreatingIn(null)}
          onCreated={() => {
            setCreatingIn(null)
            rereadCreations()
            void store.refresh(chat.computerId, new Set([chat.taskId]))
          }}
        />
      ) : null}
    </>
  )
}

/** A long text of a state, in full. */
function DetailText({ children }: { children: string }) {
  return (
    <T tone="text2" selectable style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
      {children}
    </T>
  )
}
