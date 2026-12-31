import type { ChannelKind } from '@ramu/shared/types/channels'
import { useRouter } from 'expo-router'
import { isRoutingStart } from '../runtime/routingStarts'
import { knownProvider } from '../runtime/chatSettings'
import { memo, useState, type ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  Clock,
  CloudOff,
  GitBranch,
  GitFork,
  Pin,
  PinOff,
  RotateCcw,
  Sparkles,
  SquareTerminal,
} from '../icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { sendMarkDelay, type WaitingSends } from '@ramu/shared/chat/waitingSend'
import { shortHostName } from '@ramu/shared/hostLabel'
import { TEXT_SCALE, font, space, useRowHeight, useTheme } from '../theme'
import { providerNames, type Chat } from '../runtime/types'
import { useT, useSay } from '../i18n'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { ProviderIcon } from './Logos'
import { Row, T, paletteTone, tap } from './ui'
import { ChatActionsSheet, useChatCommands } from './ChatActions'
import { SwipeRow } from './SwipeRow'
import { useComputerUse } from '../runtime/computerUse'
import { Laptop, Monitor, Server, Smartphone } from '../icons'
import { useStoreValue } from '../runtime/store'
import { boardSummary } from '../runtime/startedSummary'
import { sameThread } from '../runtime/shareRows'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import { outboxNeedsPerson } from '../runtime/waitingOutbox'
import { useMinute } from '../runtime/useMinute'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import {
  otherOpenPullRequests,
  pullRequestTotalsText,
  pullRequestRowMark,
  pullRequestRowText,
  taskPullRequestState,
} from '@ramu/shared/pullRequestState'
import { rowTitleBright, showsHost, threadRowFact, threadRowPlace } from '@ramu/shared/chat/threadRowFact'
import { hostShape } from '@ramu/shared/deviceOs'
import { PullRequestGlyph, PullRequestStateMark } from './PullRequestParts'
import { RowMark } from './ThreadMark'
import { ThreadRowMark, ThreadRowTime, useThreadRowState } from './ThreadRowState'
import { useOpenThread, useThreadPicker } from './paneContext'
import { SummaryLine, useChatThreadsStatus } from './StartedCounts'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'

const DONE_OPACITY = 0.6
const HOST_SHAPES = { computer: Monitor, laptop: Laptop, server: Server }

/** What leads every row, a project's board or a thread's repository icon, which is how the two are told apart. */
export const ROW_MARK = 32

/** How far in a row's title starts, past its mark. */
export const ROW_TITLE_INDENT = ROW_MARK + space.m

type ChatRowProps = {
  chat: Chat
  /** A recurring routine's older runs folded into this, its newest run. */
  earlierRuns?: number
  /** The list offers Select: while selecting, a tap picks the row instead of opening it. */
  selectable?: boolean
  /** Its messages that have not reached the host; the row says so once that has lasted, or needs the person. */
  queued?: WaitingSends
  /** The list shows one host's threads, so its rows don't each repeat that host's name. */
  oneHost?: boolean
  /**
   * A conversation's row in the Chats section, which already says what it is: the row leaves its chat app's name out,
   * and its second line previews the latest message, as a messaging app's list does.
   */
  inChats?: boolean
  /**
   * In its chat's Threads list, which already says who started it, so the row leaves that mark out. Threads at work and
   * in line share a group there, so each says which it is in words, not by its mark alone.
   */
  inBoard?: boolean
  /** The chat app this conversation is in, whose logo it shows. */
  appKind?: ChannelKind | undefined
}

/** The list makes its rows' props again on every change, so a row compares what it draws, not the objects. */
const sameRow = (a: ChatRowProps, b: ChatRowProps) =>
  a.earlierRuns === b.earlierRuns &&
  a.selectable === b.selectable &&
  a.oneHost === b.oneHost &&
  a.inChats === b.inChats &&
  a.inBoard === b.inBoard &&
  a.appKind === b.appKind &&
  a.queued?.count === b.queued?.count &&
  a.queued?.attention === b.queued?.attention &&
  a.queued?.since === b.queued?.since &&
  sameThread(a.chat, b.chat)

