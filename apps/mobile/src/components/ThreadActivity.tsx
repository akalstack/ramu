import { useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_GOAL_PREFERENCES } from '@ramu/shared/types'
import { View } from 'react-native'
import { helperActive } from '@ramu/shared/chat/helperPresentation'
import { failed } from '../runtime/feedback'
import { mobileThreadActivity } from '../runtime/threadActivity'
import type { ActivityKind } from '@ramu/shared/chat/threadActivity'
import { goalChipView } from '../runtime/goalChip'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStoreValue } from '../runtime/store'
import { useSay } from '../i18n'
import { space } from '../theme'
import { ClampedText, Sheet, T, type Icon } from './ui'
import { ActivityPill } from './ActivityPill'
import { StatusGlyph } from './StatusGlyph'
import { OverflowRow } from './OverflowRow'
import { ActivityList, ActivityRow, OfflineCard, WorkingSheet } from './ActivitySheets'
import { WorkingLine } from './WorkingLine'
import { Ellipsis, Hand, Hourglass, ListOrdered, Loader, Target, Users, WifiOff } from '../icons'

/** Pills the activity row shows before gathering the rest under "N more": enough for the usual goal, queue and agents. */
const MAX_PILLS = 4

/** The desktop's chip order: what needs the person, the goal, the agents, then (after the tools) the queue. */
const PILL_ORDER: ActivityKind[] = ['connection', 'input', 'provider', 'goal', 'helpers', 'working', 'queue']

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
import { InputRequests } from './InputRequests'
import { GoalQueueTray, type QueuedEdit } from './Composer'
import { confirmClearGoal } from './confirmClearGoal'
import { GoalSheet } from './GoalSheet'
import { moveQueued } from '../runtime/queueOrder'
import { oneLine, queuedText } from '@ramu/shared/chat/queueActions'
import { showError } from '../runtime/toast'
import { LimitTray } from './LimitTray'
export function ThreadActivity({
  chat,
  actions = [],
  leading,
  children,
  inlineStatus,
  onEditQueued,
  onShowRequest,
  onShowGoal,
}: {
  chat: Chat
  /**
   * Brings the thread's own request card into view and says whether it found one. The transcript's card is where a
   * request is answered, so the pill points at it instead of opening a second copy; without a card it opens the sheet.
   */
  onShowRequest?: () => boolean
  /**
   * Opens the thread's goal sheet, as the desktop's goal strip opens its details, and says whether it did. Without it the goal opens in this row's own sheet.
   */
  onShowGoal?: () => boolean
  /** Takes a queued message back into the composer to change it. */
  onEditQueued?: QueuedEdit
  children?: ReactNode
  /** The screen shows the turn's status at the end of the transcript, as the desktop does, so the row leaves it out. */
  inlineStatus?: boolean
  /** Status pills (computer, browser) that sit first in the row and manage their own visibility. */
  leading?: ReactNode
  actions?: { label: string; icon: Icon; onPress(): void }[]
}) {
  // Only what it draws, for this thread's host; a tap reads the store as it is then.
  const latest = useLatestStore()
  const say = useSay()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  // Opening the app or changing networks reconnects first; only a host that did not answer is offline.
  const connecting = useStoreValue(
    (store) => store.computers?.find((host) => host.id === chat.computerId)?.status === 'connecting',
  )
  const maxTurns = useStoreValue((store) => store.appPreferences?.[chat.computerId]?.goals?.maxTurns)
  const activity = mobileThreadActivity(chat, online)
  // As the desktop's tray: a steer waits in the transcript after the latest tool call, so only queued messages count.
  const queued = chat.queue.filter((message) => message.mode !== 'steer')
  const [opened, setOpened] = useState<ActivityKind | 'more' | null>(null)
  // Reached from the "N more" list, so the sheet has a way back to it instead of only closing.
  const [fromMore, setFromMore] = useState(false)
  const runningAgents = activity.helpers.filter(helperActive).length
  // Every sub-agent the thread has had, listed and counted as the desktop's agents chip does.
  const everyHelper = activity.groups.flatMap((group) => group.agents)
  const waitingAgents = activity.helpers.some((task) => helperActive(task) && task.waitingFor === 'input')
  /** Whether a sheet still has something to show: answered questions, a cleared goal or finished agents leave none. */
  const present = (kind: ActivityKind | 'more'): boolean =>
    kind === 'working' || kind === 'more'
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
  // A sheet whose last item went (the last question answered, the goal cleared, the queue sent) closes by itself,
  // rather than staying open on nothing.
  const emptied = opened !== null && !present(opened)
  useEffect(() => {
    if (emptied) setOpened(null)
  }, [emptied])
  const primary = activity.model.primary
  // The goal is a compact chip: its status glyph, "Goal" and one word for a state that is not running.
  const goalChip = activity.model.goalState ? goalChipView(activity.model.goalState) : null
  if (!primary && !actions.length && !children && !leading) return null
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
      goal: goalChip?.word ? `${say('Goal')} · ${say(goalChip.word)}` : say('Goal'),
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
  const primaryKind: ActivityKind | 'more' = primary ?? 'more'
  // Each thing keeps its own pill, most urgent first, as the desktop's chips do: a goal, the queue and the agents stay in
  // view. Only past MAX_PILLS does the rest gather under one "N more" pill, which opens all of them.
  // In the desktop's order: what needs the person first, then the goal and the agents, then the thread's tools (browser,
  // computer, servers and terminals, passed in), and the queue last.
  const ordered = [
    ...new Set<ActivityKind>([
      ...(primary && primary !== 'working' ? [primary] : []),
      ...activity.model.secondary.filter((kind) => kind !== 'working'),
    ]),
  ]
    // As the desktop's chip: agents at work. Finished ones are in the conversation, where each was started.
    .filter((kind) => kind !== 'helpers' || runningAgents > 0)
    .sort((a, b) => PILL_ORDER.indexOf(a) - PILL_ORDER.indexOf(b))
  const folded = ordered.length > MAX_PILLS ? ordered.length - (MAX_PILLS - 1) : 0
  // The working line before these pills says what the agent is doing, compaction included.
  const kinds: (ActivityKind | 'more')[] = folded ? [...ordered.slice(0, MAX_PILLS - 1), 'more'] : ordered
  const goalNeedsYou = goalChip?.status === 'needs-you'
  const pill = (kind: ActivityKind | 'more') => (
    <ActivityPill
      key={kind}
      icon={KIND_ICON[kind]}
      lead={kind === 'goal' && goalChip ? <StatusGlyph status={goalChip.status} size={12} label={null} /> : undefined}
      accessibilityLabel={kind === 'goal' && chat.goal ? `${label(kind)}: ${chat.goal.objective}` : undefined}
      label={kind === 'more' ? say('{0} more', { 0: folded }) : label(kind)}
      count={kind === 'queue' ? queued.length : undefined}
      state={
        kind === 'input' || (kind === 'helpers' && waitingAgents) || (kind === 'goal' && goalNeedsYou)
          ? 'needs-you'
          : kind === 'helpers' && runningAgents
            ? 'live'
            : undefined
      }
      // A goal waiting on the person wears the same amber as anything else that does.
      tone={
        kind === 'connection' ? 'off' : kind === 'provider' || (kind === 'goal' && goalNeedsYou) ? 'attention' : 'quiet'
      }
      emphasis={kind === primaryKind}
      onPress={() => {
        if (kind === 'input' && onShowRequest?.()) return
        if (kind === 'goal' && onShowGoal?.()) return
        setFromMore(false)
        setOpened(kind)
      }}
    />
  )
  return (
    <>
      <OverflowRow
        contentContainerStyle={{ alignItems: 'center', paddingHorizontal: space.s }}
        accessibilityLabel={say('Thread activity')}
        style={{ flexGrow: 0, marginTop: space.xs }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {inlineStatus ? null : <WorkingLine chat={chat} onPress={() => setOpened('working')} />}
          {kinds.filter((kind) => kind !== 'queue' && kind !== 'more').map(pill)}
          {leading}
          {children}
          {actions.map(({ label, icon, onPress }) => (
            <ActivityPill key={label} icon={icon} label={label} accessibilityLabel={label} iconOnly onPress={onPress} />
          ))}
          {kinds.filter((kind) => kind === 'queue' || kind === 'more').map(pill)}
        </View>
      </OverflowRow>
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
        {(opened === 'more' || opened === 'connection') && !online ? (
          <OfflineCard chat={chat} onDone={() => setOpened(null)} />
        ) : null}
        {opened === 'more' ? (
          <View style={{ paddingTop: online ? 0 : space.m }}>
            <ActivityList>
              {(['input', 'provider', 'goal', 'queue', 'helpers'] as const).filter(present).map((kind) => (
                <ActivityRow
                  key={kind}
                  icon={KIND_ICON[kind]}
                  tone={kind === 'input' || kind === 'provider' ? 'attention' : 'quiet'}
                  title={label(kind)}
                  detail={detailOf(kind)}
                  onPress={() => {
                    if (kind === 'goal' && onShowGoal) {
                      setOpened(null)
                      // Once this sheet has gone: iOS shows no sheet over another.
                      setTimeout(() => onShowGoal(), 350)
                      return
                    }
                    setFromMore(true)
                    setOpened(kind)
                  }}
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
        {opened === 'input' ? <InputRequests chat={chat} /> : null}
        {(opened === 'goal' || opened === 'queue') && !online ? (
          <View style={{ padding: space.m }}>
            <T tone="text2">{say('Reconnect to use these controls.')}</T>
            {opened === 'goal' ? (
              <ClampedText text={chat.goal?.objective ?? ''} />
            ) : (
              queued.map((q) => (
                <T key={q.id} numberOfLines={1}>
                  {oneLine(queuedText(q, say))}
                </T>
              ))
            )}
          </View>
        ) : null}
        {online && opened === 'goal' && chat.goal ? (
          <GoalSheet
            goal={chat.goal}
            onToggle={() => latest().toggleGoal(chat.id)}
            onClear={() => confirmClearGoal(say, () => latest().clearGoal(chat.id))}
            defaultLimit={maxTurns ?? DEFAULT_GOAL_PREFERENCES.maxTurns}
            onLimit={(limit) => latest().setGoalLimit(chat.id, limit)}
          />
        ) : null}
        {online && opened === 'queue' ? (
          <GoalQueueTray
            goal={null}
            queue={queued}
            computerId={chat.computerId}
            paused={chat.queuePaused}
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
                    void latest()
                      .invoke(chat.computerId, 'agent.reorderQueued', chat.sessionId!, order)
                      .then(() => latest().refresh(chat.computerId))
                      .catch((error) => showError(error instanceof Error ? error.message : String(error)))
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
            <LimitTray chatId={chat.id} />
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
