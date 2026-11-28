import { memo, useEffect, useState, type ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  Clock,
  CloudOff,
  Folder,
  GitBranch,
  GitFork,
  ListChecks,
  Pin,
  RotateCcw,
  Sparkles,
  SquareTerminal,
  Target,
} from 'lucide-react-native'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { shortHostName } from '@ramu/shared/hostLabel'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { providerNames, type Chat } from '../runtime/types'
import type { AgentProvider } from '@ramu/shared/types'
import { providerStack } from '@ramu/shared/chat/threadProviders'
import { ProviderIcon } from './Logos'
import { ago, useT, type Strings, useSay } from '../i18n'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { Breathe } from './Motion'
import { inboxBlocker } from '@ramu/shared/hostInbox'
import { inboxBlockerText } from '../runtime/inboxBlockerText'
import { Divider, Pill, ROW_INSET, Row, T, tap } from './ui'
import { ChatActionsSheet, useChatCommands } from './ChatActions'
import { SwipeRow } from './SwipeRow'
import { useComputerUse } from '../runtime/computerUse'
import { Monitor } from 'lucide-react-native'
import { useStore } from '../runtime/store'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { PULL_REQUEST_STAGE_TONE, pullRequestStageDetail } from '@ramu/shared/pullRequests'
import { PullRequestGlyph } from './PullRequestParts'
import { useOpenThread, useThreadPicker } from './paneContext'

/** Statuses where the thread waits on the person. */
const WAITING = new Set(['approval', 'input', 'blocked', 'turn-limit'])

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

/**
 * A chat in a full-width list, at most three lines: the title with its age or state mark; what it is doing when that
 * matters, otherwise the opening of its latest reply; then where its work lands (branch, project, helpers, offline)
 * with its agents' marks. `divider` draws the inset hairline above it.
 */
