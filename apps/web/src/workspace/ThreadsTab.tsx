import { cn } from 'cn'
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  THREAD_BOARD_GROUPS,
  THREAD_BOARD_LABELS,
  type PlacedThread,
  type ThreadBoardGroup,
} from '@ramu/shared/chat/threadBoard'
import { isConversation } from '@ramu/shared/chat/conversations'
import { BOARD_VIEW, boardChoices, narrowing } from '@ramu/shared/chat/workViews'
import { listSteps, type ListSteps } from '@ramu/shared/listSteps'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { rowHostName } from '@ramu/shared/hostLabel'
import type { Project, Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ListDetail } from '@/components/list-detail'
import { StatusGlyph } from '@/components/status-glyph'
import { ChevronDown, CirclePause, Play, ThreadGlyph } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { formatCount, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { setFoldChoice, useFoldChoices, useKeptState } from '../lib/folds'
import { useHandler } from '../lib/steadyProps'
import { VirtualList } from '../lib/VirtualList'
import { ThreadSwitcher } from './ThreadSwitcher'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import type { DoneLine } from '@ramu/shared/chat/threadFold'
import { MoreDoneLine } from '../navigation/ThreadFoldLine'
import { useComputers } from './computers'
import { useChatNeedsPerson, useChatWork } from '../work/useChatWork'
import { besideThreadList, panelContent } from './paneSizes'
import { EMPTY_TASK_UI, panelTabs } from './workspaceModel'
import { paneKey, setBesideThread, useBesideThread, type ThreadPlace } from './besideThreads'
import { BesideSlot } from './PaneSlots'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ListShown } from '../lib/listDetail'
import { useHost } from './HostProvider'
import { pauseWithUndo } from './pauseProject'
import { useHostSelection } from './HostSelection'
import { NoMatches, TAB_LIST_CLASS, TabTools } from './TabList'
import { cameByNext, groupFold } from './threadFolds'
import { threadKey, useThreadGroups } from './threadGroups'
import { showThreadList } from './threadListShown'
import { HostScope, useWorkspace, useWorkspaceOf } from './workspace'

const SteadyTaskRow = memo(TaskRow)

const NO_PROJECTS: Project[] = []

const HEAD_HEIGHT = 32
const ROW_HEIGHT = 50

type Item =
  | { key: string; group: ThreadBoardGroup; count: number; current: boolean }
  | { key: string; group: null; thread: PlacedThread<Task> }
  | { key: string; group: null; line: DoneLine | null; missing: readonly string[] }

const itemHeight = (item: Item) =>
  item.group ? HEAD_HEIGHT : 'thread' in item ? ROW_HEIGHT : (item.line ? 24 : 0) + (item.missing.length ? 24 : 0)
const itemKey = (item: Item) => item.key

/** The thread open beside a chat, once its host's store can show it; null while the Threads tab shows the list. */
export function useBesideShown(host: string, chatId: string | null): (ThreadPlace & { workspace: string }) | null {
  const place = useBesideThread(host, chatId)
  const store = useWorkspaceOf(place?.host ?? host)
  const task = place ? store?.task(place.taskId) : undefined
  if (!place || !store || !task || isArchivedThread(task)) return null
  return { ...place, workspace: store.workspaceOf(place.taskId) }
}

/**
 * A chat's Threads tab: the threads it started, in the groups of `threadBoard`, with the one opened from them beside the
 * list, or in its place in a panel too narrow for both. The conversation beside the panel stays as it was either way.
 */
export function ThreadsTab({ taskId, visible }: { taskId: string; visible: boolean }) {
  const { id: host } = useHost()
  const beside = useBesideShown(host, taskId)
  const show = useOpenFromChat(host, taskId)
  const store = useWorkspaceOf(beside?.host ?? host)
  const panel =
    beside && store?.workspaceVisible(beside.taskId)
      ? panelContent(panelTabs(store.taskUi[beside.workspace] ?? EMPTY_TASK_UI))
      : null
  return (
    <ListDetail
      label={t('Threads')}
      pane="beside"
      keeps={besideThreadList(panel)}
      // The thread scrolls by itself, and its own title bar leads back or closes it, as Esc does (`onEscapeCover`).
      detailClassName="overflow-hidden [scrollbar-gutter:auto]"
      list={
        <ThreadsList
          host={host}
          chatId={taskId}
          visible={visible}
          show={show}
          shown={beside && `${beside.host}:${beside.taskId}`}
        />
      }
      detail={beside && <BesideSlot pane={paneKey(beside.host, beside.workspace)} visible={visible} />}
    />
  )
}

