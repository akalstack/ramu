import { SelectionGlide } from '@/components/selection-glide'
import { pickThen, useChosen } from '../../lib/selection'
import { cn } from 'cn'
import { pullRequestStageDetail } from '@ramu/shared/pullRequests'
import { pullRequestChecksChip, taskPullRequestState } from '@ramu/shared/pullRequestState'
import { TONE_TEXT } from '@/components/tone'
import {
  derivedBranch,
  rowEmphasis,
  rowTitleBright,
  showsHost,
  threadRowPlace,
  showsStateWord,
  threadRowFact,
  chatRowHost,
} from '@ramu/shared/chat/threadRowFact'
import { isConversation } from '@ramu/shared/chat/conversations'
import { shortHostName } from '@ramu/shared/hostLabel'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { animateThreadListChange } from '../../workspace/threadListMotion'
import { listedThreadIds } from './ThreadList'
import { useComputers } from '../../workspace/computers'
import { useHost } from '../../workspace/HostProvider'
import { useHostSelection } from '../../workspace/HostSelection'
import { Button } from '@/components/desktop-button'
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronRight,
  Clock,
  Ellipsis,
  GitBranch,
  GitFork,
  MessagesSquare,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from '@/icons'
import { Fragment, useState } from 'react'
import { NO_PROJECT, type Task, type ThreadInputRequest } from '@ramu/shared/types'
import { formatCount, t, useLanguage } from '../../i18n'
import { useContextMenu, type MenuEntry } from '../../Menu'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { errorText } from '../../workspace/TaskPane'
import { useRowSelect, useRowStoreReader, type WorkspaceApi } from '../../workspace/workspace'
import { useWaitingMessages } from '../../composer/outbox'
import { FadeText } from '../../FadeText'
import { CHAT_THREAD_PADDING, ICON_BUTTON_CLASS, ROW_ACTIONS_CLASS, ROW_ERROR_CLASS } from './constants'
import { InlineEdit } from './InlineEdit'
import { releasePointerFocus } from '../../lib/pointerFocus'
import { TaskEnd, useStateIconIsPullRequest } from './TaskStateIcon'
import { rowWaits } from './WaitedThreads'
import type { WaitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import type { StartedCountPart } from '@ramu/shared/chat/startedThreads'
import { AgentStack } from './AgentStack'
import { ChecksChip, PullRequestIcon } from '../../git/PullRequestIcon'
import { runThreadAction } from '../../workspace/threadActions'
import { useThreadMenu } from '../../workspace/threadMenu'
import { type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { ThreadHoverCard } from './ThreadHoverCard'
import { NeedsYouAction, rowRequest, rowRequestText } from './NeedsYouAction'
import { HoverCard, HoverCardTrigger } from '@/components/ui/hover-card'
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverIntent } from '../../lib/hoverIntent'
import { ProjectIcon } from '../../components/project-icon'
import {
  roomAction,
  roomActionLabel,
  statusKind,
  threadStatus,
  type ThreadStatus,
} from '@ramu/shared/chat/threadStatus'
import { goalResumable, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { threadSelection, useThreadSelection } from './threadSelection'
import { useBulkActionsContext } from './ThreadSelectionBar'
import { hasOfflineCopy } from '../../workspace/offlineCopy'
import { canOpenOffline } from '../../workspace/selectionRoute'
import { shownDone } from '@ramu/shared/chat/threadDone'

/**
 * One thread in the sidebar, on whichever host it lives: the host comes from the nearest `HostScope` (or the store on
 * screen), and every action goes through that host's own `invoke` and store.
 */
export function TaskRow({
  task,
  projectName,
  projectIcon,
  hidePin,
  earlierRuns,
  depth = 0,
  hideAgents = false,
  subthreads,
  line,
  summary,
  hideHost = false,
  onOpen,
  wide,
  chat,
  inChats = false,
  underChat = false,
  namesProject = false,
  otherHost = false,
}: {
  task: Task
  projectName?: string
  /** The project whose icon shows before its name, in lists that mix projects; left out where it would repeat. */
  projectIcon?: { id: string; name: string }
  /**
   * What the second line says in place of the branch, such as a thread's live line or its outcome; `tone` `bad` for a
   * failure. Null says nothing there, and no branch either.
   */
  line?: { text: string; tone?: 'bad' } | null
  /** How the threads under a chat stand, which its row's status line says ("4 working · 1 needs you"). */
  summary?: StartedCountPart[]
  /** Every row in the list is on the same host, which the list already names. */
  hideHost?: boolean
  hidePin?: boolean
  /** Older quiet runs of the same routine folded into this row. */
  earlierRuns?: number
  /** How many threads up the thread that started it is listed, so the row indents under it. */
  depth?: number
  /** Every row in the list has the same one agent, so naming it here would repeat what every row says. */
  hideAgents?: boolean
  /** The threads this one started, listed under it, and whether they are showing. */
  subthreads?: { count: number; open: boolean; onToggle: () => void; attention?: boolean; current?: boolean }
  /** Called once the thread opens, so a list shown over the window can get out of the way. */
  onOpen?: () => void
  /**
   * The thread list's two-line row, as the phone's reads: the title, then its glyph and time; under it its project and
   * one fact, with its state word at the end. The row's actions take the time's place on hover.
   */
  wide?: boolean
  /**
   * A thread in the sidebar's thread list, which decides when it shows as chosen and how it opens; the row itself, its
   * menu, renaming and actions are the same as every other thread row's.
   */
  chat?: { selected: boolean; open: () => void }
  /**
   * A conversation's row in the Chats section, which already says what it is: the row leaves its chat app's name out,
   * and its second line previews the latest message, as a messaging app's list does.
   */
  inChats?: boolean
  /**
   * Listed under a chat in the Chats section, so it starts where the chat's title does and keeps to one line: the
   * title, then where it stands.
   */
  underChat?: boolean
  /** Under a chat whose threads span projects, so the row says which is its own. */
  namesProject?: boolean
  /** Under a chat on another host than its own, so the row says which it runs on. */
  otherHost?: boolean
}) {
  useLanguage()
  // The row reads only its own facts from its store, so another thread changing there leaves it alone.
  const store = useRowStoreReader()
  const loaded = useRowSelect((ws) => !!ws)
  const host = useHost()
  const { activeHost, select } = useHostSelection()
  // The host on screen: its store opens the thread directly. Another host's opens through the selection.
  const onScreen = host.id === activeHost
  // Another host's rows act once its store has loaded and while it is connected; until then they show what is known.
  const unavailable = !loaded || (!onScreen && host.status !== 'connected')
  // An unreachable host still opens from this device's copy, so its thread can be read and answered through the outbox.
  const openable = !unavailable || (!onScreen && canOpenOffline(host.status) && hasOfflineCopy(host.id))
  const computers = useComputers()
  // With one host its name would be the same on every row. A chat has no project, so its host is its place and its
  // row always names it.
  const computer = computers?.computers.find((c) => c.id === host.id)
  const hostName =
    computers && (inChats || (!hideHost && showsHost(computers.computers.length))) ? computer?.name : undefined
  // A thread's place leaves out this computer: only a thread running elsewhere names where. A chat always names its
  // host, also while it leads threads (the phone's rows do the same), and says Offline when it cannot be reached.
  const offlineHost = !onScreen && host.status !== 'connected'
  const placeHost = inChats
    ? [
        chatRowHost(
          {
            name: hostName && shortHostName(hostName),
            local: computer?.local,
            hostCount: computers?.computers.length ?? 0,
          },
          t('This host'),
        ),
        offlineHost ? t('Offline') : '',
      ]
        .filter(Boolean)
        .join(' · ') || undefined
    : computer?.local
      ? undefined
      : hostName
  // A chat app conversation's thread has no project; the chat app it lives in takes the project's place.
  const placeName = task.projectId === NO_PROJECT && task.channel ? task.channel.name : projectName
  const place = [placeHost, placeName].filter(Boolean).join(' · ')
  const projectMark =
    projectIcon && placeName === projectName && projectName ? (
      <ProjectIcon project={projectIcon} size={12} className="flex-none" />
    ) : null
  // Threads of the host on screen can be picked together for a bulk action, where the list offers one.
  const bulk = useBulkActionsContext()
  const picked = useThreadSelection()
  const selectable = !!bulk && onScreen && !unavailable
  const selected = selectable && picked.has(task.id)
  const refresh = () => store()?.refresh() ?? Promise.resolve()
  const open = () => {
    if (chat && openable) chat.open()
    else if (chat) return
    else if (onScreen) store()?.openTask(task.id)
    else if (openable) select(host.id, { kind: 'task', taskId: task.id })
    else return
    onOpen?.()
  }
  const [renaming, setRenaming] = useState(false)
  const workspaceOf = (ws: WorkspaceApi | null) =>
    task.workspaceId ? ws?.workspaces?.find((entry) => entry.id === task.workspaceId) : undefined
  const workspaceName = useRowSelect((ws) => workspaceOf(ws)?.name)
  // The list names every thread's branch; an open thread's bindings cover a host whose list does not yet.
  const boundBranch = useRowSelect((ws) => {
    const binding = ws?.bindings[task.id]?.find((entry) => !entry.folderOnly)
    return binding?.taskBranch ?? binding?.checkedOut ?? null
  })
  // A branch Ramu named after the thread repeats its title; the thread's details and header say it.
  const ownBranch = line !== undefined ? null : (task.branch ?? boundBranch)
  const branch = ownBranch && !derivedBranch(ownBranch, task.title) ? ownBranch : null
  // A thread waiting on the person says what for on its second line, in place of where its work lands.
  const request = rowRequest(task)
  const context = !!place || !!branch || !!request || !!line
  const sharedWorktree = useRowSelect(
    (ws) => !!task.workspaceId && (ws?.tasks ?? []).some((t) => t.id !== task.id && t.workspaceId === task.workspaceId),
  )
  const [error, setError] = useState<string | null>(null)
  const shownActive = useRowSelect((ws) => onScreen && ws?.ui.activeTaskId === task.id && !ws.composing)
  // Marked as chosen from the click on, while the thread itself is still being drawn (lib/selection.ts).
  const rowKey = `thread:${host.id}:${task.id}`
  const active = useChosen('sidebar', rowKey, chat ? chat.selected : shownActive)
  const tabOpen = useRowSelect((ws) => onScreen && !!ws?.ui.openTaskIds.includes(task.id))
  const unread = useRowSelect((ws) => !!ws?.unread.has(task.id))
  const archived = task.status === 'archived'
  const done = shownDone(task)
  // The owner's direct-message thread with a chat app stays while the app is linked; /clear in it starts it over.
  const kept = !!task.channel?.kept && !archived && !done
  // The thread's agents, as the phone shows them: an earlier agent stays tucked behind the leading one. They end
  // the row (after the time, or under it on the context line), so every row's agents share one right edge.
  // A chat's tree is narrow: its rows keep to the title, the mark and the time, with where the work lands under them.
  const agents = hideAgents ? null : <AgentStack task={task} leadOnly={!!chat} />
  // Small marks (origin, review, pin, pull request or worktree) sit just before the agents in one icon group at the row's
  // right edge: after the time on a one-line row, under it on the context line of a two-line row.
  const waiting = useWaitingMessages(task.id, host.id)
  const waitingLabel =
    waiting &&
    t(waiting.count === 1 ? '1 message waiting to send' : '{0} messages waiting to send', { '0': waiting.count })
  const waitingMark = waiting && (
    <span
      className={`flex flex-none items-center gap-0.5 text-caption tabular-nums ${waiting.attention ? 'text-need' : 'text-muted-foreground'}`}
      title={waitingLabel ?? undefined}
      role="img"
      aria-label={waitingLabel ?? undefined}
    >
      <Clock size={12} aria-hidden="true" />
      {waiting.count}
    </span>
  )
  // Where its pull request stands is the icon's colour, with the words for those who hover or listen.
  const pullLabel =
    task.pullRequest &&
    t('Pull request #{0}: {1}', {
      '0': String(task.pullRequest.number),
      '1': pullRequestStageDetail(task.pullRequest, t),
    }) + otherPullRequestsNote(task.pullRequest.otherCount)
  const pullIcon = task.pullRequest && (
    <PullRequestIcon pr={task.pullRequest} state={taskPullRequestState(task.pullRequest)} size={12} tinted />
  )
  const leadsWithPullRequest = useStateIconIsPullRequest(task, unread, done)
  const pullMark = !leadsWithPullRequest && pullIcon && task.pullRequest && (
    <span
      className="mode-icon flex-none inline-flex items-center gap-0.5"
      role="img"
      title={pullLabel!}
      aria-label={pullLabel!}
    >
      {pullIcon}
      <OtherPullRequests count={task.pullRequest.otherCount} />
    </span>
  )
  const pinMark = task.pinnedAt && !archived && !hidePin && (
    <Pin size={12} className="task-pin muted text-muted-foreground mode-icon flex-none" aria-label={t('Pinned')} />
  )
  const markers = (
    <>
      {waitingMark}
      {/* Under the thread that started it, the indent already says where it came from. */}
      {task.startedFrom && depth === 0 && (
        <GitFork
          size={12}
          className="flex-none text-muted-foreground"
          aria-label={threadOriginLabel(task.startedFrom, t)}
        />
      )}
      {pinMark}
      {/* A wide row names its pull request in its second line's fact. */}
      {task.pullRequest
        ? !wide && pullMark
        : // A worktree whose branch is not known yet; a branch the row leaves out is still there.
          task.mode === 'worktree' &&
          !ownBranch && (
            <span className="flex flex-none items-center" title={t('Isolated worktree')}>
              <GitBranch
                size={12}
                className="muted text-muted-foreground mode-icon flex-none"
                aria-label={t('Isolated worktree')}
              />
            </span>
          )}
    </>
  )
  const { viewOnly, canWrite } = useHostWriteAccess()

  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (!canWrite()) return false
    setError(null)
    try {
      await animateThreadListChange(async () => {
        if (!canWrite()) return
        await fn()
        await refresh()
      })
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }
  /** A quick action: the row changes at once and the host confirms after; a refusal puts it back with a toast. */
  const change = (patch: ThreadPatch, call: () => Promise<unknown>, kind: string): Promise<boolean> => {
    const ws = store()
    if (!canWrite() || !ws) return Promise.resolve(false)
    setError(null)
    return animateThreadListChange(() => runThreadAction(ws, task.id, patch, call, `${task.id}:${kind}`))
  }
  const menu = useThreadMenu({
    task,
    host,
    store,
    onScreen,
    unavailable,
    ...(selectable ? { onSelectRow: () => threadSelection.toggle(task.id) } : {}),
    onOpen: open,
    tabOpen,
    sharedWorktree,
    hostName: computer?.name,
  })
  const { togglePin, markDone, reopen, unarchive, archive } = menu.actions
  const naming = menu.naming

  const group = selected && picked.size > 1 && bulk ? bulk.pick(picked) : null
  const groupItems: MenuEntry[] = group
    ? [
        { key: 'count', heading: t('{0} selected', { 0: group.length }) },
        {
          key: 'g-pin',
          label: (
            <>
              {group.every((entry) => entry.pinnedAt) ? <PinOff size={14} /> : <Pin size={14} />}{' '}
              {group.every((entry) => entry.pinnedAt) ? t('Unpin selected') : t('Pin selected')}
            </>
          ),
          onSelect: () => bulk!.pin(group),
        },
        {
          key: 'g-done',
          label: (
            <>
              <Check size={14} />{' '}
              {group.every((entry) => entry.doneAt) ? t('Reopen selected') : t('Mark selected done')}
            </>
          ),
          onSelect: () => bulk!.done(group),
        },
        {
          key: 'g-model',
          label: (
            <>
              <SlidersHorizontal size={14} /> {t('Change model for selected…')}
            </>
          ),
          onSelect: () => bulk!.requestChangeModel(group),
        },
        {
          key: 'g-archive',
          label: (
            <>
              <Archive size={14} /> {t('Archive selected')}
            </>
          ),
          onSelect: () => bulk!.archive(group),
        },
        { key: 'g-sep', separator: true },
        {
          key: 'g-delete',
          label: (
            <>
              <Trash2 size={14} /> {t('Delete selected…')}
            </>
          ),
          danger: true,
          onSelect: () => bulk!.requestDelete(group),
        },
        { key: 'g-sep2', separator: true },
        {
          key: 'g-clear',
          label: (
            <>
              <X size={14} /> {t('Clear selection')}
            </>
          ),
          onSelect: () => threadSelection.clear(),
        },
      ]
    : []
  const contextMenu = useContextMenu(`${task.title} actions`, group && !viewOnly ? groupItems : menu.entries)

  // The preview stays away while the row is being renamed or its menu is open.
  const hover = useHoverIntent(renaming || !!contextMenu.menu)
  const status = threadStatus(task, unread, task.goalState)
  const goalSession = task.goalState?.sessionId
  const actionButtons = (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        disabled={unavailable}
        aria-haspopup="menu"
        aria-expanded={!!contextMenu.menu}
        aria-label={isConversation(task) ? t('Chat actions') : t('Thread actions')}
        title={t('More actions')}
        onClick={(e) => {
          e.stopPropagation()
          contextMenu.openBelow(e.currentTarget)
        }}
      >
        <Ellipsis size={14} />
      </Button>
      {roomAction(task) && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={t(roomActionLabel(roomAction(task)!))}
          title={t('Starts it now, even though this host is busy.')}
          onClick={(e) => {
            e.stopPropagation()
            void run(() => host.invoke('threads.startNow', task.id))
          }}
        >
          <Play size={14} />
        </Button>
      )}
      {!viewOnly && goalSession && goalResumable(threadLifecycle(task, task.goalState)) && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={t('Resume goal')}
          title={t('Resume goal')}
          onClick={(e) => {
            e.stopPropagation()
            void run(() => host.invoke('agent.goal.control', goalSession, 'resume'))
          }}
        >
          <Play size={14} />
        </Button>
      )}
      {!archived && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={
            isConversation(task)
              ? task.pinnedAt
                ? t('Unpin chat')
                : t('Pin chat')
              : task.pinnedAt
                ? t('Unpin thread')
                : t('Pin thread')
          }
          title={task.pinnedAt ? t('Unpin') : t('Pin')}
          onClick={(e) => {
            e.stopPropagation()
            void togglePin()
          }}
        >
          {task.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
        </Button>
      )}
      {/* A chat is talked to, never finished: its row offers no Mark done, as its menu does not, but Archive in one click. */}
      {!kept && !archived && isConversation(task) && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={t('Archive chat')}
          title={t('Archive')}
          onClick={(e) => {
            e.stopPropagation()
            void archive()
          }}
        >
          <Archive size={14} />
        </Button>
      )}
      {!kept && (archived || !isConversation(task)) && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={archived ? t('Unarchive thread') : done ? t('Reopen thread') : t('Mark thread done')}
          title={archived ? t('Unarchive') : done ? t('Reopen') : t('Mark done')}
          onClick={(e) => {
            e.stopPropagation()
            if (archived) void unarchive()
            else if (done) void reopen()
            else void markDone()
          }}
        >
          {archived ? <ArchiveRestore size={14} /> : done ? <RotateCcw size={14} /> : <Check size={14} />}
        </Button>
      )}
    </>
  )
  // The name being edited has its whole line: the time, marks and buttons after it come back with the title.
  const title = (className: string, weight?: string) => (
    <>
      {renaming ? (
        <InlineEdit
          readOnly={viewOnly}
          className={weight}
          value={task.title}
          onDone={(v) => {
            if (v !== null && !canWrite()) return
            setRenaming(false)
            if (v && v !== task.title)
              void change({ title: v }, () => host.invoke('tasks.rename', task.id, v), 'rename')
          }}
        />
      ) : (
        <FadeText className={cn(className, weight)} text={task.title} tooltip={false} />
      )}
      {!!earlierRuns && !renaming && (
        <span
          className="flex-none text-caption tabular-nums text-muted-foreground"
          title={t('{0} earlier runs', { 0: formatCount(earlierRuns) })}
        >
          +{formatCount(earlierRuns)}
        </span>
      )}
      {(naming || task.titleGenerationState === 'pending') && (
        <Sparkles
          size={12}
          className="muted text-muted-foreground mode-icon flex-none"
          aria-label={isConversation(task) ? t('Naming chat') : t('Naming thread')}
        />
      )}
    </>
  )
  // While its agent waits on threads it says which or how many.
  const waits = wide && !line ? rowWaits(task) : null
  const state = wide ? wideState(task, status, request, line, waits) : null
  const compact = underChat && !!wide
  // A thread outside any project leaves the chip out; a chat app's conversation is named by its app instead.
  const chip = threadRowPlace({
    project: task.projectId === NO_PROJECT ? undefined : projectName,
    channel: task.channel?.name,
    inChats,
  })
  const fact = threadRowFact({ pullRequest: task.pullRequest, branch, title: task.title })
  const hasChecksChip = !!pullRequestChecksChip(fact?.kind === 'pull-request' ? fact.pullRequest : null)
  const placeText = [chip, placeHost].filter(Boolean).join(' · ')
  const emphasis = rowEmphasis(status, waits)
  // A row's left padding when it sits under another: a thread under a chat starts past the chat's mark.
  const indent = depth
    ? (underChat ? CHAT_THREAD_PADDING - INDENT_PX : 8) + Math.min(depth, MAX_INDENT) * INDENT_PX
    : null
  // A thread under a chat says in one word at its end when it asks the person or failed; otherwise its time, or how
  // long a working one's turn has run.
  const endWord = compact && state?.word && state.tone !== 'run' ? state : null
  // Work under way reads first: an idle thread steps back, and one marked done further still (its whole row fades).
  const titleTone = rowTitleBright(emphasis)
    ? 'text-foreground'
    : cn(done ? 'text-(--text-3)' : 'text-(--text-2)', '[.task-row.active_&]:text-foreground')
  // A chat's line says how the threads under it stand; its own state word joins it only when the chat itself asks or
  // failed, since the line already counts a thread of it that does.
  const ownWord =
    state?.word && (!summary || (!waits && (state.tone === 'need' || state.tone === 'bad'))) ? state : null
  // One quiet word beside the title: the host when the thread runs elsewhere than its chat, else its project when the
  // chat's threads span several.
  const beside = otherHost ? hostName && shortHostName(hostName) : namesProject ? chip : undefined
  // Which provider runs it shows with the row's actions, right before the buttons, so it stands in one place on a chat,
  // a thread and a thread under a chat however long their other words are.
  const providerMark = agents && <span className="task-provider flex flex-none items-center px-0.5">{agents}</span>
  const compactContent = (
    <TaskEnd
      task={task}
      unread={unread}
      done={done}
      timeOnly
      word={
        endWord?.word ? (
          <span
            className={cn('task-state-word max-w-36 truncate text-caption font-medium', wordTone(endWord.tone))}
            title={endWord.title}
          >
            {endWord.word}
          </span>
        ) : undefined
      }
    >
      {(_, { mark, time }) => (
        <span className="flex h-5 min-w-0 flex-1 items-baseline gap-1.5">
          {/* The state leads, in a column of its own, so a run of rows is read down one edge. */}
          <span className="flex w-3.5 flex-none justify-center self-center">{mark}</span>
          {title(
            cn(
              // The title takes the room the project beside it leaves; a long project name is cut short.
              'task-title min-w-0 flex-[1_1_auto] overflow-hidden whitespace-nowrap',
            ),
            cn(titleTone, (unread || emphasis === 'needs-you' || emphasis === 'failed') && 'font-medium'),
          )}
          {!renaming && (
            <>
              {beside && (
                <span className="task-place max-w-16 flex-none truncate text-caption text-(--text-3)">{beside}</span>
              )}
              {waitingMark}
              {pinMark && <span className="flex flex-none self-center">{pinMark}</span>}
              {pullMark && <span className="flex flex-none self-center">{pullMark}</span>}
              {time}
              <span className={`${ROW_ACTIONS_CLASS} task-actions self-center`} hidden={viewOnly}>
                <NeedsYouAction task={task} disabled={unavailable} />
                {providerMark}
                {actionButtons}
              </span>
            </>
          )}
        </span>
      )}
    </TaskEnd>
  )
  const wideContent = (
    <TaskEnd task={task} unread={unread} done={done} timeOnly hidePullRequestState={hasChecksChip}>
      {/* Two lines on every row, as the phone's list reads, so the list keeps one rhythm. The first: the title, then the
          glyph and time (TaskEnd's), whose time the actions replace on hover and focus. The second: its project, then
          one fact (its pull request, else its branch), with its state word and small marks at the end; a chat, which
          has no project, names its host there. Nothing inside leads a thread row, so its title has its whole width. */}
      {(end) => (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex h-5 min-w-0 items-baseline gap-1.5">
            {/* Bright while at work, waiting its turn, asking or failed, softer once idle and dim once done, except on
                the row that is open; unread is a heavier title, never brightness. */}
            {title(
              'task-title min-w-0 flex-1 overflow-hidden whitespace-nowrap',
              cn(titleTone, unread && 'font-medium'),
            )}
            {!renaming && (
              <>
                {end}
                <span className={`${ROW_ACTIONS_CLASS} task-actions self-center`} hidden={viewOnly}>
                  <NeedsYouAction task={task} disabled={unavailable} />
                  {providerMark}
                  {actionButtons}
                </span>
              </>
            )}
          </span>
          {/* Every part clips inside its own box, so a long project, branch or state word truncates with one ellipsis
              and never draws over the part beside it; the line keeps its height. */}
          <span className="task-detail flex h-4 min-w-0 items-center gap-1.5 overflow-hidden text-caption leading-4 text-muted-foreground">
            {placeText && (
              <span className="task-place flex min-w-0 flex-[0_1_auto] items-center gap-1 overflow-hidden">
                {chip && projectMark}
                <span className="truncate">{placeText}</span>
              </span>
            )}
            {placeText && fact && (
              <span className="flex-none" aria-hidden="true">
                ·
              </span>
            )}
            {fact?.kind === 'pull-request' ? (
              <span
                className="task-fact flex flex-none items-center gap-1 overflow-hidden"
                role="img"
                title={pullLabel!}
                aria-label={pullLabel!}
              >
                {(hasChecksChip || !leadsWithPullRequest) && pullIcon}
                <span className="flex-none tabular-nums" aria-hidden="true">
                  #{fact.pullRequest.number}
                </span>
                <ChecksChip pr={fact.pullRequest} />
                <OtherPullRequests count={fact.pullRequest.otherCount} />
              </span>
            ) : fact?.kind === 'branch' ? (
              <BranchFact branch={fact.branch} worktree={task.mode === 'worktree'} />
            ) : null}
            {/* The status word keeps its whole width: the project and the branch give way first, and only a word longer
                than the line itself is cut. */}
            <span className="ml-auto flex max-w-full flex-none items-center justify-end gap-1.5 overflow-hidden">
              {ownWord && (
                <span
                  className={cn('task-state-word min-w-0 truncate font-medium', wordTone(ownWord.tone))}
                  title={ownWord.title}
                >
                  {ownWord.word}
                </span>
              )}
              {summary && <StatusLine parts={summary} />}
              <span className="task-marks flex flex-none items-center gap-1 empty:hidden">
                {subthreads && <SubthreadsToggle {...subthreads} />}
                {markers}
              </span>
            </span>
          </span>
        </span>
      )}
    </TaskEnd>
  )
  return (
    <>
      {/* The preview fills in what the row leaves out to stay short: the goal, the agents, the branch and the folder. */}
      <HoverCard open={hover.open} onOpenChange={hover.onOpenChange}>
        <HoverCardTrigger
          delay={HOVER_OPEN_DELAY_MS}
          closeDelay={HOVER_CLOSE_DELAY_MS}
          {...hover.triggerProps}
          render={<div />}
          data-thread-motion-row=""
          data-task-row=""
          data-task-id={task.id}
          aria-selected={selectable ? selected : undefined}
          onContextMenu={unavailable ? undefined : contextMenu.onContextMenu}
          className={`task-row group/row [&:hover_.row-actions]:opacity-100 [&:hover_.row-actions]:flex [&:is(:focus-visible,:has(:focus-visible))_.row-actions]:opacity-100 [&:is(:focus-visible,:has(:focus-visible))_.row-actions]:flex [&:hover]:bg-(--row-hover) [&:hover]:text-foreground [&.active]:text-foreground [&.active:hover]:bg-transparent [&.active]:[box-shadow:none] isolate [&.archived]:[opacity:0.6] [&.done:not(.active):not(:hover):not(:focus-visible):not(:has(:focus-visible))]:[opacity:0.65] [&_.row-actions]:hidden [&_.row-actions]:mr-0 [&_.row-actions:has([aria-expanded='true'])]:flex [&_>_:not(.task-title)]:mt-0 [&_.task-actions]:hidden [&_.task-actions]:opacity-100 [&_.task-actions]:gap-1 [&_.task-actions_>_button]:size-5 [&:hover_.task-actions]:flex [&:is(:focus-visible,:has(:focus-visible))_.task-actions]:flex [&:hover_.task-trailing]:hidden [&:is(:focus-visible,:has(:focus-visible))_.task-trailing]:hidden [&:hover_.task-head_.task-pin]:hidden [&:is(:focus-visible,:has(:focus-visible))_.task-head_.task-pin]:hidden [&:hover_.task-head_.agent-stack]:hidden [&:is(:focus-visible,:has(:focus-visible))_.task-head_.agent-stack]:hidden [transition:background-color_140ms_ease,_color_140ms_ease] flex items-center gap-2 text-muted-foreground cursor-default [transition:background_0.1s_var(--ease),_color_0.1s_var(--ease)] ${compact ? COMPACT_ROW_CLASS : wide ? WIDE_ROW_CLASS : `text-body leading-5 ${context ? 'min-h-11' : 'min-h-[30px]'}`} rounded-(--radius-s) py-0 pr-2 pl-2 relative ${active ? ' active' : ''}${selected ? ' selected bg-accent' : ''}${archived ? ' archived' : done ? ' done' : ''}`}
          style={indent === null ? undefined : { paddingLeft: `${indent}px` }}
          role="button"
          tabIndex={0}
          aria-disabled={!openable || undefined}
          onClick={(e: React.MouseEvent<HTMLElement>) => {
            if (renaming) return
            if (selectable && (e.metaKey || e.ctrlKey)) return threadSelection.toggle(task.id)
            if (selectable && e.shiftKey) {
              return threadSelection.range(
                task.id,
                listedThreadIds(),
                onScreen ? (store()?.ui.activeTaskId ?? null) : null,
              )
            }
            // A plain click leaves selection mode and opens the thread, as in a file list.
            if (picked.size) threadSelection.clear()
            if (openable) pickThen('sidebar', rowKey, open)
          }}
          onDoubleClick={() => {
            if (!unavailable && canWrite()) setRenaming(true)
          }}
          onKeyDown={(e) => {
            if (!unavailable) contextMenu.onKeyDown(e)
            if (openable && e.key === 'Enter' && !renaming) open()
          }}
        >
          {active && <SelectionGlide group="sidebar" className="bg-(--row-selected)" />}
          {/* A chat's mark, which no thread has, is how the two are told apart at a glance, as on the phone. */}
          {inChats && (
            <span
              className="chat-mark flex size-5 flex-none items-center justify-center self-center text-(--text-3)"
              role="img"
              aria-label={t('Chat')}
            >
              <MessagesSquare size={14} aria-hidden="true" />
            </span>
          )}
          {compact ? (
            compactContent
          ) : wide ? (
            wideContent
          ) : (
            <>
              {/* Where the work lands goes on a second line only when there is something to say, so no row carries an
                empty one; titles keep one left edge either way. */}
              <span className={`flex min-w-0 flex-1 flex-col text-left${context ? ' py-1' : ''}`}>
                <span className="task-head flex h-5 min-w-0 items-center gap-1.5">
                  {title('task-title min-w-0 flex-1 overflow-hidden whitespace-nowrap')}
                  {!renaming && (
                    <>
                      <TaskEnd task={task} unread={unread} done={done} timeOnly={line !== undefined || !!chat}>
                        <span className={`${ROW_ACTIONS_CLASS} task-actions`} hidden={viewOnly}>
                          {actionButtons}
                        </span>
                      </TaskEnd>
                      {/* Every icon sits in one group at the row's right edge, as on the context line of a two-line row. */}
                      {!context && (
                        <span className="task-trailing flex flex-none items-center gap-1">
                          {markers}
                          {agents}
                        </span>
                      )}
                    </>
                  )}
                </span>
                {context && (
                  <span className="task-context flex h-4 min-w-0 items-center gap-1 text-caption text-muted-foreground">
                    <span className="flex min-w-0 flex-1 items-center gap-1">
                      {request && (
                        <span className="task-request min-w-0 flex-1 truncate text-need">
                          {rowRequestText(request)}
                        </span>
                      )}
                      {!request && place && (
                        <span className="task-project flex max-w-[60%] flex-none items-center gap-1 truncate">
                          {projectMark}
                          <span className="truncate">{place}</span>
                        </span>
                      )}
                      {!request && place && (branch || line) && <span aria-hidden>·</span>}
                      {!request && line && (
                        <span className={cn('task-line min-w-0 truncate', line.tone === 'bad' && 'text-bad')}>
                          {line.text}
                        </span>
                      )}
                      {!request && branch && <BranchFact branch={branch} worktree={task.mode === 'worktree'} />}
                    </span>
                    {subthreads && <SubthreadsToggle {...subthreads} />}
                    {markers}
                    {!renaming && agents}
                  </span>
                )}
              </span>
              {!chat && !renaming && <NeedsYouAction task={task} disabled={unavailable} />}
            </>
          )}
        </HoverCardTrigger>
        <ThreadHoverCard
          task={task}
          status={status}
          projectName={task.projectId === NO_PROJECT ? undefined : projectName}
          projectIcon={projectIcon}
          hostName={hostName || undefined}
          workspaceName={workspaceName}
          sharedWorkspace={sharedWorktree}
          offline={!onScreen && host.status !== 'connected'}
          instant={hover.instant}
        />
      </HoverCard>
      {contextMenu.menu}
      {error && <div className={ROW_ERROR_CLASS}>{error}</div>}
      {menu.dialogs}
    </>
  )
}