/**
 * A thread or chat in a full-width list, as the standard two-line row, as the desktop's thread list reads: its title,
 * then its status glyph and age in one colour; under it its project and host, then its pull request or else its branch,
 * with where it stands as a coloured word (Working, Needs input…) and its small marks at the end. A project leads
 * with its round mark and a thread with its repository's icon, so both titles start at one edge. What the agent is on
 * and what it said are read in the thread.
 */
export const ChatRow = memo(function ChatRow({
  chat,
  selectable,
  earlierRuns,
  queued,
  oneHost,
  inChats = false,
  inBoard = false,
  appKind,
}: ChatRowProps) {
  const say = useSay()
  const { c, textSize } = useTheme()
  // At large text a long title takes two lines and the detail line wraps instead of cutting its facts off.
  const window = useWindowDimensions()
  const stacked = window.fontScale * TEXT_SCALE[textSize] >= 1.3
  const openThread = useOpenThread()
  const router = useRouter()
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
  const state = useThreadRowState(chat, { unread, done: commands.done })
  const { status, waits, fullText, working, emphasis, tone } = state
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
  // A chat with threads says how they stand; which they are is in its Threads list.
  const conversation = isConversation(chat)
  const threads = useChatThreadsStatus(chat)
  // Agents and the commands the agent waits on (a test run, a build) both hold the thread, but are different things:
  // the commands are counted with the terminals.
  const waitedCommands = chat.helperSummary?.commands ?? 0
  const helpers = Math.max(0, (chat.helperSummary?.active ?? 0) - waitedCommands)
  // Where it stands, as a coloured word at the end of the row's last line; a thread that finished and was
  // seen has nothing to report, and unread shows in its title's weight.
  // A new thread whose host is reachable is being started there, not waiting.
  // A thread waiting its turn, or on threads it started, says it with its mark alone (whose label gives its place in
  // line or what it waits on), so a list of waiting threads does not repeat one word; one asking you or failed says it.
  const stateWord = inBoard || !(waits ? waits.tone === 'quiet' : status?.kind === 'waiting') ? state.word : null
  // One its host refused, or never confirmed, is not starting any more: its message waits inside for the person.
  const stuck = useStoreValue(({ outbox }) => {
    const item = chat.pending ? outbox.find((item) => item.chatId === chat.id && outboxNeedsPerson(item)) : undefined
    return item && (item.state === 'uncertain' ? 'doubt' : 'refused')
  })
  // Messages on their way, and a new thread whose host is reconnecting, say so only once it has lasted.
  const unreached = !!chat.pending && hostState !== 'online'
  const sends = chat.pending ? (unreached ? { attention: false, since: chat.createdAt } : undefined) : queued
  const waitShows =
    useDelayedStatus(
      chat.id,
      sends ? 'waiting' : null,
      sends ? sendMarkDelay(sends, hostState, Date.now()) : undefined,
    ) !== null
  const starting = !!chat.pending && !stuck && !(unreached && waitShows)
  const word = stuck
    ? say(stuck === 'doubt' ? 'Not confirmed' : 'Not sent')
    : chat.pending
      ? say(starting ? 'Starting…' : 'Waiting to send')
      : stateWord
  const wordTone = stuck
    ? stuck === 'doubt'
      ? 'need'
      : 'bad'
    : chat.pending
      ? starting
        ? 'run'
        : 'text2'
      : working
        ? 'run'
        : tone
  // The one fact after the project, the same rule as the desktop's rows: its pull request, else a branch whose name
  // says more than the title.
  const fact = threadRowFact({
    pullRequest: chat.pullRequest,
    branch: chat.branch,
    title: chat.title,
    branchFromTitle: chat.branchFromTitle,
  })
  const pr = chat.pullRequest ?? null
  // One sign of where it stands, as on the desktop: a mark after its number, which leaves its shape grey, or that
  // shape's own colour. VoiceOver hears the words, and the row's menu and details show them.
  const prMark = pr ? pullRequestRowMark(pr) : null
  const prLabel = pr
    ? say('Pull request #{0}: {1}', { 0: pr.number, 1: pullRequestRowText(pr, say) }) +
      (pr.otherCount ? `. ${say('Pull requests')}: ${pullRequestTotalsText(pr, say)}` : '')
    : null
  const prGlyph = pr ? (
    <PullRequestGlyph
      pr={pr}
      state={taskPullRequestState(pr)}
      size={11}
      color={prMark ? c.text2 : c[paletteTone(taskPullRequestState(pr).tone)]}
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
  // A chat always names its host, also while it leads threads, as the desktop's rows do.
  const placeHost = hostName
  const hostPart = [placeHost ? shortHostName(placeHost) : '', online ? '' : strings.offline]
    .filter(Boolean)
    .join(' · ')
  // In a chat's own list the host is a part of its own, which gives way after the branch and before the repository.
  const ownPart = inBoard && !!placeHost
  const where = [projectName ?? (inChats ? '' : say('No repository')), hostPart].filter(Boolean).join(' · ')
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
  // What can be pinned from its menu can be pinned by a swipe, a chat app's conversation too.
  const pin =
    chat.pending || commands.viewOnly || selecting || commands.archived
      ? undefined
      : {
          icon: commands.pinned ? PinOff : Pin,
          label: say(commands.pinned ? 'Unpin' : 'Pin'),
          color: c.primary,
          onPress: () => void commands.togglePin(),
        }
  // Bright while it is not done (at work, waiting its turn, asking or failed) and dim once it ended, as on the desktop;
  // unread is a heavier title, never brightness.
  const titleLine = (
    <>
      <T
        size={font.body}
        weight={unread ? '600' : '500'}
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
  // A chat's second line, as on the desktop: its status word, then what it asks, the step it is on or else its latest
  // message, with its host at the end. A host too old to send the preview gives the reply the phone read itself.
  // What the chat itself asks, or that it failed, comes before how its threads stand.
  const own = !waits && (emphasis === 'needs-you' || emphasis === 'failed')
  const split = conversation && !selecting && !own ? boardSummary(threads) : []
  const height = useRowHeight(ROW_HEIGHT.phone)
  // Where it stands goes at the end of the last line, so the title keeps the width of its line.
  const badges = (
    <>
      {split.length ? (
        <SummaryLine parts={split} />
      ) : word ? (
        <T
          size={font.caption}
          weight="500"
          tone={wordTone}
          numberOfLines={1}
          // A waited thread's title gives way before the marks after it; other words keep their width.
          style={[waits ? { flexShrink: 1, minWidth: 0 } : { flexShrink: 0 }, state.soft]}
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
      {queued && waitShows ? (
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
    </>
  )
  return (
    <>
      <SwipeRow actions={actions} leading={pin} background={c.window} fullSwipe>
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
            if (isRoutingStart(chat.id))
              return router.push({ pathname: '/new', params: { computer: chat.computerId, start: chat.id } })
            if (!selecting) return openThread(chat.id)
            tap()
            threadSelection.toggle(chat.id)
          }}
          accessibilityState={selecting ? { selected: picked } : open ? { selected: true } : {}}
          accessibilityActions={pin ? [{ name: 'pin', label: pin.label }] : []}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'pin') pin?.onPress()
          }}
          style={[
            {
              ...(stacked ? { minHeight: height } : { height }),
              paddingVertical: 8,
              // A thread marked done steps back whole, so an open idle one never looks like it.
              ...(commands.done ? { opacity: DONE_OPACITY } : null),
            },
            open ? { backgroundColor: c.accentSoft } : null,
          ]}
          accessibilityLabel={[
            conversation ? say('Project') : null,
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
          {/* Which project or repository it is, never how it stands; the selection circle takes its place while
              selecting. */}
          <View
            style={{
              width: ROW_MARK,
              height: ROW_MARK,
              borderRadius: ROW_MARK / 2,
              backgroundColor: selecting || !conversation ? 'transparent' : c.fill,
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
              <RowMark chat={chat} computerId={chat.computerId} appKind={appKind} />
            )}
          </View>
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
              {chat.startedFrom && !inBoard ? (
                <GitFork size={12} color={c.text2} accessibilityLabel={threadOriginLabel(chat.startedFrom, say)} />
              ) : null}
              {chat.titleGenerationState === 'pending' ? (
                <Sparkles
                  size={12}
                  color={c.text2}
                  accessibilityLabel={isConversation(chat) ? say('Naming project') : say('Naming thread')}
                />
              ) : null}
              {chat.pinnedAt !== null ? <Pin size={11} color={c.text2} /> : null}
              <ThreadRowMark chat={chat} state={state} hidePull={!!prMark} starting={starting} stuck={!!stuck} />
              <ThreadRowTime chat={chat} state={state} online={online} />
            </View>
            {/* One line under the title on every row, so the list keeps one rhythm: its project and host, then one fact
                  (its pull request, else its branch), and where it stands at the end. A chat has no project: its host,
                  with its mark, takes that place. A thread outside any project leaves the project out. */}
            {
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {[
                    projectName || (hostPart && !ownPart) ? (
                      <Fact
                        key="project"
                        size={font.control}
                        icon={
                          !online ? (
                            <CloudOff size={11} color={c.text2} />
                          ) : inChats && placeHost ? (
                            // A chat's place is its host: its mark sits before its name.
                            <HostIcon size={13} color={c.text2} strokeWidth={1.8} />
                          ) : undefined
                        }
                        // The project is read first, so it keeps its name and the fact after it is shortened instead;
                        // alone it takes the line up to the status word.
                        max={fact && !ownPart ? '45%' : undefined}
                        shrink={ownPart || !fact ? 1 : 0}
                      >
                        {[projectName, ownPart ? '' : hostPart].filter(Boolean).join(' · ')}
                      </Fact>
                    ) : null,
                    ownPart ? (
                      <Fact
                        key="host"
                        size={font.control}
                        icon={!online && !projectName ? <CloudOff size={11} color={c.text2} /> : undefined}
                        shrink={20}
                      >
                        {hostPart}
                      </Fact>
                    ) : null,
                    fact?.kind === 'pull-request' ? (
                      <View
                        key="fact"
                        accessible
                        accessibilityLabel={prLabel ?? undefined}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 3,
                          flexShrink: ownPart ? 0 : 1,
                          minWidth: 0,
                        }}
                      >
                        {prGlyph}
                        <T
                          size={font.control}
                          tone={prMark ? 'text2' : paletteTone(taskPullRequestState(fact.pullRequest).tone)}
                          numberOfLines={1}
                          style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}
                        >
                          {`#${fact.pullRequest.number}`}
                        </T>
                        {/* 6px from the number, as on the desktop. */}
                        {prMark ? (
                          <View style={{ marginLeft: 3 }}>
                            <PullRequestStateMark icon={prMark.icon} tone={prMark.tone} size={12} inRow />
                          </View>
                        ) : null}
                        {otherOpenPullRequests(fact.pullRequest) ? (
                          <T size={font.caption} weight="600" tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                            {`+${otherOpenPullRequests(fact.pullRequest)}`}
                          </T>
                        ) : null}
                      </View>
                    ) : fact?.kind === 'branch' ? (
                      <Fact
                        key="fact"
                        size={font.control}
                        icon={<GitBranch size={11} color={c.text2} />}
                        shrink={ownPart ? 400 : 1}
                        min={ownPart ? 40 : 0}
                        middle
                      >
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
        </Row>
      </SwipeRow>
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

/** One fact on a thread's detail line: an optional small mark and a word or two. `shrink` is how readily it gives way. */
function Fact({
  icon,
  label,
  tone = 'text2',
  size = font.caption,
  shrink = 0,
  min = 0,
  max,
  middle,
  children,
}: {
  icon?: ReactNode
  label?: string
  tone?: 'accent' | 'need' | 'bad' | 'text2'
  size?: number
  shrink?: number
  /** The width it keeps however narrow the line. */
  min?: number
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
        flexShrink: shrink,
        minWidth: min,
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