export const ChatRow = memo(function ChatRow({
  chat,
  project,
  divider,
  selectable,
  earlierRuns,
  inProject,
  queued,
}: {
  chat: Chat
  project?: string
  divider?: boolean
  /** A recurring schedule's older runs folded into this, its newest run. */
  earlierRuns?: number
  /** The list offers Select: while selecting, a tap picks the row instead of opening it. */
  selectable?: boolean
  /** Listed under its project's header, which names the checkout's branch once for every thread working in it. */
  inProject?: boolean
  /** Messages waiting to reach the host; `attention` when one was refused or may not have arrived. */
  queued?: { count: number; attention: boolean }
}) {
  const say = useSay()
  const { c, textSize } = useTheme()
  // At large text a long title takes two lines and the detail line wraps instead of cutting its facts off.
  const stacked = useWindowDimensions().fontScale * TEXT_SCALE[textSize] >= 1.3
  const openThread = useOpenThread()
  const [menu, setMenu] = useState(false)
  const commands = useChatCommands(chat)
  const strings = useT()
  const store = useStore()
  const { session: computerUse } = useComputerUse(chat.computerId, chat.taskId)
  // Unread, shared with the desktop: the computer keeps a "finished" notice until the chat is opened on any device.
  const unread =
    Boolean(chat.sessionId) &&
    (store.inbox[chat.computerId] ?? []).some((n) => n.sessionId === chat.sessionId && n.kind === 'done')
  const status = chat.pending
    ? null
    : threadStatus(
        chat,
        unread && (chat.status === 'idle' || chat.status === 'ready-for-review'),
        chat.goal && { ...chat.goal, verifying: !!chat.goal.claim },
      )
  // Only a host that cannot be reached marks its rows Offline. One still connecting after the app opens is said once,
  // by the sync pill above the list; every row saying Offline for those seconds read as all of them being down.
  const hostState = store.computers.find((pc) => pc.id === chat.computerId)?.status
  const online = hostState === 'online' || hostState === 'connecting'
  const selection = useThreadSelection()
  // Beside an open thread, a row opens its thread in place of that one, and the open thread's row stays marked.
  const picker = useThreadPicker()
  const open = picker?.openId === chat.id
  const selecting = !!selectable && selection.on && !chat.pending
  const picked = selecting && selection.ids.has(chat.id)
  const [shortKey, fullKey] = status ? SHORT[status.kind] : []
  const working = status?.kind === 'working' || status?.kind === 'goal' || status?.kind === 'verifying'
  // Agents and the commands the agent waits on (a test run, a build) both hold the thread, but are different things:
  // the commands are counted with the terminals.
  const waitedCommands = chat.helperSummary?.commands ?? 0
  const helpers = Math.max(0, (chat.helperSummary?.active ?? 0) - waitedCommands)
  const blocker = status && WAITING.has(status.kind) ? inboxBlocker(chat) : null
  // What the thread is doing, first on its detail line: the agent's step while it works, what it needs from you, or how
  // its last run ended. A thread that finished and was seen has nothing to report; unread shows in its trailing mark.
  // Working, a goal running or being checked is a mark at the row's end instead: the line keeps the latest reply.
  const state: { text: string; tone: 'accent' | 'warn' | 'bad' | 'muted' } | null = chat.pending
    ? { text: say('Waiting to send'), tone: 'muted' }
    : !status || status.kind === 'finished' || working
      ? null
      : WAITING.has(status.kind)
        ? {
            text:
              chat.inputSummary?.requests[0]?.title ||
              (blocker ? inboxBlockerText(blocker, store.language === 'id' ? 'id' : 'en') : strings[shortKey!]),
            tone: 'warn',
          }
        : status.kind === 'failed'
          ? { text: strings[shortKey!], tone: 'bad' }
          : status.kind === 'limit' && chat.waitingUntil
            ? {
                text: `${strings[shortKey!]} · ${say('retries in {0}', { 0: until(chat.waitingUntil) })}`,
                tone: 'warn',
              }
            : { text: strings[shortKey!], tone: status.kind === 'limit' ? 'warn' : 'muted' }
  // Then where the work lands: its branch (a worktree's own, or the one its checkout has out), the project in lists
  // that mix projects, helpers still working, and an unreachable host.
  const branch =
    inProject && chat.mode !== 'worktree' ? '' : chat.branch || (chat.mode === 'worktree' ? say('Worktree') : '')
  const pr = chat.pullRequest ?? null
  const prLabel = pr ? say('Pull request #{0}: {1}', { 0: pr.number, 1: pullRequestStageDetail(pr, say) }) : null
  // Without a state to report, the reply says what the thread came to, which is what a person scans the list for; a
  // thread at work with nothing said yet shows its step.
  const reply = state ? '' : chat.lastReply || (working && chat.activityLabel ? say(chat.activityLabel) : '')
  // Outside a project group, a third line says where the work lands: host (when there are several), project, branch.
  const hostName =
    store.computers.length > 1 ? store.computers.find((pc) => pc.id === chat.computerId)?.name : undefined
  const projectName = store.projects.find((p) => p.computerId === chat.computerId && p.id === chat.projectId)?.name
  const where = inProject
    ? ''
    : [hostName ? shortHostName(hostName) : '', projectName ?? '', chat.branch ?? ''].filter(Boolean).join(' · ')
  // In a project group, the branch of a worktree when there is nothing more telling to say.
  const place = !inProject || state || reply ? '' : branch
  const detail = Boolean(state || reply || place || pr || helpers || waitedCommands || !online || working || queued)
  // Every agent that has worked here, as T3's rows show them: earlier ones (a handoff) small and grey
  // before the one leading now.
  const agents = providerStack(chat.providers?.length ? chat.providers : chat.provider ? [chat.provider] : [])
  const actions =
    chat.pending || commands.viewOnly || selecting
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
            color: c.warn,
            onPress: () => void commands.toggleArchive(),
            removes: true,
          },
        ]
  return (
    <>
      {divider ? <Divider inset={ROW_INSET} /> : null}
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
            { alignItems: detail ? 'flex-start' : 'center', paddingVertical: 10 },
            open ? { backgroundColor: c.accentSoft } : null,
          ]}
          accessibilityLabel={[
            chat.title,
            fullKey ? strings[fullKey] : chat.pending ? state?.text : null,
            reply || null,
            !online ? strings.threadOffline : null,
            prLabel,
            branch ? `${say('Branch')} ${branch}` : null,
            project,
            agents.map((provider) => providerNames[provider]).join(', '),
          ]
            .filter(Boolean)
            .join(', ')}
        >
          {/* One leading column, as a mail list keeps its unread dot: the thread's mark when it has something to report,
              and the selection circle in its place while selecting. Titles line up whether or not a row has one. */}
          <View style={{ width: 16, minHeight: 20, alignItems: 'center', justifyContent: 'center' }}>
            {selecting ? (
              <View
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  borderWidth: picked ? 0 : 1.5,
                  borderColor: c.lineStrong,
                  backgroundColor: picked ? c.primary : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {picked ? <Check size={12} color={c.primaryInk} strokeWidth={3} /> : null}
              </View>
            ) : chat.pending ? (
              <Clock size={13} color={c.muted} />
            ) : status && !working ? (
              <StateMark status={status} retrying={!!chat.waitingUntil} label={strings[fullKey!]} />
            ) : null}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T size={font.body} weight={unread ? '600' : '500'} numberOfLines={stacked ? 2 : 1} style={{ flex: 1 }}>
                {chat.title}
              </T>
              {/* The mark alone: the thread opens on its notice, with Stop and the screen, when it matters. */}
              {computerUse ? (
                <Monitor size={13} color={c.warn} accessibilityLabel={say('Computer access active')} />
              ) : null}
              {/* The same marks as the desktop sidebar: folded schedule runs, who started it, a review, a title on its way. */}
              {earlierRuns ? (
                <T size={font.caption} tone="muted" accessibilityLabel={say('{0} earlier runs', { 0: earlierRuns })}>
                  {`+${earlierRuns}`}
                </T>
              ) : null}
              {chat.startedFrom ? (
                <GitFork size={12} color={c.muted} accessibilityLabel={threadOriginLabel(chat.startedFrom, say)} />
              ) : null}
              {chat.kind === 'library-review' ? <Pill>{say('Review')}</Pill> : null}
              {chat.titleGenerationState === 'pending' ? (
                <Sparkles size={12} color={c.muted} accessibilityLabel={say('Naming thread')} />
              ) : null}
              {chat.pinnedAt !== null ? <Pin size={11} color={c.muted} /> : null}
              {detail ? null : <AgentStack agents={agents} ring={open ? c.accentSoft : c.window} />}
              {/* A thread at work says how long its turn has run; every other row says when it last moved. */}
              {chat.pending ? null : working ? (
                chat.turnStartedAt ? (
                  <RunTime since={chat.turnStartedAt} />
                ) : null
              ) : (
                <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                  {ago(chat.lastActiveAt)}
                </T>
              )}
            </View>
            {/* One line under the title: what the thread is doing (or came to), then small marks for its pull request,
                the agents and commands still at work and an unreachable host, so every row is two lines. */}
            {detail ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>
                  {state ? (
                    <Fact tone={state.tone} grow>
                      {state.text}
                    </Fact>
                  ) : reply ? (
                    <T size={font.control} tone="muted" numberOfLines={stacked ? 2 : 1} style={{ flex: 1 }}>
                      {reply}
                    </T>
                  ) : place ? (
                    <Fact
                      icon={branch ? <GitBranch size={11} color={c.muted} /> : <Folder size={11} color={c.muted} />}
                      grow
                    >
                      {place}
                    </Fact>
                  ) : null}
                </View>
                {/* The pull request's shape and number, its stage in the glyph's colour and the spoken label. */}
                {pr ? (
                  <View
                    accessible
                    accessibilityLabel={prLabel ?? undefined}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 }}
                  >
                    <PullRequestGlyph pr={pr} stage={pr.stage} size={11} />
                    <T
                      size={font.control}
                      tone={PULL_REQUEST_STAGE_TONE[pr.stage]}
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {`#${pr.number}`}
                    </T>
                  </View>
                ) : null}
                {helpers ? (
                  <Fact
                    icon={<Bot size={11} color={chat.helperSummary?.waiting ? c.warn : c.muted} />}
                    label={say(helpers === 1 ? '1 agent at work' : '{0} agents at work', { 0: helpers })}
                  >
                    {String(helpers)}
                  </Fact>
                ) : null}
                {waitedCommands ? (
                  <Fact
                    icon={<SquareTerminal size={11} color={c.muted} />}
                    label={say(waitedCommands === 1 ? '1 command running' : '{0} commands running', {
                      0: waitedCommands,
                    })}
                  >
                    {String(waitedCommands)}
                  </Fact>
                ) : null}
                {queued ? (
                  <Fact
                    tone={queued.attention ? 'warn' : 'muted'}
                    icon={<Clock size={11} color={queued.attention ? c.warn : c.muted} />}
                    label={say(queued.count === 1 ? '1 message waiting to send' : '{0} messages waiting to send', {
                      0: queued.count,
                    })}
                  >
                    {String(queued.count)}
                  </Fact>
                ) : null}
                {!online ? (
                  <Fact icon={<CloudOff size={11} color={c.muted} />} label={strings.offline}>
                    {strings.offline}
                  </Fact>
                ) : null}
                {/* The thread at work, at the end of the row where its agents are, overlapping them as on the desktop. */}
                <AgentStack
                  agents={agents}
                  ring={open ? c.accentSoft : c.window}
                  working={working ? { goal: status?.kind !== 'working', label: strings[fullKey!] } : undefined}
                />
              </View>
            ) : null}
            {where ? (
              <Fact icon={<Folder size={11} color={c.muted} />} grow>
                {where}
              </Fact>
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
})

