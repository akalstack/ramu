import { knownProvider } from '../runtime/chatSettings'
import { memo, useEffect, useState, type ReactNode } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  CircleHelp,
  Clock,
  CloudOff,
  GitBranch,
  GitFork,
  GitPullRequest,
  Pin,
  RotateCcw,
  Sparkles,
  SquareTerminal,
} from '../icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { shortHostName } from '@ramu/shared/hostLabel'
import { TEXT_SCALE, font, space, useRowHeight, useTheme } from '../theme'
import { providerNames, type Chat } from '../runtime/types'
import { ago, useT, type Strings, useSay } from '../i18n'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { rowGoal } from '../runtime/rowGoal'
import { StatusGlyph } from './StatusGlyph'
import { ProviderIcon } from './Logos'
import { Row, T, paletteTone, tap } from './ui'
import { ChatActionsSheet, useChatCommands } from './ChatActions'
import { SwipeRow } from './SwipeRow'
import { useComputerUse } from '../runtime/computerUse'
import { Laptop, MessagesSquare, Monitor, Server, Smartphone } from '../icons'
import { useStore, useStoreValue } from '../runtime/store'
import { chatThreadsFoldedKey, type ChatRowThreads } from '../runtime/threadGroups'
import { Disclosure } from './Motion'
import { sameThread } from '../runtime/shareRows'
import { useMinute } from '../runtime/useMinute'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { pullRequestStageDetail } from '@ramu/shared/pullRequests'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import {
  rowEmphasis,
  rowStateWord,
  rowTitleBright,
  showsHost,
  showsStateWord,
  threadRowState,
  threadRowFact,
  threadRowPlace,
} from '@ramu/shared/chat/threadRowFact'
import { NO_PROJECT } from '@ramu/shared/types'
import { hostShape } from '@ramu/shared/deviceOs'
import { PullRequestGlyph } from './PullRequestParts'
import { ProjectIcon } from './ProjectIcon'
import { useOpenThread, useThreadPicker } from './paneContext'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { waitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { startedSplit } from '@ramu/shared/chat/startedThreads'
import { StartedSplit, useStartedCounts } from './StartedCounts'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'

/** A row's colour by how it reads (`rowEmphasis`), the same on its mark, its time and its word. */
const EMPHASIS_TONE = { ongoing: 'accent', held: 'accent', 'needs-you': 'need', failed: 'bad', quiet: 'text2' } as const
/** Waiting its turn is not done, so it keeps the running colour, drawn softer than work under way. */
const HELD_OPACITY = 0.7
const HOST_SHAPES = { computer: Monitor, laptop: Laptop, server: Server }

/** Each status's word on the detail line, and the full phrase VoiceOver reads. */
const SHORT = {
  working: ['threadWorking', 'threadWorkingFull'],
  goal: ['threadGoal', 'threadGoalFull'],
  'turn-limit': ['threadTurnLimit', 'threadTurnLimitFull'],
  approval: ['threadApproval', 'threadApprovalFull'],
  input: ['threadInput', 'threadInputFull'],
  limit: ['threadLimit', 'threadLimitFull'],
  failed: ['threadFailed', 'threadFailedFull'],
  stopped: ['threadStopped', 'threadStoppedFull'],
  finished: ['threadFinished', 'threadFinishedFull'],
} as const satisfies Record<string, readonly [keyof Strings, keyof Strings]>

/** A thread started by another sits this much further in per level, as on the desktop, up to `MAX_DEPTH` levels. */
const INDENT = 16
const MAX_DEPTH = 3

/** A thread under a chat keeps to one short line, so many of them still scan. */
const COMPACT_HEIGHT = 36

/** The round chat mark that leads a chat's row and no thread's, which is how the two are told apart at a glance. */
const CHAT_MARK = 32

/** How far a chat's threads sit in under it, to where its title starts, past the mark. */
export const CHAT_THREAD_INDENT = CHAT_MARK + space.m

/**
 * The quiet hairline under a chat's mark, beside every row listed under it, which says they belong to it, as
 * on the desktop. It never changes with a press or selection.
 */
export function ChatThreadGuide() {
  const { c } = useTheme()
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: space.l + CHAT_MARK / 2,
        top: 0,
        bottom: 0,
        width: 1,
        backgroundColor: c.line,
      }}
    />
  )
}

