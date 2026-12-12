import { memo, useEffect, useState, type ReactNode } from 'react'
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
  RotateCcw,
  Sparkles,
  SquareTerminal,
} from '../icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { shortHostName } from '@ramu/shared/hostLabel'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { providerNames, type Chat } from '../runtime/types'
import { ago, useT, type Strings, useSay } from '../i18n'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { rowGoal } from '../runtime/rowGoal'
import { StatusGlyph } from './StatusGlyph'
import { Divider, Row, T, paletteTone, tap } from './ui'
import { ChatActionsSheet, useChatCommands } from './ChatActions'
import { SwipeRow } from './SwipeRow'
import { useComputerUse } from '../runtime/computerUse'
import { Monitor, Smartphone } from '../icons'
import { useStoreValue } from '../runtime/store'
import { sameThread } from '../runtime/shareRows'
import { useMinute } from '../runtime/useMinute'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { PULL_REQUEST_STAGE_TONE, pullRequestStageDetail } from '@ramu/shared/pullRequests'
import {
  deliveryRowWord,
  showsHost,
  showsStateWord,
  showsStatusMark,
  threadRowFact,
  threadRowPlace,
  threadRowStatus,
} from '@ramu/shared/chat/threadRowFact'
import { NO_PROJECT } from '@ramu/shared/types'
import { chatRowLine, previewText } from '@ramu/shared/chat/lastMessagePreview'
import { PullRequestGlyph } from './PullRequestParts'
import { ProjectIcon } from './ProjectIcon'
import { useOpenThread, useThreadPicker } from './paneContext'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { waitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { WaitedThreadsSheet } from './WaitedThreadsSheet'

/** Statuses where the thread waits on the person. */
const WAITING = new Set(['approval', 'input', 'blocked', 'turn-limit'])

/** A status's colour, the same on its mark and on the time beside it. */
const toneOf = (kind: NonNullable<ReturnType<typeof threadStatus>>['kind']): 'accent' | 'need' | 'bad' | 'text2' =>
  WAITING.has(kind) || kind === 'limit'
    ? 'need'
    : kind === 'failed'
      ? 'bad'
      : kind === 'paused' || kind === 'stopped' || kind === 'waiting' || kind === 'finished'
        ? 'text2'
        : 'accent'

/** Each status's word on the detail line, and the full phrase VoiceOver reads. */
const SHORT = {
  working: ['threadWorking', 'threadWorkingFull'],
  goal: ['threadGoal', 'threadGoalFull'],
  verifying: ['threadVerifying', 'threadVerifyingFull'],
  paused: ['threadPaused', 'threadPausedFull'],
  blocked: ['threadInput', 'threadBlockedFull'],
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

type ChatRowProps = {
  chat: Chat
  divider?: boolean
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
}

/** The list makes its rows' props again on every change, so a row compares what it draws, not the objects. */
const sameRow = (a: ChatRowProps, b: ChatRowProps) =>
  a.divider === b.divider &&
  a.earlierRuns === b.earlierRuns &&
  a.selectable === b.selectable &&
  a.depth === b.depth &&
  a.oneHost === b.oneHost &&
  a.inChats === b.inChats &&
  a.queued?.count === b.queued?.count &&
  a.queued?.attention === b.queued?.attention &&
  sameThread(a.chat, b.chat)

/**
 * A chat in a full-width list, as the standard 60pt two-line row on every thread, as the desktop's thread list reads:
 * its title, then its status glyph and age in one colour; under it its project and host, then its pull request or else
 * its branch, with where it stands as a coloured word (Working, Needs input…) and its small marks at the end. Nothing
 * leads the row, so the title has its whole width. What the agent is on and what it said are read in the thread.
 * `divider` draws the inset hairline above it.
 */
export const ChatRow = memo(function ChatRow({
  chat,
  divider,
  selectable,
  earlierRuns,
  queued,
  depth = 0,
  oneHost,
  inChats = false,
}: ChatRowProps) {
  const say = useSay()
  const { c, textSize } = useTheme()
  // At large text a long title takes two lines and the detail line wraps instead of cutting its facts off.
  const window = useWindowDimensions()
  const stacked = window.fontScale * TEXT_SCALE[textSize] >= 1.3
  const indent = Math.min(depth, MAX_DEPTH) * INDENT
  const openThread = useOpenThread()
  const [menu, setMenu] = useState(false)
  const [waitList, setWaitList] = useState(false)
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
  // While its agent waits on threads it names them or counts them, muted unless one needs the person or failed.
  const waits = status ? waitedThreadsLine(threadLifecycle(chat, rowGoal(chat)).waiting, chat.waitingOn) : null
  // A wait for the host names what it waits for and its place in line, so it is worded from its values.
  const [shortText, fullText] = !status
    ? []
    : waits
      ? [say(waits.text, waits.values), say(waits.text, waits.values)]
      : status.kind === 'waiting' || status.kind === 'checks'
        ? [say(status.short, status.values), say(status.full, status.values)]
        : [strings[SHORT[status.kind][0]], strings[SHORT[status.kind][1]]]
  const working = status?.kind === 'working' || status?.kind === 'goal' || status?.kind === 'verifying'
  // Agents and the commands the agent waits on (a test run, a build) both hold the thread, but are different things:
  // the commands are counted with the terminals.
  const waitedCommands = chat.helperSummary?.commands ?? 0
  const helpers = Math.max(0, (chat.helperSummary?.active ?? 0) - waitedCommands)
  const tone = waits
    ? waits.tone === 'need'
      ? 'need'
      : waits.tone === 'bad'
        ? 'bad'
        : 'text2'
    : status
      ? toneOf(status.kind)
      : 'text2'
  // Where it stands, as a coloured word at the end of the row's last line; a thread that finished and was
  // seen has nothing to report, and unread shows in its title's weight.
  // A new thread whose host is reachable is being started there, not waiting.
  const stateWord = showsStateWord(status) ? shortText! : null
  // One status word, the same choice as the desktop's rows: one that asks the person, then a delivery under way or in
  // line (it says more than the Working beside it), then the state, and with none of those the pull request's stage.
  const pick = threadRowStatus({
    state: stateWord ? { asks: tone === 'need' || tone === 'bad' } : null,
    delivery: chat.delivery,
    pullRequest: !!chat.pullRequest,
  })
  const delivered = pick === 'delivery' && chat.delivery ? deliveryRowWord(chat.delivery) : null
  // Its place in its repository's line to deliver, or the step under way, in full for VoiceOver.
  const delivery = delivered ? say(delivered.full, delivered.fullValues) : null
  const word = chat.pending
    ? say(hostState === 'online' ? 'Starting…' : 'Waiting to send')
    : delivered
      ? say(delivered.text, delivered.values)
      : pick === 'state'
        ? stateWord
        : pick === 'pull-request' && chat.pullRequest
          ? pullRequestStageDetail(chat.pullRequest, say)
          : null
  const wordTone = chat.pending
    ? hostState === 'online'
      ? 'run'
      : 'text2'
    : delivered
      ? chat.delivery?.state === 'landing'
        ? 'run'
        : 'text2'
      : pick === 'pull-request' && chat.pullRequest
        ? paletteTone(PULL_REQUEST_STAGE_TONE[chat.pullRequest.stage])
        : working
          ? 'run'
          : tone
  // The one fact after the project, the same rule as the desktop's rows: its pull request, else a branch whose name
  // says more than the title.
  const fact = threadRowFact({ pullRequest: chat.pullRequest, branch: chat.branch, title: chat.title })
  const pr = chat.pullRequest ?? null
  const prLabel = pr ? say('Pull request #{0}: {1}', { 0: pr.number, 1: pullRequestStageDetail(pr, say) }) : null
  // Where it runs: the project, then the host when the list mixes several. A host that cannot be reached says so
  // beside its name.
  const hostName = useStoreValue(({ computers }) =>
    showsHost(computers.length) && !oneHost ? computers.find((pc) => pc.id === chat.computerId)?.name : undefined,
  )
  // A chat app's conversation thread, outside any project, is named by its app; under Chats its group names it.
  const projectName = threadRowPlace({
    project: useStoreValue(
      ({ projects }) => projects.find((p) => p.computerId === chat.computerId && p.id === chat.projectId)?.name,
    ),
    channel: chat.channel?.name,
    inChats,
  })
  const hostPart = [hostName ? shortHostName(hostName) : '', online ? '' : strings.offline].filter(Boolean).join(' · ')
  const where = [projectName ?? (inChats ? '' : say('No project')), hostPart].filter(Boolean).join(' · ')
  // Every agent that has worked here, named to VoiceOver only: the desktop's thread list draws no agent marks, and the
  // same mark on every row said nothing.
  const allAgents = chat.providers?.length ? chat.providers : chat.provider ? [chat.provider] : []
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
  // A chat's second line, as on the desktop: its status word, then what it asks, the step it is on or else its latest
  // message, with its host at the end. A host too old to send the preview gives the reply the phone read itself.
  const request = chat.inputSummary?.requests[0]
  const chatLine = inChats
    ? chatRowLine({
        state: word,
        request: request ? request.title || say(request.kind === 'approval' ? 'Approval' : 'Question') : null,
        step: working && chat.step ? [say(chat.step.label), chat.step.detail].filter(Boolean).join(' · ') : null,
        preview: previewText(
          chat.lastMessagePreview !== undefined
            ? chat.lastMessagePreview
            : chat.lastReply
              ? { by: 'agent', text: chat.lastReply }
              : null,
          say,
        ),
        host: hostPart,
      })
    : null
  // The words of a wait on threads open the list of them; the rest of the row still opens the thread.
  const waitListProps =
    waits && pick === 'state' && !selecting
      ? {
          onPress: () => {
            tap()
            setWaitList(true)
          },
          accessibilityRole: 'button' as const,
          accessibilityHint: say('Shows the threads it waits on'),
        }
      : {}
  const height = 60
  // Where it stands goes at the end of the last line, so the title keeps the width of its line.
  const badges = (
    <>
      {word && !chatLine ? (
        <T
          size={font.caption}
          weight="500"
          tone={wordTone}
          numberOfLines={1}
          // A waited thread's title gives way before the marks after it; other words keep their width.
          style={waits ? { flexShrink: 1, minWidth: 0 } : { flexShrink: 0 }}
          {...waitListProps}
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
    </>
  )
  return (
    <>
      {/* From the title, past an indent or the selection circle, to the row's end padding. */}
      {divider ? <Divider inset={space.l + indent + (selecting ? 16 + space.m : 0)} end={space.l} /> : null}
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
          accessibilityState={selecting ? { selected: picked } : open ? { selected: true } : undefined}
          style={[
            {
              ...(stacked ? { minHeight: height } : { height }),
              paddingVertical: 8,
              ...(indent ? { paddingLeft: space.l + indent } : null),
            },
            open ? { backgroundColor: c.accentSoft } : null,
          ]}
          accessibilityLabel={[
            chat.title,
            fullText ?? (chat.pending ? word : null),
            !online ? strings.threadOffline : null,
            where,
            chatLine?.body && chatLine.body !== chatLine.lead ? chatLine.body : null,
            fact?.kind === 'branch' ? fact.branch : null,
            prLabel,
            delivery,
            allAgents.map((provider) => providerNames[provider]).join(', '),
          ]
            .filter(Boolean)
            .join(', ')}
        >
          {/* Nothing leads a row but the selection circle, as in a mail list, while selecting. */}
          {selecting ? (
            <View style={{ width: 16, minHeight: 20, alignItems: 'center', justifyContent: 'center' }}>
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
            </View>
          ) : null}
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {/* Unread reads bright with a small dot; once opened on any device its title dims, as on the desktop. */}
              <T
                size={font.body}
                weight={unread ? '600' : '500'}
                tone={unread ? undefined : 'text2'}
                numberOfLines={stacked ? 2 : 1}
                style={{ flex: 1 }}
              >
                {chat.title}
              </T>
              {unread ? (
                <View
                  accessible
                  accessibilityLabel={say('Unread')}
                  style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.text }}
                />
              ) : null}
              {/* The mark alone: the thread opens on its notice, with Stop and the screen, when it matters. */}
              {(online ? screens : []).map(({ runtime }) => {
                const ScreenIcon = isTestDevice(runtime.id) ? Smartphone : Monitor
                return (
                  <ScreenIcon
                    key={runtime.id}
                    size={13}
                    color={c.need}
                    accessibilityLabel={say(screenWords(runtime.id).access)}
                  />
                )
              })}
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
                <Sparkles size={12} color={c.text2} accessibilityLabel={say('Naming thread')} />
              ) : null}
              {chat.pinnedAt !== null ? <Pin size={11} color={c.text2} /> : null}
              {/* The thread's mark, as in the desktop sidebar, just before its time. Finished and not viewed draws
                  none: the unread dot beside the title says it. */}
              {chat.pending ? (
                <Clock size={13} color={c.text2} />
              ) : showsStatusMark(status) ? (
                <StatusGlyph
                  status={
                    waits
                      ? waits.tone === 'need'
                        ? 'needs-you'
                        : waits.tone === 'bad'
                          ? 'failed'
                          : 'idle'
                      : statusKind(status)
                  }
                  waiting={waits?.tone === 'quiet'}
                  goal={status.kind === 'goal' || status.kind === 'verifying'}
                  label={fullText!}
                />
              ) : null}
              {/* A thread at work says how long its turn has run; every other row says when it last moved. */}
              {chat.pending ? null : working && online ? (
                chat.turnStartedAt ? (
                  <RunTime since={chat.turnStartedAt} tone={tone} goal={status?.kind === 'goal'} />
                ) : null
              ) : (
                <T size={font.caption} tone={tone} style={{ fontVariant: ['tabular-nums'] }}>
                  {ago(chat.lastActiveAt)}
                </T>
              )}
            </View>
            {/* One line under the title on every thread's row, so the list keeps one rhythm: its project and host, then
                one fact (its pull request, else its branch). A thread outside any project leaves the project out. */}
            {chatLine ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {chatLine.lead ? (
                    <T
                      size={font.control}
                      weight="500"
                      tone={wordTone}
                      numberOfLines={1}
                      style={{ flexShrink: 0, maxWidth: '60%' }}
                      {...waitListProps}
                    >
                      {chatLine.lead}
                    </T>
                  ) : null}
                  {chatLine.lead && chatLine.body ? (
                    <T size={font.control} tone="text2">
                      ·
                    </T>
                  ) : null}
                  <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                    {chatLine.body}
                  </T>
                  {chatLine.host ? (
                    <Fact
                      size={font.control}
                      icon={online ? undefined : <CloudOff size={11} color={c.text2} />}
                      max="40%"
                    >
                      {chatLine.host}
                    </Fact>
                  ) : null}
                </View>
                {badges}
              </View>
            ) : (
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
                        <PullRequestGlyph pr={fact.pullRequest} stage={fact.pullRequest.stage} size={11} />
                        <T
                          size={font.control}
                          tone={paletteTone(PULL_REQUEST_STAGE_TONE[fact.pullRequest.stage])}
                          numberOfLines={1}
                          style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}
                        >
                          {`#${fact.pullRequest.number}`}
                        </T>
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
            )}
          </View>
        </Row>
      </SwipeRow>
      {waits ? (
        <WaitedThreadsSheet
          waits={waits}
          computerId={chat.computerId}
          open={waitList}
          onClose={() => setWaitList(false)}
        />
      ) : null}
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
      accessibilityLabel={workingHeadline([], say, { elapsed: text, goal })}
    >
      {text}
    </T>
  )
}