/**
 * The list's two-line row. Its first line ends in the glyph and time; the actions replace the time on hover and focus,
 * in the line's flow, so the title truncates before them, the glyph stays and the row keeps its height.
 */
const WIDE_ROW_CLASS =
  'h-12 min-h-12 items-start! py-1.5! [&_.task-mark]:h-5 [&_.task-mark]:self-center text-control leading-5 [&_.task-trailing]:h-5 [&_.task-trailing]:self-center [&_.task-actions]:h-5'

/** A chat's threads keep to one line, at the height of a navigation row, so many of them still scan. */
const COMPACT_ROW_CLASS =
  'h-(--row-nav) min-h-(--row-nav) [&_.task-mark]:h-5 [&_.task-mark]:self-center text-control leading-5 [&_.task-trailing]:h-5 [&_.task-trailing]:self-center [&_.task-actions]:h-5'

/** A status word's colour: amber when it needs the person, red when it failed, the run colour while it works. */
const wordTone = (tone: 'need' | 'bad' | 'run' | 'held' | 'ok' | 'accent' | undefined) =>
  tone === 'need'
    ? 'text-need'
    : tone === 'bad'
      ? 'text-bad'
      : tone === 'ok'
        ? 'text-ok'
        : tone === 'accent'
          ? TONE_TEXT.accent
          : tone === 'run'
            ? 'text-(--run)'
            : tone === 'held'
              ? // Waiting its turn is not done: the running colour, softened.
                'text-(--run) opacity-70'
              : 'text-muted-foreground'

