import { ordinal } from '@ramu/shared/i18n'
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import { memo, useEffect, useState, type ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import { SvgXml } from 'react-native-svg'
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  Clock,
  CloudOff,
  GitBranch,
  GitFork,
  GitMerge,
  ListChecks,
  Pin,
  RotateCcw,
  Sparkles,
  SquareTerminal,
} from '../icons'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { shortHostName } from '@ramu/shared/hostLabel'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { providerNames, type Chat } from '../runtime/types'
import type { AgentProvider } from '@ramu/shared/types'
import { providerStack } from '@ramu/shared/chat/threadProviders'
import { markXml, stackedMarkXml } from './Logos'
import { ago, useT, type Strings, useSay } from '../i18n'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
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
import { PullRequestGlyph } from './PullRequestParts'
import { ProjectIcon } from './ProjectIcon'
import { useOpenThread, useThreadPicker } from './paneContext'

/** Statuses where the thread waits on the person. */
const WAITING = new Set(['approval', 'input', 'blocked', 'turn-limit'])

/** A status's colour, the same on its mark and on the time beside it. */
const toneOf = (kind: NonNullable<ReturnType<typeof threadStatus>>['kind']): 'accent' | 'need' | 'bad' | 'text2' =>
  WAITING.has(kind) || kind === 'limit'
    ? 'need'
    : kind === 'failed'
      ? 'bad'
      : kind === 'paused' || kind === 'stopped' || kind === 'waiting'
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
/** An average character's width at the detail line's size, for telling when its facts no longer fit on one line. */
const CHAR_WIDTH = 7.4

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
}

/** The list makes its rows' props again on every change, so a row compares what it draws, not the objects. */
const sameRow = (a: ChatRowProps, b: ChatRowProps) =>
  a.divider === b.divider &&
  a.earlierRuns === b.earlierRuns &&
  a.selectable === b.selectable &&
  a.depth === b.depth &&
  a.queued?.count === b.queued?.count &&
  a.queued?.attention === b.queued?.attention &&
  sameThread(a.chat, b.chat)

/**
 * A chat in a full-width list, as the standard 60pt two-line row, as the desktop's Work rows read: its title, then where
 * it stands as a coloured word (Working, Needs input…) just before its age, so a list scans down one column of states;
 * under it its project and host, then its branch or a wait for the host, with its small marks and agents at the end.
 * What the agent is on and what it said are read in the thread. `divider` draws the inset hairline above it.
 */