type ChatRowProps = {
  chat: Chat
  /** A recurring routine's older runs folded into this, its newest run. */
  earlierRuns?: number
  /** The list offers Select: while selecting, a tap picks the row instead of opening it. */
  selectable?: boolean
  /** Messages waiting to reach the host; `attention` when one was refused or may not have arrived. */
  queued?: { count: number; attention: boolean }
  /** How deep it sits under the threads that started it, as the desktop indents it. */
  depth?: number
  /** The list shows one host's threads, so its rows don't each repeat that host's name. */
  oneHost?: boolean
  /**
   * A conversation's row in the Chats section, which already says what it is: the row leaves its chat app's name out,
   * and its second line previews the latest message, as a messaging app's list does.
   */
  inChats?: boolean
  /**
   * A chat's threads listed under it: how many, whether they show and whether one needs the person. The chevron with
   * the count folds them away, remembered per chat on this phone.
   */
  threads?: ChatRowThreads
  /**
   * Listed under a chat in the Chats section, so the chat's guide runs beside it and the row keeps to one line: the
   * title, then where it stands.
   */
  underChat?: boolean
  /** Under a chat whose threads span projects, so the row says which is its own. */
  namesProject?: boolean
  /** Under a chat on another host than its own, so the row says which it runs on. */
  otherHost?: boolean
}

/** The list makes its rows' props again on every change, so a row compares what it draws, not the objects. */
const sameRow = (a: ChatRowProps, b: ChatRowProps) =>
  a.earlierRuns === b.earlierRuns &&
  a.selectable === b.selectable &&
  a.depth === b.depth &&
  a.oneHost === b.oneHost &&
  a.inChats === b.inChats &&
  a.underChat === b.underChat &&
  a.namesProject === b.namesProject &&
  a.otherHost === b.otherHost &&
  a.threads?.count === b.threads?.count &&
  a.threads?.open === b.threads?.open &&
  a.threads?.attention === b.threads?.attention &&
  !!a.threads?.more === !!b.threads?.more &&
  a.threads?.counts.working === b.threads?.counts.working &&
  a.threads?.counts.waiting === b.threads?.counts.waiting &&
  a.threads?.counts.needsYou === b.threads?.counts.needsYou &&
  a.queued?.count === b.queued?.count &&
  a.queued?.attention === b.queued?.attention &&
  sameThread(a.chat, b.chat)

/**
 * A thread or chat in a full-width list, as the standard two-line row, as the desktop's thread list reads: its title,
 * then its status glyph and age in one colour; under it its project and host, then its pull request or else its branch,
 * with where it stands as a coloured word (Working, Needs input…) and its small marks at the end. A chat leads with its
 * round mark; nothing leads a thread, so its title has its whole width. What the agent is on and what it said are read
 * in the thread.
 */