/** The threads an ordinary thread started, in the same list; each opens on its own, as from its summary. */
export function StartedTab({ taskId, visible }: { taskId: string; visible: boolean }) {
  const { id: host } = useHost()
  const show = useOpenStarted(host, taskId)
  return <ThreadsList host={host} chatId={taskId} visible={visible} show={show} shown={null} />
}

/** Opens a thread another one started, and remembers its row for the way back. */
export function useOpenStarted(host: string, taskId: string) {
  const ws = useWorkspace()
  return useHandler((thread: PlacedThread<Task>) => {
    lastOpened.set(`${host}:${taskId}`, threadKey(thread))
    ws.openTask(thread.task.id)
  })
}

/** Opens a thread from one of a project's lists of them: beside the project, or on its own host when it runs elsewhere. */
export function useOpenFromChat(host: string, chatId: string) {
  const store = useWorkspace()
  const { select } = useHostSelection()
  return useHandler((thread: PlacedThread<Task>) => {
    lastOpened.set(`${host}:${chatId}`, threadKey(thread))
    // A host out of reach opens from this device's copy of it, as from any other list.
    if (thread.host === host) store.openBeside(chatId, { host: thread.host, taskId: thread.task.id })
    else select(thread.host, { kind: 'task', taskId: thread.task.id })
  })
}