/** Each level a thread sits under the one that started it indents its row, up to a few levels. */
const INDENT_PX = 14
const MAX_INDENT = 3

/**
 * Shows or hides the threads a thread started, listed under it, like a folder's disclosure: a quiet chevron, since the
 * row's status line already counts them. Its name says how many and whether one needs the person.
 */
function SubthreadsToggle({
  count,
  open,
  onToggle,
  attention = false,
  current = false,
}: {
  count: number
  open: boolean
  onToggle: () => void
  attention?: boolean
  /** Closed with the thread on screen among them. */
  current?: boolean
}) {
  useLanguage()
  const label = open ? t('Hide {0} threads it started', { 0: count }) : t('Show {0} threads it started', { 0: count })
  return (
    <Button
      variant="ghost"
      size="xs"
      // Open or closed, only the chevron turns: the open state takes no fill of its own.
      className="h-4 min-h-4 flex-none rounded-(--radius-s) px-0.5 text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground hover:aria-expanded:bg-hover hover:aria-expanded:text-foreground aria-[current=true]:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
      aria-expanded={open}
      aria-current={current || undefined}
      aria-label={attention ? `${label} · ${t('A thread needs you')}` : label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        releasePointerFocus(e)
        onToggle()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <ChevronRight size={11} aria-hidden className={`transition-transform${open ? ' rotate-90' : ''}`} />
    </Button>
  )
}

/**
 * The state word at the end of a thread row's second line, coloured when the thread needs the person, failed or works,
 * with what it is about (the request, the step) in its tooltip. A finished thread's heavier title says it all, and an idle
 * one says nothing, as on the phone. A thread waiting its turn, or on threads it started that are still at work, says it
 * with its mark alone, whose tooltip gives its place in line or what it waits on, so a list of waiting threads does not
 * repeat one word; one of those threads asking the person or failing is said in words.
 */
function wideState(
  task: Task,
  status: ThreadStatus | null,
  request: ThreadInputRequest | null,
  line: { text: string; tone?: 'bad' } | null | undefined,
  waits: WaitedThreadsLine | null,
): { word?: string; tone?: 'need' | 'bad' | 'run' | 'held' | 'ok' | 'accent'; title?: string } {
  if (line) return { word: line.text, tone: line.tone, title: line.text }
  if (waits && waits.tone !== 'quiet') {
    const word = t(waits.text, waits.values)
    return { word, tone: waits.tone, title: word }
  }
  if (waits || status?.kind === 'waiting') return {}
  const kind = status ? statusKind(status) : null
  const tone =
    kind === 'needs-you'
      ? 'need'
      : kind === 'failed'
        ? 'bad'
        : kind === 'running'
          ? 'run'
          : rowEmphasis(status, waits) === 'held'
            ? 'held'
            : undefined
  const step = kind === 'running' && status?.kind !== 'checks' ? task.step : null
  // The row says the same word as the phone's ("Working"); the live step it is on is in the tooltip.
  const word = showsStateWord(status) ? t(status.short, status.values) : undefined
  const detail = request
    ? rowRequestText(request)
    : step
      ? [t(step.label), step.detail].filter(Boolean).join(' · ')
      : null
  // A blocked goal's row keeps its one word; why it is blocked is in the summary.
  const summary = status?.kind === 'blocked' ? t(status.full, status.values) : word
  return { word, tone, title: [summary, detail].filter(Boolean).join(' · ') || undefined }
}

/** Each count's colour on a chat's status line: the running colour, softened for waiting, amber for needs you. */
const SUMMARY_TONE: Record<StartedCountPart['kind'], string> = {
  working: 'text-(--run)',
  waiting: 'text-(--run) opacity-70',
  'needs-you': 'text-need',
}

/** A chat's status line: how the threads under it stand, each count in its state's colour, "4 working · 1 needs you". */
function StatusLine({ parts }: { parts: StartedCountPart[] }) {
  useLanguage()
  return (
    <span className="task-summary flex min-w-0 items-center gap-1 overflow-hidden font-medium whitespace-nowrap">
      {parts.map((part, index) => (
        <Fragment key={part.kind}>
          {index > 0 && (
            <span className="flex-none font-normal text-muted-foreground" aria-hidden="true">
              ·
            </span>
          )}
          <span className={cn('truncate', SUMMARY_TONE[part.kind])}>{t(part.text, part.values)}</span>
        </Fragment>
      ))}
    </span>
  )
}

function otherPullRequestsNote(count?: number): string {
  return count ? `. ${t('{0} more linked pull requests', { 0: count })}` : ''
}

/** "+N" beside a row's pull request when its thread links others; it adds a few characters, never a line. */
function OtherPullRequests({ count }: { count?: number }) {
  if (!count) return null
  return (
    <span
      className="flex-none text-caption font-medium tabular-nums text-muted-foreground"
      title={t('{0} more linked pull requests', { 0: count })}
      aria-hidden="true"
    >
      +{count}
    </span>
  )
}

/** How much of a branch's end stays when its name is cut in the middle. */
const BRANCH_TAIL = 12

/**
 * A branch cut in the middle with one ellipsis, as the phone cuts it, so both its prefix ("feat/") and its distinctive
 * end stay readable. The end keeps its width inside the box, which clips it only on a line too narrow for it. A
 * worktree's branch says so in its icon's label.
 */
function BranchFact({ branch, worktree }: { branch: string; worktree: boolean }) {
  const cut = branch.length > BRANCH_TAIL * 2 ? branch.length - BRANCH_TAIL : branch.length
  return (
    <span className="task-branch flex min-w-0 flex-[0_1_auto] items-center gap-0.5 overflow-hidden" title={branch}>
      {worktree && <GitBranch size={11} className="flex-none" aria-label={t('Isolated worktree')} />}
      <span className="flex min-w-0 overflow-hidden whitespace-nowrap" aria-label={branch}>
        <span className="min-w-0 truncate" aria-hidden="true">
          {branch.slice(0, cut)}
        </span>
        {cut < branch.length && (
          <span className="flex-none" aria-hidden="true">
            {branch.slice(cut)}
          </span>
        )}
      </span>
    </span>
  )
}