/** One fact on a thread's detail line: an optional small mark and a word or two. `grow` lets a long one take the spare width. */
function Fact({
  icon,
  label,
  tone = 'muted',
  grow,
  children,
}: {
  icon?: ReactNode
  label?: string
  tone?: 'accent' | 'warn' | 'bad' | 'muted'
  grow?: boolean
  children: string
}) {
  return (
    <View
      accessible={!!label}
      accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: grow ? 1 : 0, minWidth: 0 }}
    >
      {icon}
      <T size={font.control} tone={tone} numberOfLines={1} style={{ flexShrink: 1 }}>
        {children}
      </T>
    </View>
  )
}

/**
 * The thread's trailing mark, the desktop sidebar's: a breathing accent dot while it works, amber when it needs you, red when it
 * failed, grey when it stopped or paused, a clock at a usage limit, violet while a finished run is unread.
 */
function StateMark({
  status,
  retrying,
  label,
}: {
  status: NonNullable<ReturnType<typeof threadStatus>>
  retrying: boolean
  label: string
}) {
  const { c } = useTheme()
  const kind = status.kind
  return (
    <View accessible accessibilityLabel={label} style={{ width: 14, alignItems: 'center' }}>
      {kind === 'working' || kind === 'goal' || kind === 'verifying' ? (
        <Breathe active>
          <Dot color={c.accent} />
        </Breathe>
      ) : kind === 'limit' && retrying ? (
        <Clock size={13} color={c.warn} />
      ) : (
        <Dot
          color={
            WAITING.has(kind) || kind === 'limit'
              ? c.warn
              : kind === 'failed'
                ? c.bad
                : kind === 'finished'
                  ? c.accent
                  : c.placeholder
          }
        />
      )}
    </View>
  )
}