function ThreadsList({
  host,
  chatId,
  visible,
  show,
  shown: openKey,
}: {
  host: string
  chatId: string
  visible: boolean
  show: (thread: PlacedThread<Task>) => void
  shown: string | null
}) {
  useLanguage()
  // An open thread in the list's place, where there is no room for both, hides it.
  const listed = useContext(ListShown) && visible
  useLayoutEffect(() => (listed ? showThreadList(host, chatId) : undefined), [listed, host, chatId])
  const listId = useId()
  const choice = useFoldChoices()
  // As the person left it on this device; Done, which is history, starts folded.
  const isOpen = (group: ThreadBoardGroup) => choice(groupFold(group, host, chatId)) ?? group !== 'done'
  const store = useWorkspace()
  const chat = store.task(chatId)
  const [view, setView] = useKeptState(`threads-view:${host}:${chatId}`, BOARD_VIEW)
  const narrowed = narrowing(view)
  // A search or a state looks for threads, so every group shows those it has, whatever is folded.
  const seeks = !!view.query.trim() || !!view.state
  const doneOpen = isOpen('done')
  const computers = useComputers()?.computers ?? []
  const [steps, setSteps] = useState<ListSteps | null>(null)
  const { sections, shown, done, seeksDone, read, ...groups } = useThreadGroups(
    host,
    chatId,
    view,
    doneOpen || steps?.part === 'done',
  )
  const showsDone = seeksDone || doneOpen
  const openHost = useWorkspaceOf(openKey ? openKey.slice(0, openKey.lastIndexOf(':')) : host)
  const openTask = openKey ? openHost?.task(openKey.slice(openKey.lastIndexOf(':') + 1)) : undefined
  const folded = seeks ? [] : shown.filter(({ group }) => group !== 'done' && !isOpen(group))
  /** The folded group a thread is in, which hides its row. */
  const foldOver = (key: string | undefined) =>
    folded.find(({ threads }) => threads.some((thread) => threadKey(thread) === key))?.group
  const row = (thread: PlacedThread<Task>): Item => ({ key: threadKey(thread), group: null, thread })
  const items: Item[] = [
    ...shown.flatMap(({ group, threads: placed }): Item[] =>
      group === 'done'
        ? []
        : [
            { key: group, group, count: placed.length, current: !!openKey && foldOver(openKey) === group },
            ...(seeks || isOpen(group) ? placed.map(row) : []),
          ],
    ),
    ...(done.part.total
      ? [{ key: 'done', group: 'done' as const, count: done.part.total, current: !showsDone && !!openTask?.doneAt }]
      : []),
    ...(showsDone ? done.part.rows.map(row) : []),
    ...(showsDone && (done.part.line || done.missing.length)
      ? [{ key: 'more-done', group: null, line: done.part.line, missing: done.missing }]
      : []),
  ]
  // The list comes to the open thread's row once, or back at the chat to the row last opened, and scrolls freely after.
  const wanted = openKey ?? lastOpened.get(`${host}:${chatId}`)
  const [revealed, setRevealed] = useState<string>()
  const reveal = wanted === revealed ? undefined : wanted
  const revealing = !!reveal && items.some((item) => item.key === reveal)
  // One folded away stays so, and does not move the list when its group is opened later; only Next opens it.
  const away = reveal && foldOver(reveal)
  useEffect(() => {
    if (openKey) lastOpened.set(`${host}:${chatId}`, openKey)
    if (away && reveal === openKey && cameByNext(reveal)) setFoldChoice(groupFold(away, host, chatId), true)
    else if (revealing || away) setRevealed(reveal)
  }, [host, chatId, openKey, revealing, reveal, away])
  // Opened from the list, a thread's previous and next are the list's as it stands.
  const open = useHandler((thread: PlacedThread<Task>) => {
    setSteps(null)
    show(thread)
  })
  const placed = new Map([...groups.open, ...done.part.rows].map((thread) => [threadKey(thread), thread]))
  const now = openKey
    ? listSteps(steps, {
        // Folding a group takes its threads out of the steps, and opening it puts them back in their place.
        view: JSON.stringify([view, folded.map(({ group }) => group)]),
        current: openKey,
        currentDone: !!openTask?.doneAt,
        open: groups.open.map(threadKey).filter((key) => key === openKey || !foldOver(key)),
        done: done.part.rows.map(threadKey),
      })
    : null
  if (now !== steps) setSteps(now)
  const { viewOnly } = useHostWriteAccess()
  // Nothing is left to pause once every thread is finished or done; a host that cannot pause says nothing about it.
  const pausable =
    !viewOnly &&
    !!chat &&
    isConversation(chat) &&
    chat.paused !== undefined &&
    (chat.paused || sections.some(({ group }) => group !== 'done' && group !== 'finished'))
  const openCount = sections.reduce((sum, { group, threads }) => sum + (group === 'done' ? 0 : threads.length), 0)
  const offered: typeof sections =
    done.part.total && !sections.some(({ group }) => group === 'done')
      ? [...sections, { group: 'done', threads: [] }]
      : sections
  const threadCount = openCount + done.part.total
  // As the rows name them.
  const hostName = (id: string) => {
    const computer = computers.find((computer) => computer.id === id)
    return computer ? rowHostName(computer) : id
  }
  return (
    <div role="group" aria-label={t('Threads')} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TabTools
        label={t('Search threads')}
        total={threadCount}
        view={view}
        empty={BOARD_VIEW}
        narrowed={narrowed}
        filters={boardChoices(offered, view, read, hostName, t)}
        onChange={setView}
      />
      {narrowed > 0 && !items.length && (
        <NoMatches icon={ThreadGlyph} onClear={() => setView(BOARD_VIEW)}>
          {t('No threads match these filters')}
        </NoMatches>
      )}
      <VirtualList
        items={items}
        rowHeight={itemHeight}
        itemKey={itemKey}
        virtualFrom={30}
        revealKey={reveal}
        id={listId}
        hold={THREAD_BOARD_GROUPS.filter(isOpen).join(' ')}
        overlay
        className={cn('min-h-0 flex-1', TAB_LIST_CLASS, !items.length && 'hidden')}
        renderItem={(item) =>
          item.group ? (
            <GroupHead
              group={item.group}
              count={item.count}
              current={item.current}
              controls={listId}
              open={seeks ? undefined : isOpen(item.group)}
              onToggle={() => setFoldChoice(groupFold(item.group, host, chatId), !isOpen(item.group))}
              end={pausable && item === items[0] ? <PauseChat chatId={chatId} paused={!!chat.paused} /> : null}
            />
          ) : 'line' in item ? (
            <MoreDoneLine next={item.line} missing={item.missing} onMore={done.more} />
          ) : (
            <ThreadLine thread={item.thread} selected={item.key === openKey} open={open} />
          )
        }
      />
      {openKey && now && (
        <ThreadSwitcher
          chat={{ host, chatId }}
          openKey={openKey}
          steps={now}
          total={now.part === 'done' ? Math.max(done.part.total, now.keys.length) : now.keys.length}
          others={threadCount > 1}
          view={view}
          // Finding a thread not read yet is worth reading on for only where the list is sure to have it.
          line={now.part === 'done' ? done.part.line : null}
          seeks={!narrowed}
          placed={placed}
          onMore={done.more}
          onShow={show}
        />
      )}
    </div>
  )
}

/** The row each chat's thread was last opened from, for as long as the window runs. */
const lastOpened = new Map<string, string>()