export const ChatRow = memo(function ChatRow({
  chat,
  divider,
  selectable,
  earlierRuns,
  queued,
  depth = 0,
}: ChatRowProps) {
  const say = useSay()
  const { c, textSize } = useTheme()
  // At large text a long title takes two lines and the detail line wraps instead of cutting its facts off.
  const window = useWindowDimensions()
  const stacked = window.fontScale * TEXT_SCALE[textSize] >= 1.3
  const indent = Math.min(depth, MAX_DEPTH) * INDENT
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
    : threadStatus(
        chat,
        unread && (chat.status === 'idle' || chat.status === 'ready-for-review'),
        chat.goal && { ...chat.goal, verifying: !!chat.goal.claim },
      )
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
  // A wait for the host names what it waits for and its place in line, so it is worded from its values.
  const [shortText, fullText] = !status
    ? []
    : status.kind === 'waiting' || status.kind === 'checks'
      ? [say(status.short, status.values), say(status.full, status.values)]
      : [strings[SHORT[status.kind][0]], strings[SHORT[status.kind][1]]]
  const working = status?.kind === 'working' || status?.kind === 'goal' || status?.kind === 'verifying'
  // Agents and the commands the agent waits on (a test run, a build) both hold the thread, but are different things:
  // the commands are counted with the terminals.
  const waitedCommands = chat.helperSummary?.commands ?? 0
  const helpers = Math.max(0, (chat.helperSummary?.active ?? 0) - waitedCommands)
  const tone = status ? toneOf(status.kind) : 'text2'
  // Where it stands, as a coloured word at the end of the row's last line; a thread that finished and was
  // seen has nothing to report, and unread shows in its title's weight.
  const word = chat.pending
    ? say('Waiting to send')
    : !status || status.kind === 'finished' || status.kind === 'waiting' || status.kind === 'checks'
      ? null
      : shortText!
  const wordTone = chat.pending ? 'text2' : working ? 'run' : tone
  const branch = chat.branch || (chat.mode === 'worktree' ? say('Worktree') : '')
  // After where it runs: a wait for the host in its own words, when a limit retries, else its branch. What the agent is
  // on and what it asks are read in the thread, so the line keeps room for the project and host.
  const detail =
    (status && (status.kind === 'waiting' || status.kind === 'checks')
      ? fullText!
      : status?.kind === 'limit' && chat.waitingUntil
        ? say('retries in {0}', { 0: until(chat.waitingUntil) })
        : null) || branch
  const pr = chat.pullRequest ?? null
  const prLabel = pr ? say('Pull request #{0}: {1}', { 0: pr.number, 1: pullRequestStageDetail(pr, say) }) : null
  // Its place in its repository's line to deliver, or the step under way, in the lifecycle chip's words.
  const delivery = chat.delivery
    ? chat.delivery.state === 'landing'
      ? say(chat.delivery.step ? DELIVERY_STEP_LABELS[chat.delivery.step] : 'Delivering')
      : say('In line to deliver · {2}', { 2: ordinal(chat.delivery.position) })
    : null
  // Where it runs: the project, then the host when there are several. A host that cannot be reached says so beside its
  // name.
  const hostName = useStoreValue(({ computers }) =>
    computers.length > 1 ? computers.find((pc) => pc.id === chat.computerId)?.name : undefined,
  )
  // A chat app's conversation thread, outside any project, is named by its app.
  const projectName =
    useStoreValue(
      ({ projects }) => projects.find((p) => p.computerId === chat.computerId && p.id === chat.projectId)?.name,
    ) ?? chat.channel?.name
  const hostPart = [hostName ? shortHostName(hostName) : '', online ? '' : strings.offline].filter(Boolean).join(' · ')
  const where = [projectName ?? say('No project'), hostPart].filter(Boolean).join(' · ')
  // Roughly how many characters the line under the title holds, leaving room for the marks at its end: a project and
  // branch that won't fit both go on two lines instead of cutting the project short.
  const lineChars =
    ((window.width - 2 * space.l - indent) * 0.75) / (CHAR_WIDTH * window.fontScale * TEXT_SCALE[textSize])
  const crowded = !!detail && (projectName ?? say('No project')).length + detail.length + 3 > lineChars
  const thirdLine = !!detail && (!!hostPart || crowded)
  // Every agent that has worked here, as the desktop row stacks them: earlier ones (a handoff) grey before the one
  // leading now, with a count for those past the three shown.
  const allAgents = chat.providers?.length ? chat.providers : chat.provider ? [chat.provider] : []
  const agents = providerStack(allAgents)
  // The owner's direct-message thread with a chat app stays while the app is linked, so it swipes to nothing.
  const kept = !!chat.channel?.kept && !commands.archived && !commands.done
  const actions =
    chat.pending || commands.viewOnly || selecting || kept
      ? []
      : [
          {
            icon: commands.done ? RotateCcw : Check,
            label: say(commands.done ? 'Reopen' : 'Mark done'),
            color: c.primary,
            onPress: () => void commands.toggleDone(),
            removes: true,
          },
          {
            icon: commands.archived ? ArchiveRestore : Archive,
            label: commands.archived ? say('Unarchive') : say('Archive'),
            color: c.need,
            onPress: () => void commands.toggleArchive(),
            removes: true,
          },
        ]
  // Where it stands goes at the end of the last line, beside its agents, so the title keeps the width of its line.
  const badges = (
    <>
      {word ? (
        <T size={font.caption} weight="500" tone={wordTone} numberOfLines={1} style={{ flexShrink: 0 }}>
          {word}
        </T>
      ) : null}
      {/* The pull request's shape and number, its stage in the glyph's colour and the spoken label. */}
      {pr ? (
        <View
          accessible
          accessibilityLabel={prLabel ?? undefined}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 }}
        >
          <PullRequestGlyph pr={pr} stage={pr.stage} size={11} />
          <T
            size={font.caption}
            tone={paletteTone(PULL_REQUEST_STAGE_TONE[pr.stage])}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {`#${pr.number}`}
          </T>
        </View>
      ) : null}
      {delivery ? (
        <Fact tone="accent" icon={<GitMerge size={11} color={c.accent} />} label={delivery}>
          {chat.delivery?.state === 'landing' ? say('Delivering') : `#${chat.delivery?.position}`}
        </Fact>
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
      <AgentStack agents={agents} hidden={allAgents.length - agents.length} />
    </>
  )
  return (
    <>
      {divider ? <Divider inset={space.l} /> : null}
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
            { minHeight: 60, paddingVertical: 8, ...(indent ? { paddingLeft: space.l + indent } : null) },
            open ? { backgroundColor: c.accentSoft } : null,
          ]}
          accessibilityLabel={[
            chat.title,
            fullText ?? (chat.pending ? word : null),
            !online ? strings.threadOffline : null,
            where,
            detail || null,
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
              <T size={font.body} weight={unread ? '600' : '500'} numberOfLines={stacked ? 2 : 1} style={{ flex: 1 }}>
                {chat.title}
              </T>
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
                <T size={font.caption} tone="text2" accessibilityLabel={say('{0} earlier runs', { 0: earlierRuns })}>
                  {`+${earlierRuns}`}
                </T>
              ) : null}
              {chat.startedFrom ? (
                <GitFork size={12} color={c.text2} accessibilityLabel={threadOriginLabel(chat.startedFrom, say)} />
              ) : null}
              {chat.titleGenerationState === 'pending' ? (
                <Sparkles size={12} color={c.text2} accessibilityLabel={say('Naming thread')} />
              ) : null}
              {chat.pinnedAt !== null ? <Pin size={11} color={c.text2} /> : null}
              {/* The thread's mark, as in the desktop sidebar, just before its time. */}
              {chat.pending ? (
                <Clock size={13} color={c.text2} />
              ) : status ? (
                <StatusGlyph
                  status={statusKind(status)}
                  goal={status.kind === 'goal' || status.kind === 'verifying'}
                  label={fullText!}
                />
              ) : null}
              {/* A thread at work says how long its turn has run; every other row says when it last moved. */}
              {chat.pending ? null : working && online ? (
                chat.turnStartedAt ? (
                  <RunTime since={chat.turnStartedAt} tone={tone} goal={chat.goal?.status === 'active'} />
                ) : null
              ) : (
                <T size={font.caption} tone={tone} style={{ fontVariant: ['tabular-nums'] }}>
                  {ago(chat.lastActiveAt)}
                </T>
              )}
            </View>
            {/* One line under the title: its project and host, then its branch or a wait. */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {/* [project icon] project · what it is on (the branch) · host. */}
                {[
                  <Fact
                    key="project"
                    size={font.control}
                    icon={
                      projectName ? (
                        <ProjectIcon
                          project={{ id: chat.projectId, name: projectName, computerId: chat.computerId }}
                          size={11}
                        />
                      ) : undefined
                    }
                    // The project is read first, so it keeps its name and the branch after it is shortened instead.
                    max="45%"
                  >
                    {projectName ?? say('No project')}
                  </Fact>,
                  detail && !crowded ? (
                    <Fact
                      key="detail"
                      size={font.control}
                      icon={detail === branch ? <GitBranch size={11} color={c.text2} /> : undefined}
                      grow
                    >
                      {detail}
                    </Fact>
                  ) : null,
                  hostPart && !thirdLine ? (
                    <Fact
                      key="host"
                      size={font.control}
                      icon={!online ? <CloudOff size={11} color={c.text2} /> : undefined}
                      grow
                    >
                      {hostPart}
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
              {thirdLine ? null : badges}
            </View>
            {/* A third line when the project, branch and host don't fit on one, so none is cut short for the others. */}
            {thirdLine ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {crowded ? (
                    <Fact
                      size={font.control}
                      icon={detail === branch ? <GitBranch size={11} color={c.text2} /> : undefined}
                      grow
                    >
                      {detail}
                    </Fact>
                  ) : null}
                  {crowded && hostPart ? (
                    <T size={font.control} tone="text2">
                      ·
                    </T>
                  ) : null}
                  {hostPart ? (
                    <Fact size={font.control} icon={!online ? <CloudOff size={11} color={c.text2} /> : undefined} grow>
                      {hostPart}
                    </Fact>
                  ) : null}
                </View>
                {badges}
              </View>
            ) : null}
          </View>
        </Row>
      </SwipeRow>
      {chat.pending ? null : (
        <ChatActionsSheet
          chat={chat}
          open={menu}
          onClose={() => setMenu(false)}
          extras={
            selectable
              ? [{ icon: ListChecks, label: say('Select'), onPress: () => threadSelection.start(chat.id) }]
              : []
          }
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
  children,
}: {
  icon?: ReactNode
  label?: string
  tone?: 'accent' | 'need' | 'bad' | 'text2'
  size?: number
  grow?: boolean
  /** Keeps its words before the ones after it, up to this share of the line. */
  max?: `${number}%`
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
      <T size={size} tone={tone} numberOfLines={1} style={{ flexShrink: 1 }}>
        {children}
      </T>
    </View>
  )
}

/**
 * The thread's agents as the desktop stacks them: oldest first and overlapping, the leading one last, whole and in its
 * colours, the earlier ones greyed with a gap cut where the next one covers them, and a count before them for agents
 * past the three shown. The marks sit bare, with no chip or ring, so a pressed or open row never shows a mismatched
 * circle around a mark.
 */
function AgentStack({ agents, hidden }: { agents: AgentProvider[]; hidden: number }) {
  const { c, scheme } = useTheme()
  if (!agents.length) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {hidden > 0 ? (
        <T size={font.micro} tone="text2" style={{ marginRight: 2, fontVariant: ['tabular-nums'], color: c.text2 }}>
          +{hidden}
        </T>
      ) : null}
      {agents.map((provider, index) => {
        const leading = index === agents.length - 1
        const xml = markXml(provider, scheme)
        if (!xml) return null
        return (
          // Softened, so a white mark does not outshine the thread's title; earlier agents fainter still.
          <View key={provider} style={{ marginRight: leading ? 0 : -5, opacity: leading ? 0.7 : 0.35 }}>
            <SvgXml xml={leading ? xml : stackedMarkXml(xml, { cut: true, grey: true })} width={12} height={12} />
          </View>
        )
      })}
    </View>
  )
}

/** How long until `at`, as the list's ages read: `4m`, `2h`. */
function until(at: number): string {
  const minutes = Math.max(1, Math.round((at - Date.now()) / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`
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
      accessibilityLabel={say(goal ? 'Working on the goal for {0}' : 'Working for {0}', { 0: text })}
    >
      {text}
    </T>
  )
}
