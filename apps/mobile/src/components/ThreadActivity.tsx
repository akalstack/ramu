import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { helperActive } from '@ramu/shared/chat/helperPresentation'
import { failed } from '../runtime/feedback'
import { mobileThreadActivity } from '../runtime/threadActivity'
import type { ActivityKind } from '@ramu/shared/chat/threadActivity'
import { goalChipView } from '../runtime/goalChip'
import type { Chat } from '../runtime/types'
import { chipRow } from '../runtime/chipRow'
import { afterDismissals } from '../runtime/presentation'
import { useLatestStore, useStoreValue } from '../runtime/store'
import { useSay } from '../i18n'
import { space } from '../theme'
import { CutText } from './CutText'
import { ClampedText } from './ClampedText'
import { Sheet, T, type Icon } from './ui'
import { ActivityPill, type RowChip } from './ActivityPill'
import { StatusGlyph } from './StatusGlyph'
import { OverflowRow } from './OverflowRow'
import { ActivityList, ActivityRow, OfflineCard, WorkingSheet } from './ActivitySheets'
import { WorkingLine } from './WorkingLine'
import { Ellipsis, Hand, Hourglass, ListOrdered, Loader, Target, Users, WifiOff } from '../icons'

const KIND_ICON: Record<ActivityKind | 'more', Icon> = {
  connection: WifiOff,
  input: Hand,
  provider: Hourglass,
  working: Loader,
  helpers: Users,
  goal: Target,
  queue: ListOrdered,
  more: Ellipsis,
}
import { HelperOpener, HelperRoster } from './Helpers'
import { LeaveSheet } from './ActionPlaceButton'
import { InputRequests } from './InputRequests'
import { GoalQueueTray, type QueuedEdit } from './Composer'
import { confirmClearGoal } from './confirmClearGoal'
import { GoalSheet } from './GoalSheet'
import { moveQueued } from '../runtime/queueOrder'
import { oneLine, queuedText, sendAllIds } from '@ramu/shared/chat/queueActions'
import { LimitTray } from './LimitTray'
export function ThreadActivity({
  chat,
  tools = [],
  inlineStatus,
  onEditQueued,
  onShowRequest,
  onShowGoal,
  openRequests = false,
}: {
  chat: Chat
  /**
   * Brings the thread's own request card into view and says whether it found one. The transcript's card is where a
   * request is answered, so the pill points at it instead of opening a second copy; without a card it opens the sheet.
   */
  onShowRequest?: () => boolean
  /** The thread was opened to answer its questions: they come up by themselves, once. */
  openRequests?: boolean
  /**
   * Opens the thread's goal sheet, as the desktop's goal strip opens its details, and says whether it did. Without it the goal opens in this row's own sheet.
   */
  onShowGoal?: () => boolean
  /** Takes a queued message back into the composer to change it. */
  onEditQueued?: QueuedEdit
  /** The screen shows the turn's status at the end of the transcript, as the desktop does, so the row leaves it out. */
  inlineStatus?: boolean
  /** The thread's tools in use (browser, computer, what it keeps running), each a chip among the row's own. */
  tools?: RowChip[]
}) {
  // Only what it draws, for this thread's host; a tap reads the store as it is then.
  const latest = useLatestStore()
  const say = useSay()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  // Opening the app or changing networks reconnects first; only a host that did not answer is offline.
  const connecting = useStoreValue(
    (store) => store.computers?.find((host) => host.id === chat.computerId)?.status === 'connecting',
  )
  const activity = mobileThreadActivity(chat, online)
  // As the desktop's tray: a steer waits in the transcript after the latest tool call, so only queued messages count.
  const queued = chat.queue.filter((message) => message.mode !== 'steer')
  const [opened, setOpened] = useState<ActivityKind | 'more' | null>(null)
  // Reached from the "N more" list, so the sheet has a way back to it instead of only closing.
  const [fromMore, setFromMore] = useState(false)
  const showRequests = useRef(openRequests)
  const waitingAnswer = activity.requests.length > 0
  useEffect(() => {
    if (!waitingAnswer || !showRequests.current) return
    showRequests.current = false
    setOpened('input')
  }, [waitingAnswer])
  const runningAgents = activity.helpers.filter(helperActive).length
  // Every sub-agent the thread has had, listed and counted as the desktop's agents chip does.
  const everyHelper = activity.groups.flatMap((group) => group.agents)
  const waitingAgents = activity.helpers.some((task) => helperActive(task) && task.waitingFor === 'input')
  /** Whether a sheet still has something to show: answered questions, a cleared goal or finished agents leave none. */
  const present = (kind: ActivityKind): boolean =>
    kind === 'working'
      ? true
      : kind === 'connection'
        ? !online
        : kind === 'helpers'
          ? runningAgents > 0
          : kind === 'input'
            ? !!activity.requests.length
            : kind === 'goal'
              ? !!chat.goal
              : kind === 'queue'
                ? !!queued.length
                : activity.model.primary === 'provider' || activity.model.secondary.includes('provider')
  const primary = activity.model.primary
  // The goal is a compact chip: its status glyph, "Goal" and one word for a state that is not running.
  const goalChip = activity.model.goalState && chat.goal ? goalChipView(activity.model.goalState, chat.goal) : null
  const label = (kind: ActivityKind | 'more'): string =>
    ({
      connection: connecting ? say('Connecting…') : say('Offline'),
      // Its amber badge says it waits on the person; the sheet lists each one, so the name carries no count.
      input: activity.requests.some((r) => r.kind === 'permission') ? say('Approval needed') : say('Questions'),
      provider: say('Waiting for limit reset'),
      working: chat.compacting ? say('Compacting context…') : say('Working'),
      // Fixed names, as the desktop's chips, so the row above the message box holds still as work starts and ends; a
      // count, the live dot or the amber badge beside them (see ActivityPill), and the sheet each opens says the rest.
      helpers: say('Agents'),
      goal: goalChip?.word ? `${say('Goal')} · ${say(goalChip.word, goalChip.values)}` : say('Goal'),
      queue: say('Queued'),
      more: say('More activity'),
    })[kind]
  /** One line under a row in the overview: what is waiting there, in the thread's own words. */
  const detailOf = (kind: ActivityKind): string | null =>
    kind === 'goal'
      ? (chat.goal?.objective ?? null)
      : kind === 'queue'
        ? (queued[0]?.text ?? null)
        : kind === 'input'
          ? say('Answer so the agent can continue')
          : kind === 'provider'
            ? say('Resumes on its own when the limit resets')
            : null
  const openKind = (kind: ActivityKind | 'more', back: boolean) => {
    setFromMore(back)
    setOpened(kind)
  }
  const goalNeedsYou = goalChip?.status === 'needs-you'
  const own = [
    ...new Set<ActivityKind>([
      ...(primary && primary !== 'working' ? [primary] : []),
      ...activity.model.secondary.filter((kind) => kind !== 'working'),
    ]),
  ]
    // As the desktop's chip: agents at work. Finished ones are in the conversation, where each was started.
    .filter((kind): kind is Exclude<ActivityKind, 'working'> => kind !== 'helpers' || runningAgents > 0)
    .map((kind): RowChip => ({
      key: kind,
      place: kind,
      needsYou:
        kind === 'connection' ||
        kind === 'input' ||
        (kind === 'goal' && goalNeedsYou) ||
        // What an agent asks is the questions chip's; its own chip stands in only when no request came with it.
        (kind === 'helpers' && waitingAgents && !activity.requests.length),
      icon: KIND_ICON[kind],
      lead: kind === 'goal' && goalChip ? <StatusGlyph status={goalChip.status} size={12} label={null} /> : undefined,
      accessibilityLabel: kind === 'goal' && chat.goal ? `${label(kind)}: ${chat.goal.objective}` : undefined,
      label: label(kind),
      detail: detailOf(kind),
      count: kind === 'queue' ? queued.length : undefined,
      state:
        kind === 'input' || (kind === 'helpers' && waitingAgents) || (kind === 'goal' && goalNeedsYou)
          ? 'needs-you'
          : kind === 'helpers' && runningAgents
            ? 'live'
            : undefined,
      // A goal waiting on the person wears the same amber as anything else that does.
      tone:
        kind === 'connection'
          ? 'off'
          : kind === 'provider' || (kind === 'goal' && goalNeedsYou)
            ? 'attention'
            : 'quiet',
      emphasis: kind === primary,
      onPress: () => {
        if (kind === 'input' && onShowRequest?.()) return
        if (kind === 'goal' && onShowGoal?.()) return
        openKind(kind, false)
      },
    }))
  // The working line before the chips says what the agent is doing, compaction included.
  const { shown, folded } = chipRow([...own, ...tools])
  // A sheet whose last item went (the last question answered, the goal cleared, the queue sent, nothing left behind
  // "N more") closes by itself, rather than staying open on nothing.
  const emptied = opened !== null && !(opened === 'more' ? folded.length : present(opened))
  useEffect(() => {
    if (emptied) setOpened(null)
  }, [emptied])
  /** Opens what a row behind "N more" stands for: in the same sheet with a way back, or in its own once this one went. */
  const openFolded = (chip: RowChip) => {
    const kind = own.find((entry) => entry === chip)?.place as ActivityKind | undefined
    if (kind && !(kind === 'goal' && onShowGoal)) return openKind(kind, true)
    setOpened(null)
    afterDismissals(() => chip.onPress?.())
  }
  return (
    <>
      {shown.length || (primary && !inlineStatus) ? (
        <OverflowRow
          contentContainerStyle={{ alignItems: 'center', paddingHorizontal: space.s }}
          accessibilityLabel={say('Thread activity')}
          style={{ flexGrow: 0, marginTop: space.xs }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {inlineStatus ? null : <WorkingLine chat={chat} onPress={() => setOpened('working')} />}
            {shown.map(({ key, place: _place, needsYou: _needsYou, detail: _detail, ...pill }) => (
              <ActivityPill key={key} {...pill} />
            ))}
            {folded.length ? (
              <ActivityPill
                icon={KIND_ICON.more}
                label={say('{0} more', { 0: folded.length })}
                accessibilityLabel={`${say('{0} more', { 0: folded.length })}, ${folded.map((chip) => chip.label).join(', ')}`}
                onPress={() => openKind('more', false)}
              />
            ) : null}
          </View>
        </OverflowRow>
      ) : null}
      <Sheet
        // Summaries and questions open as a sheet over the thread; the agents' long list gets the full screen.
        presentation={opened === 'helpers' ? 'screen' : 'sheet'}
        open={opened !== null}
        onClose={() => setOpened(null)}
        onBack={fromMore && opened !== null && opened !== 'more' ? () => setOpened('more') : undefined}
        title={
          opened === 'working'
            ? say('Working')
            : opened === 'connection'
              ? say('Connection')
              : opened === 'queue'
                ? say('Queued messages')
                : opened === 'goal'
                  ? say('Goal')
                  : opened
                    ? label(opened)
                    : ''
        }
      >
        {opened === 'working' ? <WorkingSheet chat={chat} onDone={() => setOpened(null)} /> : null}
        {opened === 'connection' && !online ? <OfflineCard chat={chat} onDone={() => setOpened(null)} /> : null}
        {opened === 'more' ? (
          <View style={{ paddingTop: space.m }}>
            <ActivityList>
              {folded.map((chip) => (
                <ActivityRow
                  key={chip.key}
                  icon={chip.icon}
                  tone={chip.tone}
                  title={chip.label}
                  detail={chip.detail}
                  actions={chip.trailing}
                  onPress={chip.onPress ? () => openFolded(chip) : undefined}
                />
              ))}
            </ActivityList>
          </View>
        ) : null}
        {opened === 'helpers' ? (
          // An agent opens on its own screen once this sheet has gone: iOS shows nothing pushed beneath a sheet.
          <HelperOpener.Provider
            value={(go) => {
              setOpened(null)
              setTimeout(go, 350)
            }}
          >
            <View style={{ padding: space.m }}>
              <HelperRoster agents={everyHelper} chat={chat} />
            </View>
          </HelperOpener.Provider>
        ) : null}
        {opened === 'input' ? (
          <LeaveSheet.Provider value={() => setOpened(null)}>
            <InputRequests chat={chat} />
          </LeaveSheet.Provider>
        ) : null}
        {(opened === 'goal' || opened === 'queue') && !online ? (
          <View style={{ padding: space.m }}>
            <T tone="text2">{say('Reconnect to use these controls.')}</T>
            {opened === 'goal' ? (
              <ClampedText text={chat.goal?.objective ?? ''} />
            ) : (
              queued.map((q) => <CutText key={q.id}>{oneLine(queuedText(q, say))}</CutText>)
            )}
          </View>
        ) : null}
        {online && opened === 'goal' && chat.goal ? (
          <GoalSheet
            goal={chat.goal}
            onToggle={() => latest().toggleGoal(chat.id)}
            onClear={() => confirmClearGoal(say, () => latest().clearGoal(chat.id))}
          />
        ) : null}
        {online && opened === 'queue' ? (
          <GoalQueueTray
            goal={null}
            queue={queued}
            computerId={chat.computerId}
            paused={chat.queuePaused}
            stopped={chat.queueStopped}
            steers={chat.queueSteers}
            onRemove={online ? (message) => latest().removeQueued(chat.id, message) : undefined}
            // Sending, steering and editing take the message out to the thread or the message box, so the sheet steps
            // aside for it; removing and reordering stay, since several may follow.
            onSendNow={
              online
                ? (message) => {
                    setOpened(null)
                    latest().sendQueuedNow(chat.id, message)
                  }
                : undefined
            }
            onSendAll={
              online && sendAllIds(chat.queue ?? []).length
                ? (kind) => {
                    setOpened(null)
                    latest().sendAllQueued(chat.id, kind)
                  }
                : undefined
            }
            onSteer={
              online
                ? (message) => {
                    setOpened(null)
                    latest().steerQueued(chat.id, message)
                  }
                : undefined
            }
            onEdit={
              online && onEditQueued
                ? {
                    ...onEditQueued,
                    open: (message) => {
                      setOpened(null)
                      onEditQueued.open(message)
                    },
                  }
                : undefined
            }
            onMove={
              online && chat.sessionId
                ? (id, delta) => {
                    const ids = chat.queue.map((message) => message.id)
                    const order = moveQueued(ids, ids, id, delta)
                    if (!order) return
                    latest().reorderQueued(chat.id, order)
                  }
                : undefined
            }
            running={chat.status === 'running'}
            onResumeQueue={
              online && chat.sessionId
                ? () => void latest().invoke(chat.computerId, 'agent.resumeQueue', chat.sessionId!).catch(failed)
                : undefined
            }
          />
        ) : null}
        {opened === 'provider' ? (
          online ? (
            <LimitTray chat={chat} onDone={() => setOpened(null)} />
          ) : (
            <T tone="text2" style={{ paddingHorizontal: space.l }}>
              {say('Reconnect to check the provider limit.')}
            </T>
          )
        ) : null}
      </Sheet>
    </>
  )
}