/** A group's name and how many it holds. The whole of it folds the group, but for a search, which shows every group. */
function GroupHead({
  group,
  count,
  current,
  controls,
  open,
  onToggle,
  end,
}: {
  group: ThreadBoardGroup
  count: number
  /** Folded with the open thread inside, which the heading says. */
  current: boolean
  /** The id of the list its rows are in. */
  controls: string
  open?: boolean
  onToggle: () => void
  /** What the list as a whole offers, at the end of its first heading. */
  end?: ReactNode
}) {
  // One box whether it folds or not, so the name stands in the same place. Its negative margin is the ring's room.
  const words = (
    <span className="-mx-1 flex h-6 min-w-0 items-center gap-1.5 rounded-(--radius-control) px-1 group-focus-visible/fold:ring-2 group-focus-visible/fold:ring-ring/50 group-focus-visible/fold:ring-inset">
      <span className="truncate">{t(THREAD_BOARD_LABELS[group])}</span>
      <span
        className={cn(
          'flex-none tabular-nums',
          group === 'needs-you' ? 'font-semibold text-need' : 'font-normal text-(--text-3)',
        )}
      >
        {formatCount(count)}
      </span>
      {open !== undefined && (
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={cn(
            'flex-none',
            open ? 'opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100' : '-rotate-90',
          )}
        />
      )}
    </span>
  )
  return (
    <div
      role="heading"
      aria-level={3}
      className="flex h-full items-end gap-1.5 px-2 pb-1 text-caption font-medium text-muted-foreground"
    >
      {open === undefined ? (
        words
      ) : (
        <Button
          variant="ghost"
          size="xs"
          // A heading, not a row: the whole line folds it, but only its words answer the pointer and hold the focus ring.
          className={cn(
            'group/fold -ml-2 min-w-0 flex-1 justify-start border-0 hover:bg-transparent focus-visible:ring-0 text-caption font-medium text-muted-foreground aria-[current=true]:text-foreground',
            !end && '-mr-2',
          )}
          aria-expanded={open}
          aria-controls={controls}
          aria-current={current || undefined}
          onClick={onToggle}
        >
          {words}
        </Button>
      )}
      {end}
    </div>
  )
}

/** Pauses the chat and every thread in the list, or lets them go on; the chat's menu offers the same. */
function PauseChat({ chatId, paused }: { chatId: string; paused: boolean }) {
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const label = t(paused ? 'Resume project' : 'Pause project')
  const press = () => {
    setBusy(true)
    void (paused ? invoke('chats.resume', chatId) : pauseWithUndo(invoke, chatId, 'threads'))
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      className="-mr-2 ml-auto gap-1.5 text-caption font-medium text-muted-foreground"
      disabled={busy}
      onClick={press}
    >
      {paused ? <Play size={12} aria-hidden /> : <CirclePause size={12} aria-hidden />}
      {label}
    </Button>
  )
}

/** The app's thread row, acting through the thread's own host. */
export const ThreadLine = memo(function ThreadLine({
  thread,
  selected,
  open,
  oneLine,
}: {
  thread: PlacedThread<Task>
  /** The one open beside the list. */
  selected: boolean
  open: (thread: PlacedThread<Task>) => void
  /** The summary's shorter row; `named` says its repository, for a project whose threads are in several. */
  oneLine?: 'named' | 'plain'
}) {
  const { host, task } = thread
  const projects = useWorkspaceOf(host)?.projects ?? NO_PROJECTS
  const icon = threadProjectIcon(projects, task.projectId)
  const iconId = icon?.id
  const iconName = icon?.name
  const projectIcon = useMemo(
    () => (iconId === undefined || iconName === undefined ? undefined : { id: iconId, name: iconName }),
    [iconId, iconName],
  )
  const press = useCallback(() => open({ host, task }), [open, host, task])
  const chat = useMemo(() => ({ selected, open: press }), [selected, press])
  return (
    <HostScope host={host}>
      <SteadyTaskRow
        task={task}
        wide={!oneLine}
        oneLine={!!oneLine}
        projectName={oneLine === 'plain' ? undefined : threadProjectName(projects, task.projectId)}
        projectIcon={projectIcon}
        ofChat
        chat={chat}
      />
    </HostScope>
  )
})

/** The tab's own mark: amber while a thread of the chat needs the person. */
export function ThreadsTabIcon({ taskId }: { taskId: string }) {
  const { id: host } = useHost()
  const needs = useChatNeedsPerson(useChatWork(), host, taskId)
  if (needs) return <StatusGlyph status="needs-you" size={11} label={t('A thread needs you')} className="kind" />
  return <ThreadGlyph size={13} className="kind" />
}

export const backToThreads = (host: string, chatId: string) => setBesideThread(host, chatId, null)