export const ChatRow = memo(function ChatRow({
  chat,
  selectable,
  earlierRuns,
  queued,
  depth = 0,
  oneHost,
  inChats = false,
  threads,
  underChat = false,
  namesProject = false,
  otherHost = false,
}: ChatRowProps) {
  const say = useSay()
  const { c, textSize } = useTheme()
  // At large text a long title takes two lines and the detail line wraps instead of cutting its facts off.
  const window = useWindowDimensions()
  const stacked = window.fontScale * TEXT_SCALE[textSize] >= 1.3
  // Under a chat the first level starts where the chat's title does.
  const indent = depth ? (underChat ? CHAT_THREAD_INDENT - INDENT : 0) + Math.min(depth, MAX_DEPTH) * INDENT : 0
  const openThread = useOpenThread()
  const [menu, setMenu] = useState(false)
  const commands = useChatCommands(chat)
  const strings = useT()
  useMinute()
  const { screens } = useComputerUse(chat.computerId, chat.taskId)
  // Unread, shared with the desktop: the computer keeps a "finished" notice until the chat is opened on any device.
  const unread = useStoreValue(
    ({ notices }) =>
      Boolean(chat.sessionId) &&
      (notices[chat.computerId] ?? []).some((n) => n.sessionId === chat.sessionId && n.kind === 'done'),
  )
  const status = chat.pending
    ? null
    : threadStatus(chat, unread && (chat.status === 'idle' || chat.status === 'ready-for-review'), rowGoal(chat))
  // Only a host that cannot be reached marks its rows Offline. One still connecting after the app opens is said once,
  // by the sync pill above the list; every row saying Offline for those seconds read as all of them being down.
  const hostState = useStoreValue(({ computers }) => computers.find((pc) => pc.id === chat.computerId)?.status)
  const online = hostState === 'online' || hostState === 'connecting'
  const selection = useThreadSelection()
  // Beside an open thread, a row opens its thread in place of that one, and the open thread's row stays marked.
  const picker = useThreadPicker()
  const open = picker?.openId === chat.id
  const selecting = !!selectable && selection.on && !chat.pending
  const picked = selecting && selection.ids.has(chat.id)
  // While its agent waits on threads still at work it names them or counts them, in the colour of what they ask.
  const waits = status ? waitedThreadsLine(threadLifecycle(chat, rowGoal(chat)).waiting, chat.waitingOn) : null
  // A chat running threads says how many work, wait and need the person, rather than naming the one it waits on.
  const conversation = isConversation(chat)
  const started = useStartedCounts(chat, conversation)
  // The threads listed under the row are what it counts, as on the desktop.
  const counts = threads?.counts ?? started
  const split = conversation && !selecting ? startedSplit(counts) : []
  const store = useStore()
  const threadsLabel = threads
    ? say(threads.open ? 'Hide {0} threads it started' : 'Show {0} threads it started', { 0: threads.count })
    : null
  const toggleThreads = () =>
    threads && store.setDraft(chatThreadsFoldedKey(chat.computerId, chat.taskId), threads.open ? '1' : '0')
  // A wait for the host names what it waits for and its place in line, so it is worded from its values.
  const [shortText, fullText] = !status
    ? []
    : waits
      ? [say(waits.text, waits.values), say(waits.text, waits.values)]
      : status.kind === 'waiting' || status.kind === 'checks' || status.kind === 'paused' || status.kind === 'blocked'
        ? [say(rowStateWord(status), status.values), say(status.full, status.values)]
        : [strings[SHORT[status.kind][0]], strings[SHORT[status.kind][1]]]
  const working = status?.kind === 'working' || status?.kind === 'goal'
  // Agents and the commands the agent waits on (a test run, a build) both hold the thread, but are different things:
  // the commands are counted with the terminals.
  const waitedCommands = chat.helperSummary?.commands ?? 0
  const helpers = Math.max(0, (chat.helperSummary?.active ?? 0) - waitedCommands)
  const emphasis = chat.pending ? 'quiet' : rowEmphasis(status, waits)
  const tone = EMPHASIS_TONE[emphasis]
  const soft = emphasis === 'held' ? { opacity: HELD_OPACITY } : null
  // Where it stands, as a coloured word at the end of the row's last line; a thread that finished and was
  // seen has nothing to report, and unread shows in its title's weight.
  // A new thread whose host is reachable is being started there, not waiting.
  // A thread waiting its turn, or on threads it started, says it with its mark alone (whose label gives its place in
  // line or what it waits on), so a list of waiting threads does not repeat one word; one asking you or failed says it.
  const stateWord =
    showsStateWord(status) && !(waits ? waits.tone === 'quiet' : status.kind === 'waiting') ? shortText! : null
  const word = chat.pending ? say(hostState === 'online' ? 'Starting…' : 'Waiting to send') : stateWord
  const wordTone = chat.pending ? (hostState === 'online' ? 'run' : 'text2') : working ? 'run' : tone
  // Waiting its turn: the running colour, softened.
  const wordSoft = !chat.pending && emphasis === 'held' ? { opacity: HELD_OPACITY } : null
  // The one fact after the project, the same rule as the desktop's rows: its pull request, else a branch whose name
  // says more than the title.
  const fact = threadRowFact({ pullRequest: chat.pullRequest, branch: chat.branch, title: chat.title })
  const pr = chat.pullRequest ?? null
  // Where its pull request stands is the glyph's colour, with the words for VoiceOver.
  const prLabel = pr
    ? say('Pull request #{0}: {1}', { 0: pr.number, 1: pullRequestStageDetail(pr, say) }) +
      (pr.otherCount ? `. ${say('{0} more linked pull requests', { 0: pr.otherCount })}` : '')
    : null
  const prGlyph = pr ? (
    <PullRequestGlyph
      pr={pr}
      state={taskPullRequestState(pr)}
      size={11}
      color={c[paletteTone(taskPullRequestState(pr).tone)]}
    />
  ) : null
  // Where it runs: the project, then the host when the list mixes several. A chat has no project, so its host is its
  // place and it always names it. A host that cannot be reached says so beside its name.
  const hostName = useStoreValue(({ computers }) =>
    inChats || (showsHost(computers.length) && !oneHost)
      ? computers.find((pc) => pc.id === chat.computerId)?.name
      : undefined,
  )
  const hostSystem = useStoreValue(({ computers }) => computers.find((pc) => pc.id === chat.computerId)?.system)
  const HostIcon = HOST_SHAPES[hostShape(hostSystem, hostName ?? '')]
  // A chat app's conversation thread, outside any project, is named by its app; under Chats its group names it.
  const projectName = threadRowPlace({
    project: useStoreValue(
      ({ projects }) => projects.find((p) => p.computerId === chat.computerId && p.id === chat.projectId)?.name,
    ),
    channel: chat.channel?.name,
    inChats,
  })
  // A chat leading threads gives the room to its status line, so with one host it leaves the host out.
  const severalHosts = useStoreValue(({ computers }) => showsHost(computers.length))
  const placeHost = !split.length || severalHosts ? hostName : undefined
  const hostPart = [placeHost ? shortHostName(placeHost) : '', online ? '' : strings.offline]
    .filter(Boolean)
    .join(' · ')
  // One quiet word beside a one-line row's title: the host when the thread runs elsewhere than its chat, else its
  // project when the chat's threads span several.
  const beside = otherHost ? hostName && shortHostName(hostName) : namesProject ? projectName : undefined
  const where = [projectName ?? (inChats ? '' : say('No project')), hostPart].filter(Boolean).join(' · ')
  // Every agent that has worked here, named to VoiceOver only: the desktop's thread list draws no agent marks, and the
  // same mark on every row said nothing.
  const provider = knownProvider(chat)
  const allAgents = chat.providers?.length ? chat.providers : provider ? [provider] : []
  // The owner's direct-message thread with a chat app stays while the app is linked, so it swipes to nothing.
  const kept = !!chat.channel?.kept && !commands.archived && !commands.done
  const actions =
    chat.pending || commands.viewOnly || selecting || kept
      ? []
      : [
          // A chat is talked to, never finished, so it swipes to Archive only, as its menu offers.
          ...(isConversation(chat)
            ? []
            : [
                {
                  icon: commands.done ? RotateCcw : Check,
                  label: say(commands.done ? 'Reopen' : 'Mark done'),
                  color: c.primary,
                  onPress: () => void commands.toggleDone(),
                  removes: true,
                },
              ]),
          {
            icon: commands.archived ? ArchiveRestore : Archive,
            label: commands.archived ? say('Unarchive') : say('Archive'),
            color: c.need,
            onPress: () => void commands.toggleArchive(),
            removes: true,
          },
        ]
  // Bright while it is not done (at work, waiting its turn, asking or failed) and dim once it ended, as on the desktop;
  // unread is a heavier title, never brightness.
  const titleLine = (
    <>
      <T
        // A thread under a chat reads quieter than the chat above it.
        size={underChat ? font.control : font.body}
        weight={unread ? '600' : underChat && emphasis !== 'needs-you' && emphasis !== 'failed' ? '400' : '500'}
        tone={rowTitleBright(emphasis) ? undefined : 'text2'}
        numberOfLines={stacked ? 2 : 1}
        style={{ flex: 1 }}
      >
        {chat.title}
      </T>
      {provider ? (
        <View accessible accessibilityLabel={providerNames[provider]} style={{ opacity: 0.8 }}>
          <ProviderIcon provider={provider} size={12} />
        </View>
      ) : null}
    </>
  )
  // The mark alone: the thread opens on its notice, with Stop and the screen, when it matters.
  const screenMarks = (online ? screens : []).map(({ runtime }) => {
    const ScreenIcon = isTestDevice(runtime.id) ? Smartphone : Monitor
    return (
      <ScreenIcon key={runtime.id} size={13} color={c.need} accessibilityLabel={say(screenWords(runtime.id).access)} />
    )
  })
  // What the row's state icon says, as on the desktop (`threadRowState`). A thread leads with it in a column that
  // keeps its width when empty; unread is the title's weight, never this icon.
  const rowState = chat.pending
    ? null
    : threadRowState({ status, waits, pullRequest: chat.pullRequest, done: commands.done })
  const pullState = rowState === 'checks-failed' || rowState === 'checks-running'
  const GlyphIcon = rowState === 'needs-you' ? CircleHelp : pullState ? GitPullRequest : Check
  const statusMark = chat.pending ? (
    <Clock size={13} color={c.text2} />
  ) : rowState === 'running' || rowState === 'failed' || rowState === 'held' || rowState === 'waiting-threads' ? (
    <StatusGlyph
      status={rowState === 'held' || rowState === 'waiting-threads' ? 'idle' : rowState}
      waiting={rowState === 'waiting-threads'}
      held={rowState === 'held' || rowState === 'waiting-threads'}
      goal={status?.kind === 'goal'}
      label={fullText ?? say('Agent working')}
    />
  ) : rowState ? (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        rowState === 'needs-you'
          ? (fullText ?? say('Needs you'))
          : rowState === 'checks-failed'
            ? say('Checks failed')
            : rowState === 'checks-running'
              ? say('Checks running')
              : say('Done')
      }
      style={rowState === 'done' ? { opacity: 0.55 } : null}
    >
      <GlyphIcon
        size={14}
        color={
          rowState === 'needs-you'
            ? c.need
            : rowState === 'checks-failed'
              ? c.bad
              : rowState === 'checks-running'
                ? c.need
                : c.text2
        }
        strokeWidth={rowState === 'done' ? 1.8 : 2}
      />
    </View>
  ) : null
  // A thread leads with its state; a chat, led by its mark, ends its first line with it.
  const leadsState = !conversation && !selecting && !underChat
  // A thread at work says how long its turn has run; every other row says when it last moved.
  const time = chat.pending ? null : working && online ? (
    chat.turnStartedAt ? (
      <RunTime since={chat.turnStartedAt} tone={tone} goal={status?.kind === 'goal'} />
    ) : null
  ) : (
    <T size={font.caption} tone={tone} style={[{ fontVariant: ['tabular-nums'] }, soft]}>
      {ago(chat.lastActiveAt)}
    </T>
  )
  // On one line, one word takes the time's place when the row is neither simply working nor finished.
  const endWord = !working && !chat.pending ? word : null
  // A chat's second line, as on the desktop: its status word, then what it asks, the step it is on or else its latest
  // message, with its host at the end. A host too old to send the preview gives the reply the phone read itself.
  const height = useRowHeight(underChat ? COMPACT_HEIGHT : ROW_HEIGHT.phone)
  // Where it stands goes at the end of the last line, so the title keeps the width of its line.
  const badges = (
    <>
      {split.length ? (
        <StartedSplit counts={counts} />
      ) : word ? (
        <T
          size={font.caption}
          weight="500"
          tone={wordTone}
          numberOfLines={1}
          // A waited thread's title gives way before the marks after it; other words keep their width.
          style={[waits ? { flexShrink: 1, minWidth: 0 } : { flexShrink: 0 }, wordSoft]}
        >
          {word}
        </T>
      ) : null}
      {helpers ? (
        <Fact
          icon={<Bot size={11} color={chat.helperSummary?.waiting ? c.need : c.text2} />}
          label={say(helpers === 1 ? '1 agent at work' : '{0} agents at work', { 0: helpers })}
        >
          {String(helpers)}
        </Fact>
      ) : null}
      {waitedCommands ? (
        <Fact
          icon={<SquareTerminal size={11} color={c.text2} />}
          label={say(waitedCommands === 1 ? '1 command running' : '{0} commands running', {
            0: waitedCommands,
          })}
        >
          {String(waitedCommands)}
        </Fact>
      ) : null}
      {queued ? (
        <Fact
          tone={queued.attention ? 'need' : 'text2'}
          icon={<Clock size={11} color={queued.attention ? c.need : c.text2} />}
          label={say(queued.count === 1 ? '1 message waiting to send' : '{0} messages waiting to send', {
            0: queued.count,
          })}
        >
          {String(queued.count)}
        </Fact>
      ) : null}
      {threads && !selecting ? (
        // Its own target at the end of the row, so a tap on the rest of the row still opens the chat.
        <Pressable
          accessible={false}
          onPress={() => {
            tap()
            toggleThreads()
          }}
          hitSlop={{ top: 14, bottom: 14, left: 8, right: 12 }}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            flexShrink: 0,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              backgroundColor: c.fill,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Disclosure open={threads.open} size={13} color={threads.attention ? c.need : c.text2} />
          </View>
        </Pressable>
      ) : null}
    </>
  )
  return (
    <>
      <SwipeRow actions={actions} background={c.window} fullSwipe>
        <Row
          onLongPress={
            chat.pending
              ? undefined
              : () => {
                  tap()
                  if (selecting) threadSelection.toggle(chat.id)
                  else setMenu(true)
                }
          }
          onPress={() => {
            if (!selecting) return openThread(chat.id)
            tap()
            threadSelection.toggle(chat.id)
          }}
          accessibilityState={
            selecting
              ? { selected: picked }
              : { ...(open ? { selected: true } : null), ...(threads ? { expanded: threads.open } : null) }
          }
          accessibilityActions={
            threadsLabel && !selecting ? [{ name: 'toggleThreads', label: threadsLabel }] : undefined
          }
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'toggleThreads') toggleThreads()
          }}
          style={[
            {
              ...(stacked ? { minHeight: height } : { height }),
              // A one-line row is shorter than a list row's least height.
              ...(underChat ? { minHeight: height } : null),
              paddingVertical: underChat ? 2 : 8,
              ...(indent ? { paddingLeft: space.l + indent } : null),
            },
            open ? { backgroundColor: c.accentSoft } : null,
          ]}
          accessibilityLabel={[
            conversation ? say('Chat') : null,
            chat.title,
            fullText ?? (chat.pending ? word : null),
            split.map((part) => say(part.text, part.values)).join(' · '),
            !online ? strings.threadOffline : null,
            where,
            fact?.kind === 'branch' ? fact.branch : null,
            prLabel,
            allAgents.map((provider) => providerNames[provider]).join(', '),
          ]
            .filter(Boolean)
            .join(', ')}
        >
          {/* A chat's mark, which the selection circle replaces while selecting; a thread leads with nothing but that
              circle, as in a mail list. */}
          {selecting || conversation ? (
            <View
              style={{
                width: conversation ? CHAT_MARK : 16,
                height: conversation ? CHAT_MARK : undefined,
                minHeight: 20,
                borderRadius: CHAT_MARK / 2,
                backgroundColor: selecting ? 'transparent' : c.fill,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selecting ? (
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    borderWidth: picked ? 0 : 1.5,
                    borderColor: c.line2,
                    backgroundColor: picked ? c.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {picked ? <Check size={12} color={c.primaryInk} strokeWidth={3} /> : null}
                </View>
              ) : (
                <MessagesSquare size={16} color={c.text2} strokeWidth={1.8} />
              )}
            </View>
          ) : null}
          {leadsState ? (
            <View style={{ width: 20, minHeight: 20, alignItems: 'center', justifyContent: 'center' }}>
              {statusMark}
            </View>
          ) : null}
          {underChat ? (
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {/* The state leads, in a column of its own, so a run of rows is read down one edge. */}
              <View style={{ width: 14, alignItems: 'center' }}>{statusMark}</View>
              {titleLine}
              {beside ? (
                <T size={font.caption} tone="text2" numberOfLines={1} style={{ maxWidth: '30%' }}>
                  {beside}
                </T>
              ) : null}
              {queued ? (
                <Fact
                  tone={queued.attention ? 'need' : 'text2'}
                  icon={<Clock size={11} color={queued.attention ? c.need : c.text2} />}
                  label={say(queued.count === 1 ? '1 message waiting to send' : '{0} messages waiting to send', {
                    0: queued.count,
                  })}
                >
                  {String(queued.count)}
                </Fact>
              ) : null}
              {screenMarks}
              {chat.pinnedAt !== null ? <Pin size={11} color={c.text2} /> : null}
              {prGlyph ? (
                <View accessible accessibilityRole="image" accessibilityLabel={prLabel!}>
                  {prGlyph}
                </View>
              ) : null}
              {endWord ? (
                <T
                  size={font.caption}
                  weight="500"
                  tone={wordTone}
                  numberOfLines={1}
                  style={[{ maxWidth: '45%', flexShrink: 0 }, wordSoft]}
                >
                  {endWord}
                </T>
              ) : (
                time
              )}
            </View>
          ) : (
            <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {titleLine}
                {screenMarks}
                {/* The same marks as the desktop sidebar: folded routine runs, who started it, a review, a title on its way. */}
                {earlierRuns ? (
                  <T
                    size={font.caption}
                    tone="text2"
                    accessibilityLabel={say('{0} earlier runs', { 0: earlierRuns })}
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {`+${earlierRuns}`}
                  </T>
                ) : null}
                {/* Under the thread that started it, the indent already says where it came from. */}
                {chat.startedFrom && !depth ? (
                  <GitFork size={12} color={c.text2} accessibilityLabel={threadOriginLabel(chat.startedFrom, say)} />
                ) : null}
                {chat.titleGenerationState === 'pending' ? (
                  <Sparkles
                    size={12}
                    color={c.text2}
                    accessibilityLabel={isConversation(chat) ? say('Naming chat') : say('Naming thread')}
                  />
                ) : null}
                {chat.pinnedAt !== null ? <Pin size={11} color={c.text2} /> : null}
                {leadsState ? null : statusMark}
                {time}
              </View>
              {/* One line under the title on every row, so the list keeps one rhythm: its project and host, then one fact
                  (its pull request, else its branch), and where it stands at the end. A chat has no project: its host,
                  with its mark, takes that place. A thread outside any project leaves the project out. */}
              {
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {[
                      projectName || hostPart ? (
                        <Fact
                          key="project"
                          size={font.control}
                          icon={
                            projectName && chat.projectId !== NO_PROJECT ? (
                              <ProjectIcon
                                project={{ id: chat.projectId, name: projectName, computerId: chat.computerId }}
                                size={13}
                              />
                            ) : !online ? (
                              <CloudOff size={11} color={c.text2} />
                            ) : inChats && placeHost ? (
                              // A chat's place is its host: its mark sits where a thread's project icon does.
                              <HostIcon size={13} color={c.text2} strokeWidth={1.8} />
                            ) : undefined
                          }
                          // The project is read first, so it keeps its name and the fact after it is shortened instead;
                          // alone it takes the line up to the status word.
                          max={fact ? '45%' : undefined}
                          grow={!fact}
                        >
                          {[projectName, hostPart].filter(Boolean).join(' · ')}
                        </Fact>
                      ) : null,
                      fact?.kind === 'pull-request' ? (
                        <View
                          key="fact"
                          accessible
                          accessibilityLabel={prLabel ?? undefined}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, minWidth: 0 }}
                        >
                          {prGlyph}
                          <T
                            size={font.control}
                            tone={paletteTone(taskPullRequestState(fact.pullRequest).tone)}
                            numberOfLines={1}
                            style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}
                          >
                            {`#${fact.pullRequest.number}`}
                          </T>
                          {fact.pullRequest.otherCount ? (
                            <T size={font.caption} weight="600" tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                              {`+${fact.pullRequest.otherCount}`}
                            </T>
                          ) : null}
                        </View>
                      ) : fact?.kind === 'branch' ? (
                        <Fact key="fact" size={font.control} icon={<GitBranch size={11} color={c.text2} />} grow middle>
                          {fact.branch}
                        </Fact>
                      ) : null,
                    ]
                      .filter(Boolean)
                      .flatMap((part, index) =>
                        index
                          ? [
                              <T key={`dot${index}`} size={font.control} tone="text2">
                                ·
                              </T>,
                              part,
                            ]
                          : [part],
                      )}
                  </View>
                  {badges}
                </View>
              }
            </View>
          )}
        </Row>
      </SwipeRow>
      {underChat ? <ChatThreadGuide /> : null}
      {chat.pending ? null : (
        <ChatActionsSheet
          chat={chat}
          open={menu}
          onClose={() => setMenu(false)}
          {...(selectable ? { onSelect: () => threadSelection.start(chat.id) } : {})}
        />
      )}
    </>
  )
}, sameRow)

