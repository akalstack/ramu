import { hostAway } from '@ramu/shared/chat/waitingSend'
import { RowMark } from '@/components/project-mark'
import { pickThen, useChosen } from '../../lib/selection'
import { cn } from 'cn'
import {
  otherOpenPullRequests,
  pullRequestRowMark,
  pullRequestRowText,
  pullRequestTotalsText,
  taskPullRequestState,
} from '@ramu/shared/pullRequestState'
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
import { forkedFrom } from '@ramu/shared/chat/threadFork'
import { isConversation } from '@ramu/shared/chat/conversations'
import { rowHostName, shortHostName } from '@ramu/shared/hostLabel'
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
  Clock,
  Ellipsis,
  GitBranch,
  GitFork,
  Pin,
  PinOff,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from '@/icons'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { NO_PROJECT, type Task, type TaskPullRequest, type ThreadInputRequest } from '@ramu/shared/types'
import { formatCount, t, useLanguage } from '../../i18n'
import { useContextMenu, type MenuEntry } from '../../Menu'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { useRowSelect, useRowStoreReader, type WorkspaceApi } from '../../workspace/workspace'
import { useUnsentMessages } from '../../views/agent/lib/unsentSubmissions'
import { useWaitingMessages } from '../../composer/outbox'
import { FadeText } from '../../FadeText'
import { ICON_BUTTON_CLASS } from './constants'
import { InlineEdit } from './InlineEdit'
import { TaskEnd, useStateIconIsPullRequest, WaitWords } from './TaskStateIcon'
import { useRowStatus, useRowWaiting } from './useRowStatus'
import { rowWaits } from './WaitedThreads'
import type { WaitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { chatRowStands, type ThreadBoardCount } from '@ramu/shared/chat/threadBoard'
import { AgentStack } from './AgentStack'
import { PullRequestIcon, PullRequestStateMark } from '../../git/PullRequestIcon'
import { runThreadAction } from '../../workspace/threadActions'
import { useThreadMenu } from '../../workspace/threadMenu'
import { openChatContext } from '../../chat/openInstructions'
import { type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { ThreadHoverCard } from './ThreadHoverCard'
import { ProjectHoverCard } from './ProjectHoverCard'
import { readCardAhead } from './hoverCardData'
import { transcriptsAhead } from '../../views/agent/lib/transcriptsAhead'
import { whileInSight } from '../../lib/whileInSight'
import { rowRequest, rowRequestText } from './rowRequest'
import { HoverCard, HoverCardTrigger } from '@/components/ui/hover-card'
import { HOVER_OPEN_DELAY_MS, useHoverIntent } from '../../lib/hoverIntent'
import { statusKind, statusStanding, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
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
  earlierRuns,
  hideAgents = false,
  line,
  summary,
  hideHost = false,
  onOpen,
  wide,
  oneLine = false,
  chat,
  inChats = false,
  ofChat = false,
}: {
  task: Task
  projectName?: string
  /** The thread's repository, whose icon leads the row; none for a thread outside any. */
  projectIcon?: { id: string; name: string }
  /**
   * What the second line says in place of the branch, such as a thread's live line or its outcome; `tone` `bad` for a
   * failure. Null says nothing there, and no branch either.
   */
  line?: { text: string; tone?: 'bad' } | null
  /** How the threads under a chat stand, which its row's status line says ("4 working · 1 needs you"). */
  summary?: ThreadBoardCount[]
  /** Every row in the list is on the same host, which the list already names. */
  hideHost?: boolean
  /** Older quiet runs of the same routine folded into this row. */
  earlierRuns?: number
  /** Every row in the list has the same one agent, so naming it here would repeat what every row says. */
  hideAgents?: boolean
  /** Called once the thread opens, so a list shown over the window can get out of the way. */
  onOpen?: () => void
  /**
   * The thread list's two-line row, as the phone's reads: the title, then its glyph and time; under it its project and
   * one fact, with its state word at the end. The row's actions take the time's place on hover.
   */
  wide?: boolean
  /**
   * The thread summary's row, one line: its repository's icon, the title with all the room there is, then its mark with
   * its state word or else its time. A project name given is only said by a screen reader.
   */
  oneLine?: boolean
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
   * In a chat's own list, where every thread is the chat's. With several hosts each row names its own, this computer by
   * its real name: the list reads the same from whichever computer it is opened on.
   */
  ofChat?: boolean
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
  // In the sidebar a thread's place leaves out this computer: only one running elsewhere names where. A chat always names its
  // host, also while it leads threads (the phone's rows do the same), and says Offline when it cannot be reached.
  // Nor is one still connecting offline: the hosts footer says it once for all of them.
  const offlineHost = !onScreen && hostAway(host.status)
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
    : ofChat
      ? hostName && computer && [rowHostName(computer), offlineHost ? t('Offline') : ''].filter(Boolean).join(' · ')
      : computer?.local
        ? undefined
        : hostName
  // A chat app conversation's thread has no project; the chat app it lives in takes the project's place.
  const placeName = task.projectId === NO_PROJECT && task.channel ? task.channel.name : projectName
  const place = [placeHost, placeName].filter(Boolean).join(' · ')
  // Threads of the host on screen can be picked together for a bulk action, where the list offers one.
  const bulk = useBulkActionsContext()
  const picked = useThreadSelection()
  const selectable = !!bulk && onScreen && !unavailable
  const selected = selectable && picked.has(task.id)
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
  const branch = ownBranch && !derivedBranch(ownBranch, task.title, task.branchFromTitle) ? ownBranch : null
  // A thread waiting on the person says what for on its second line, in place of where its work lands.
  const request = rowRequest(task)
  const context = !!place || !!branch || !!request || !!line
  const sharedWorktree = useRowSelect(
    (ws) => !!task.workspaceId && (ws?.tasks ?? []).some((t) => t.id !== task.id && t.workspaceId === task.workspaceId),
  )
  const shownActive = useRowSelect((ws) => onScreen && ws?.ui.activeTaskId === task.id && !ws.composing)
  // Marked as chosen from the click on, while the thread itself is still being drawn (lib/selection.ts).
  const rowKey = `thread:${host.id}:${task.id}`
  // A chat's list stands beside the sidebar, whose chat keeps its highlight while a thread opens.
  const picks = ofChat ? 'chat-threads' : 'sidebar'
  const active = useChosen(picks, rowKey, chat ? chat.selected : shownActive)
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
  const outboxed = useWaitingMessages(task.id, host.id)
  const unsent = useUnsentMessages(task.id, host.id)
  const waiting = useRowWaiting(task.id, [outboxed, unsent], host.status)
  const waitingLabel =
    waiting &&
    t(waiting.count === 1 ? '1 message waiting to send' : '{0} messages waiting to send', { '0': waiting.count })
  const waitingMark = waiting && (
    <span
      className={`flex flex-none items-center gap-0.5 text-caption tabular-nums ${waiting.attention ? 'text-need' : 'text-muted-foreground'}`}
      title={waitingLabel || undefined}
      role="img"
      aria-label={waitingLabel || undefined}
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
      '1': pullRequestRowText(task.pullRequest, t),
    }) + otherPullRequestsNote(task.pullRequest)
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
      <OtherPullRequests pr={task.pullRequest} />
    </span>
  )
  const pinMark = task.pinnedAt && !archived && (
    <Pin size={12} className="task-pin muted text-muted-foreground mode-icon flex-none" aria-label={t('Pinned')} />
  )
  const markers = (
    <>
      {waitingMark}
      {task.startedFrom && !ofChat && (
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

  /** A quick action: the row changes at once and the host confirms after; a refusal puts it back with a toast. */
  const change = (patch: ThreadPatch, call: () => Promise<unknown>, kind: string): Promise<boolean> => {
    const ws = store()
    if (!canWrite() || !ws) return Promise.resolve(false)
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

  // Only a row picked with others follows every thread: its menu says what fits all of them.
  const everyThread = useRowSelect((ws) => (selected && picked.size > 1 ? ws?.tasks : undefined))
  const group = everyThread?.filter((entry) => picked.has(entry.id)) ?? null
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
  const menuOpens = !unavailable
  const contextMenu = useContextMenu(`${task.title} actions`, group && !viewOnly ? groupItems : menu.entries)

  // Whatever is in sight may be opened next, so its last turns are read while the window is idle.
  const rowElement = useRef<HTMLDivElement>(null)
  useEffect(
    () => (unavailable ? undefined : whileInSight(rowElement.current, () => transcriptsAhead.listed(host.id, task.id))),
    [unavailable, host.id, task.id],
  )
  // The preview stays away while the row is being renamed or its menu is open.
  const hover = useHoverIntent(renaming || !!contextMenu.menu, {
    onNear: () => {
      if (unavailable) return
      transcriptsAhead.near(host.id, task.id)
      readCardAhead(host.id, task, viewOnly)
    },
  })
  const status = useRowStatus(task, unread, done)
  const actionButtons = (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        disabled={!menuOpens}
        aria-haspopup="menu"
        aria-expanded={!!contextMenu.menu}
        aria-label={isConversation(task) ? t('Project actions') : t('Thread actions')}
        title={t('More actions')}
        onClick={(e) => {
          e.stopPropagation()
          contextMenu.openBelow(e.currentTarget)
        }}
      >
        <Ellipsis size={14} />
      </Button>
      {/* A chat is talked to, never finished: its row offers no Mark done, as its menu does not, but Archive in one click. */}
      {!kept && !archived && isConversation(task) && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={unavailable}
          aria-label={t('Archive project')}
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
          aria-label={isConversation(task) ? t('Naming project') : t('Naming thread')}
        />
      )}
    </>
  )
  // While its agent waits on threads it says which or how many.
  const waits = (wide || oneLine) && !line && !done ? rowWaits(task) : null
  const state = wide || oneLine ? wideState(task, status, request, line, waits) : null
  // A thread outside any project leaves the chip out; a chat app's conversation is named by its app instead.
  const chip = threadRowPlace({
    project: task.projectId === NO_PROJECT ? undefined : projectName,
    channel: task.channel?.name,
    inChats,
  })
  const fact = threadRowFact({
    pullRequest: task.pullRequest,
    branch,
    title: task.title,
    branchFromTitle: task.branchFromTitle,
  })
  // One sign of where the pull request stands: a mark after its number, which leaves its shape grey, or that shape's
  // own colour. The words are in the tooltip and the preview, so the project keeps the room for its name.
  const rowMark = fact?.kind === 'pull-request' ? pullRequestRowMark(fact.pullRequest) : null
  // In a chat's own list the host is a part of its own, which gives way after the branch and before the repository.
  const hostText = ofChat ? placeHost : undefined
  const placeText = [chip, hostText ? '' : placeHost].filter(Boolean).join(' · ')
  const emphasis = rowEmphasis(status, waits)
  // Work under way reads first: an idle thread steps back, and one marked done further still (its whole row fades).
  const titleTone = rowTitleBright(emphasis)
    ? 'text-foreground'
    : cn(done ? 'text-(--text-3)' : 'text-(--text-2)', '[.task-row.active_&]:text-foreground')
  // A chat's line says how the threads under it stand; its own state word joins it only when the chat itself asks,
  // failed or stands at a usage limit, since the line already counts a thread of it that does.
  const stands = summary && chatRowStands(summary, status)
  const ownWord =
    state?.word && (!stands || stands.own || (!waits && (state.tone === 'need' || state.tone === 'bad'))) ? state : null
  // The end of the first line is one slot as wide as the wider of its two contents, so the title keeps its width and
  // nothing moves as they swap (`swap-row`). A screen reader on the row still hears the mark and time.
  const lineEnd = (rest: ReactNode) => (
    <span className="task-end grid h-5 flex-none items-center justify-items-end self-center *:[grid-area:1/1]">
      <span className={cn('task-rest flex items-center gap-1.5', !viewOnly && 'swap-rest')}>{rest}</span>
      {!viewOnly && (
        <span className="task-actions swap-actions flex items-center gap-1 [&>button]:size-5">{actionButtons}</span>
      )}
    </span>
  )
  const wideContent = (
    <TaskEnd task={task} unread={unread} done={done} timeOnly hidePullRequestState={!!rowMark}>
      {/* Two lines on every row, as the phone's list reads, so the list keeps one rhythm. The first: the title, then the
          glyph and time (TaskEnd's), which the actions replace on hover and focus. The second: its project, then
          one fact (its pull request, else its branch), with its state word and small marks at the end; a chat, which
          has no project, names its host there. The mark before both says which repository it is in. */}
      {(end) => (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex h-5 min-w-0 items-baseline gap-1.5">
            {/* Bright while at work, waiting its turn, asking or failed, softer once idle and dim once done, except on
                the row that is open; unread is a heavier title, never brightness. */}
            {title(
              'task-title min-w-0 flex-1 overflow-hidden whitespace-nowrap',
              cn(titleTone, unread && 'font-medium'),
            )}
            {!renaming && lineEnd(end)}
          </span>
          {/* Every part clips inside its own box, so a long project, branch or state word truncates with one ellipsis
              and never draws over the part beside it; the line keeps its height. */}
          <span className="task-detail flex h-4 min-w-0 items-center gap-1.5 overflow-hidden text-caption leading-4 text-muted-foreground">
            {placeText && (
              <span className="task-place flex min-w-0 flex-[0_1_auto] items-center gap-1 overflow-hidden">
                <span className="truncate">{placeText}</span>
              </span>
            )}
            {placeText && hostText && (
              <span className="flex-none" aria-hidden="true">
                ·
              </span>
            )}
            {hostText && (
              <span className="task-host min-w-0 flex-[0_20_auto] truncate" title={hostText}>
                {hostText}
              </span>
            )}
            {(placeText || hostText) && fact && (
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
                {rowMark ? (
                  <PullRequestIcon pr={fact.pullRequest} size={12} className="*:text-muted-foreground" />
                ) : (
                  !leadsWithPullRequest && pullIcon
                )}
                <span className="flex-none tabular-nums" aria-hidden="true">
                  #{fact.pullRequest.number}
                </span>
                {/* 6px from the number, so the mark reads as its own fact and not as part of the number. */}
                {rowMark && (
                  <span className="ml-0.5 inline-flex flex-none">
                    <PullRequestStateMark
                      icon={rowMark.icon}
                      tone={rowMark.tone}
                      running={rowMark.running}
                      size={12}
                      inRow
                    />
                  </span>
                )}
                <OtherPullRequests pr={fact.pullRequest} />
              </span>
            ) : fact?.kind === 'branch' ? (
              <BranchFact branch={fact.branch} worktree={task.mode === 'worktree'} first={!!hostText} />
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
              {!!stands?.parts.length && <StatusLine parts={stands.parts} />}
              <span className="task-marks flex flex-none items-center gap-1 empty:hidden">{markers}</span>
            </span>
          </span>
        </span>
      )}
    </TaskEnd>
  )
  const word = state?.word && (
    <span className={cn('task-state-word text-caption whitespace-nowrap', wordTone(state.tone))} title={state.title}>
      {state.word}
    </span>
  )
  const oneLineContent = (
    <TaskEnd task={task} unread={unread} done={done} word={word || undefined}>
      {(_end, { mark, time }) => (
        <>
          {title('task-title min-w-0 flex-1 overflow-hidden whitespace-nowrap', titleTone)}
          {!renaming && (
            <>
              {/* The panel has no room for both names, and the title says more: its mark and preview show the repository. */}
              {chip && <span className="task-place sr-only">{chip}</span>}
              {/* A thread with work to review has no state of its own to mark: its pull request says it. */}
              {lineEnd(
                <>
                  {mark ?? pullIcon}
                  {time}
                </>,
              )}
            </>
          )}
        </>
      )}
    </TaskEnd>
  )
  return (
    <>
      {/* The preview fills in what the row leaves out to stay short: the goal, the agents, the branch and the folder. */}
      <HoverCard open={hover.open} onOpenChange={hover.onOpenChange}>
        <HoverCardTrigger
          delay={HOVER_OPEN_DELAY_MS}
          // It goes as the pointer leaves; on the way into the card it stays.
          closeDelay={0}
          {...hover.triggerProps}
          render={<div ref={rowElement} />}
          data-thread-motion-row=""
          data-task-row=""
          data-task-id={task.id}
          aria-selected={selectable ? selected : undefined}
          onContextMenu={menuOpens ? contextMenu.onContextMenu : undefined}
          data-menu-open={contextMenu.menu ? '' : undefined}
          className={`task-row row-over swap-row [&:is(:hover,[data-menu-open])]:bg-(--row-hover) [&:is(:hover,[data-menu-open])]:text-foreground [&.active]:text-foreground [&.active]:bg-(--row-selected) [&.active:is(:hover,[data-menu-open])]:bg-(--row-selected-hover) [&.active]:[box-shadow:none] [&.archived]:[opacity:0.6] [&.done:not(.active):not(:hover):not([data-menu-open]):not(:focus-visible):not(:has(:focus-visible))]:[opacity:0.65] [&_>_:not(.task-title)]:mt-0 flex items-center gap-2 text-muted-foreground cursor-default ${wide ? WIDE_ROW_CLASS : oneLine ? 'h-8 min-h-8 text-control' : `text-body leading-5 ${context ? 'min-h-11' : 'min-h-[30px]'}`} rounded-(--radius-s) py-0 pr-2 pl-2 relative ${active ? ' active' : ''}${selected ? ' selected bg-accent' : ''}${archived ? ' archived' : done ? ' done' : ''}`}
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
            if (openable) pickThen(picks, rowKey, open)
          }}
          onDoubleClick={() => {
            if (!unavailable && canWrite()) setRenaming(true)
          }}
          onKeyDown={(e) => {
            if (menuOpens) contextMenu.onKeyDown(e)
            if (openable && e.key === 'Enter' && !renaming) open()
          }}
        >
          {/* A board against a repository's icon tells a project from a thread at a glance, as on the phone, and both
              titles start at one edge. It is identity only: how the thread stands is at the row's end. */}
          <span
            className="row-mark flex size-5 flex-none items-center justify-center self-center text-(--text-3)"
            {...(isConversation(task) ? { role: 'img', 'aria-label': t('Project') } : { 'aria-hidden': true })}
          >
            <RowMark task={task} repository={projectIcon} />
          </span>
          {wide ? (
            wideContent
          ) : oneLine ? (
            oneLineContent
          ) : (
            <>
              {/* Where the work lands goes on a second line only when there is something to say, so no row carries an
                empty one; titles keep one left edge either way. */}
              <span className={`flex min-w-0 flex-1 flex-col text-left${context ? ' py-1' : ''}`}>
                <span className="task-head flex h-5 min-w-0 items-center gap-1.5">
                  {title('task-title min-w-0 flex-1 overflow-hidden whitespace-nowrap')}
                  {!renaming && (
                    <TaskEnd task={task} unread={unread} done={done} timeOnly={line !== undefined || !!chat}>
                      {(end) =>
                        lineEnd(
                          <>
                            {end}
                            {/* Every icon sits in one group at the row's right edge, as on the context line of a two-line row. */}
                            {!context && (
                              <span className="task-trailing flex flex-none items-center gap-1">
                                {markers}
                                {agents}
                              </span>
                            )}
                          </>,
                        )
                      }
                    </TaskEnd>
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
                    {markers}
                    {!renaming && agents}
                  </span>
                )}
              </span>
            </>
          )}
        </HoverCardTrigger>
        {isConversation(task) ? (
          <ProjectHoverCard
            task={task}
            offline={offlineHost}
            viewOnly={viewOnly}
            instant={hover.instant}
            onAct={hover.put}
            {...(viewOnly || unavailable || archived ? {} : { onPin: () => void togglePin() })}
            {...(unavailable
              ? {}
              : {
                  onThreads: menu.actions.showThreads,
                  onDetails: menu.actions.showDetails,
                  ...(viewOnly
                    ? {}
                    : {
                        onFiles: menu.actions.showFiles,
                        onContext: () => openChatContext({ hostId: host.id, taskId: task.id }),
                      }),
                })}
          />
        ) : (
          <ThreadHoverCard
            task={task}
            status={status}
            done={done}
            projectName={task.projectId === NO_PROJECT ? undefined : projectName}
            projectIcon={projectIcon}
            hostName={hostName || undefined}
            workspaceName={workspaceName}
            sharedWorkspace={sharedWorktree}
            offline={offlineHost}
            instant={hover.instant}
            onAct={hover.put}
            listedUnderOrigin={() => ofChat && startedByProject(task, store())}
            {...(viewOnly || unavailable || archived ? {} : { onPin: () => void togglePin() })}
            {...(viewOnly || unavailable ? {} : { onPullRequests: menu.actions.showPullRequests })}
          />
        )}
      </HoverCard>
      {contextMenu.menu}
      {menu.dialogs}
    </>
  )
}

/** The list's two-line row, whose height never changes. */
const WIDE_ROW_CLASS = 'h-12 min-h-12 items-start! py-1.5! text-control leading-5'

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
              ? 'text-(--text-2)'
              : 'text-muted-foreground'

/**
 * The state word at the end of a thread row's second line, coloured when the thread needs the person, failed or works,
 * with what it is about (the request, the step) in its tooltip. A finished thread's heavier title says it all, and an idle
 * one says nothing, as on the phone. A waiting thread says what for, and until when or for how long, in grey; its place
 * in line is in the tooltip.
 */
function wideState(
  task: Task,
  status: ThreadStatus | null,
  request: ThreadInputRequest | null,
  line: { text: string; tone?: 'bad' } | null | undefined,
  waits: WaitedThreadsLine | null,
): { word?: ReactNode; tone?: 'need' | 'bad' | 'run' | 'held' | 'ok' | 'accent'; title?: string } {
  if (line) return { word: line.text, tone: line.tone, title: line.text }
  if (waits) {
    const word = t(waits.text, waits.values)
    return { word, tone: waits.tone === 'quiet' ? 'held' : waits.tone, title: word }
  }
  if (status && statusStanding(status) === 'waiting')
    return { word: <WaitWords status={status} />, tone: 'held', title: t(status.full, status.values) }
  const kind = status ? statusKind(status) : null
  const tone =
    kind === 'needs-you' || status?.kind === 'blocked'
      ? 'need'
      : kind === 'failed'
        ? 'bad'
        : kind === 'running'
          ? 'run'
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

/** Each count's colour on a chat's status line: the running colour, amber for needs you. */
const SUMMARY_TONE: Record<ThreadBoardCount['group'], string> = {
  working: 'text-(--run)',
  waiting: 'text-muted-foreground',
  'needs-you': 'text-need',
  review: 'text-muted-foreground',
}

/** A chat's status line: how the threads under it stand, each count in its state's colour, "4 working · 1 needs you". */
function StatusLine({ parts }: { parts: readonly ThreadBoardCount[] }) {
  useLanguage()
  return (
    <span className="task-summary flex min-w-0 items-center gap-1 overflow-hidden font-medium whitespace-nowrap">
      {parts.map((part, index) => (
        <Fragment key={part.group}>
          {index > 0 && (
            <span className="flex-none font-normal text-muted-foreground" aria-hidden="true">
              ·
            </span>
          )}
          <span className={cn('truncate', SUMMARY_TONE[part.group])}>{t(part.text, part.values)}</span>
        </Fragment>
      ))}
    </span>
  )
}

/** Whether a project's own conversation started this thread, which the project's list of its threads says already. */
function startedByProject(task: Task, store: WorkspaceApi | null): boolean {
  const origin = task.startedFrom
  if (!origin?.taskId || origin.host || forkedFrom(origin)) return false
  const from = store?.task(origin.taskId)
  return !!from && isConversation(from)
}

/** How all of a thread's pull requests stand, after what its row says of one; nothing for a thread with one. */
function otherPullRequestsNote(pr: TaskPullRequest): string {
  const totals = pullRequestTotalsText(pr, t)
  return totals ? `. ${t('Pull requests')}: ${totals}` : ''
}

/** "+N" beside a row's pull request while its thread has other open ones; it adds a few characters, never a line. */
function OtherPullRequests({ pr }: { pr: TaskPullRequest }) {
  const count = otherOpenPullRequests(pr)
  if (!count) return null
  return (
    <span className="flex-none text-caption font-medium tabular-nums text-muted-foreground" aria-hidden="true">
      +{count}
    </span>
  )
}

/** How much of a branch's end stays when its name is cut in the middle. */
const BRANCH_TAIL = 12

/**
 * A branch cut in the middle with one ellipsis, as the phone cuts it, so both its prefix ("feat/") and its distinctive
 * end stay readable. The end keeps its width inside the box, which clips it only on a line too narrow for it. A
 * worktree's branch says so in its icon's label. `first`: it gives way before the parts beside it, down to a few letters.
 */
function BranchFact({ branch, worktree, first = false }: { branch: string; worktree: boolean; first?: boolean }) {
  const cut = branch.length > BRANCH_TAIL * 2 ? branch.length - BRANCH_TAIL : branch.length
  return (
    <span
      className={cn(
        'task-branch flex items-center gap-0.5 overflow-hidden',
        first ? 'min-w-8 flex-[0_400_auto]' : 'min-w-0 flex-[0_1_auto]',
      )}
      title={branch}
    >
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