/**
 * The thread's agents as the desktop stacks them, oldest first and overlapping, the leading one last, whole and in its
 * colours. A ring in the row's colour separates each from the one it covers. A thread at work ends the stack with its
 * mark: a breathing dot, or the goal's target while a goal runs or is checked.
 */
function AgentStack({
  agents,
  ring,
  working,
}: {
  agents: AgentProvider[]
  ring: string
  working?: { goal: boolean; label: string }
}) {
  const { c } = useTheme()
  if (!agents.length && !working) return null
  const covered = (child: ReactNode, key: string, first: boolean) => (
    <View
      key={key}
      style={{
        marginLeft: first ? 0 : -4,
        padding: 1.5,
        borderRadius: 9,
        backgroundColor: ring,
      }}
    >
      {child}
    </View>
  )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {agents.map((provider, index) =>
        covered(
          <View style={{ opacity: index < agents.length - 1 ? 0.4 : 0.75 }}>
            <ProviderIcon provider={provider} size={12} muted={index < agents.length - 1} />
          </View>,
          provider,
          index === 0,
        ),
      )}
      {working
        ? covered(
            <View
              accessible
              accessibilityLabel={working.label}
              style={{ width: 12, height: 12, alignItems: 'center', justifyContent: 'center' }}
            >
              <Breathe active>
                {working.goal ? <Target size={12} color={c.accent} strokeWidth={2.2} /> : <Dot color={c.accent} />}
              </Breathe>
            </View>,
            'working',
            !agents.length,
          )
        : null}
    </View>
  )
}

/** The app's small status dot, as the desktop sidebar draws it. */
function Dot({ color }: { color: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
}

/** How long until `at`, as the list's ages read: `4m`, `2h`. */
function until(at: number): string {
  const minutes = Math.max(1, Math.round((at - Date.now()) / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`
}

/**
 * How long the turn has run, in whole minutes ("4m", "1h 5m"): one update a minute keeps a list of working threads from
 * redrawing every second.
 */
function RunTime({ since }: { since: number }) {
  const say = useSay()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const minutes = Math.max(0, Math.floor((now - since) / 60_000))
  const text = minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return (
    <T
      size={font.caption}
      tone="muted"
      style={{ fontVariant: ['tabular-nums'] }}
      accessibilityLabel={say('Working for {0}', { 0: text })}
    >
      {text}
    </T>
  )
}