/** One fact on a thread's detail line: an optional small mark and a word or two. `grow` lets a long one take the spare width. */
function Fact({
  icon,
  label,
  tone = 'text2',
  size = font.caption,
  grow,
  max,
  middle,
  children,
}: {
  icon?: ReactNode
  label?: string
  tone?: 'accent' | 'need' | 'bad' | 'text2'
  size?: number
  grow?: boolean
  /** Keeps its words before the ones after it, up to this share of the line. */
  max?: `${number}%`
  /** Cuts the middle rather than the end, so a branch keeps its distinctive end. */
  middle?: boolean
  children: string
}) {
  return (
    <View
      accessible={!!label}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        flexShrink: grow ? 1 : 0,
        minWidth: 0,
        ...(max ? { maxWidth: max } : null),
      }}
    >
      {icon}
      <T size={size} tone={tone} numberOfLines={1} ellipsizeMode={middle ? 'middle' : 'tail'} style={{ flexShrink: 1 }}>
        {children}
      </T>
    </View>
  )
}

/**
 * How long the turn has run, in whole minutes ("4m", "1h 5m"): one update a minute keeps a list of working threads from
 * redrawing every second. While a goal is active it is the goal's time, which runs on across its turns.
 */
function RunTime({ since, tone, goal }: { since: number; tone: 'accent' | 'need' | 'bad' | 'text2'; goal: boolean }) {
  const say = useSay()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    // Each minute as it passes since the start, from the start as it is now: a new turn, or a reopened app, reads its
    // own time at once instead of the last one counted.
    setNow(Date.now())
    let timer: ReturnType<typeof setInterval> | undefined
    const first = setTimeout(
      () => {
        setNow(Date.now())
        timer = setInterval(() => setNow(Date.now()), 60_000)
      },
      60_000 - (Math.max(0, Date.now() - since) % 60_000),
    )
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [since])
  const minutes = Math.max(0, Math.floor((now - since) / 60_000))
  const text = minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return (
    <T
      size={font.caption}
      tone={tone}
      style={{ fontVariant: ['tabular-nums'] }}
      accessibilityLabel={workingHeadline(say, { elapsed: text, goal })}
    >
      {text}
    </T>
  )
}
