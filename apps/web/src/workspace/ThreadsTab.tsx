import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  THREAD_BOARD_LABELS,
  threadBoard,
  type PlacedThread,
  type ThreadBoardGroup,
} from '@ramu/shared/chat/threadBoard'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import type { Project, Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { QuietNote } from '@/components/quiet-note'
import { StatusGlyph } from '@/components/status-glyph'
import { ChevronDown, CirclePause, MessagesSquare, Play } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { formatCount, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useFoldChoice } from '../lib/folds'
import { useHandler } from '../lib/steadyProps'
import { VirtualList } from '../lib/VirtualList'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { useChatNeedsPerson, useChatWork } from '../work/useChatWork'
import { paneHost, paneKey, setBesideThread, useBesideThread, type ThreadPlace } from './besideThreads'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useHost } from './HostProvider'
import { useHostSelection } from './HostSelection'
import { HostScope, useWorkspace, useWorkspaceOf } from './workspace'

const SteadyTaskRow = memo(TaskRow)

const HEAD_HEIGHT = 32
const ROW_HEIGHT = 50

type Item =
  { key: string; group: ThreadBoardGroup; count: number } | { key: string; group: null; thread: PlacedThread<Task> }

const itemHeight = (item: Item) => (item.group ? HEAD_HEIGHT : ROW_HEIGHT)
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
 * A chat's Threads tab: the threads it started, in the groups of `threadBoard`, or the one opened from them in their
 * place. The conversation beside it stays as it was either way.
 */
export function ThreadsTab({ taskId, visible }: { taskId: string; visible: boolean }) {
  const { id: host } = useHost()
  const beside = useBesideShown(host, taskId)
  return beside ? (
    <BesideSlot pane={paneKey(beside.host, beside.workspace)} visible={visible} />
  ) : (
    <ThreadsList host={host} chatId={taskId} />
  )
}

/** Where the open thread's pane stands while this chat is on screen; `App` mounts the pane itself. */
function BesideSlot({ pane, visible }: { pane: string; visible: boolean }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (visible) slot.current?.append(paneHost(pane))
  }, [pane, visible])
  return <div ref={slot} data-beside="" className="relative isolate flex min-h-0 min-w-0 flex-1" />
}

function ThreadsList({ host, chatId }: { host: string; chatId: string }) {
  useLanguage()
  const threads = useChatWork().of(host, chatId)
  const [doneOpen, setDoneOpen] = useFoldChoice(`threads-tab-done:${host}:${chatId}`)
  const sections = useMemo(() => {
    const hostOf = new Map(threads.map((thread) => [thread.task, thread.host]))
    return threadBoard(threads.map((thread) => thread.task)).map(({ group, threads: tasks }) => ({
      group,
      threads: tasks.map((task) => ({ host: hostOf.get(task)!, task })),
    }))
  }, [threads])
  const items = useMemo<Item[]>(
    () =>
      sections.flatMap(({ group, threads: placed }) => [
        { key: group, group, count: placed.length },
        ...(group === 'done' && !doneOpen
          ? []
          : placed.map((thread) => ({
              key: `${thread.host}:${thread.task.id}`,
              group: null,
              thread,
            }))),
      ]),
    [sections, doneOpen],
  )
  // Back from a thread, the list shows the row it was opened from.
  const [reveal] = useState(() => lastOpened.get(`${host}:${chatId}`))
  const store = useWorkspace()
  const { select } = useHostSelection()
  const open = useHandler((thread: PlacedThread<Task>) => {
    lastOpened.set(`${host}:${chatId}`, `${thread.host}:${thread.task.id}`)
    // A host out of reach opens from this device's copy of it, as from any other list.
    if (thread.host === host) store.openBeside(chatId, { host: thread.host, taskId: thread.task.id })
    else select(thread.host, { kind: 'task', taskId: thread.task.id })
  })
  const chat = store.task(chatId)
  const { viewOnly } = useHostWriteAccess()
  // Nothing is left to pause once every thread is done; a host that cannot pause says nothing about it.
  const pausable =
    !viewOnly && chat?.paused !== undefined && (chat.paused || sections.some((section) => section.group !== 'done'))
  if (!items.length)
    return (
      <QuietNote>
        {t('Threads this chat starts show here. Ask Ramu to work on something in a project to start one.')}
      </QuietNote>
    )
  return (
    <div role="group" aria-label={t('Threads')} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <VirtualList
        items={items}
        rowHeight={itemHeight}
        itemKey={itemKey}
        virtualFrom={30}
        revealKey={reveal}
        overlay
        className="min-h-0 flex-1 px-2 pb-2"
        renderItem={(item) =>
          item.group ? (
            <GroupHead
              group={item.group}
              count={item.count}
              open={item.group === 'done' ? !!doneOpen : undefined}
              onToggle={() => setDoneOpen(!doneOpen)}
              end={pausable && item === items[0] ? <PauseChat chatId={chatId} paused={!!chat.paused} /> : null}
            />
          ) : (
            <ThreadLine thread={item.thread} chatHost={host} open={open} />
          )
        }
      />
    </div>
  )
}

/** The row each chat's thread was last opened from, for as long as the window runs. */
const lastOpened = new Map<string, string>()

/** A group's name and how many it holds; Done, which is history, folds behind its own. */
function GroupHead({
  group,
  count,
  open,
  onToggle,
  end,
}: {
  group: ThreadBoardGroup
  count: number
  open?: boolean
  onToggle: () => void
  /** What the list as a whole offers, at the end of its first heading. */
  end?: ReactNode
}) {
  const words = (
    <>
      <span className="truncate">{t(THREAD_BOARD_LABELS[group])}</span>
      <span className="flex-none font-normal text-(--text-3) tabular-nums">{formatCount(count)}</span>
    </>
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
          className="-ml-2 gap-1.5 text-caption font-medium text-muted-foreground"
          aria-expanded={open}
          onClick={onToggle}
        >
          {words}
          <ChevronDown size={12} aria-hidden="true" className={open ? '' : '-rotate-90'} />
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
  const label = t(paused ? 'Resume chat' : 'Pause chat')
  const press = () => {
    setBusy(true)
    void invoke(paused ? 'chats.resume' : 'chats.pause', chatId)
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

const NO_PROJECTS: Project[] = []

/** The app's thread row, acting through the thread's own host. */
const ThreadLine = memo(function ThreadLine({
  thread,
  chatHost,
  open,
}: {
  thread: PlacedThread<Task>
  chatHost: string
  open: (thread: PlacedThread<Task>) => void
}) {
  const { host, task } = thread
  const store = useWorkspaceOf(host)
  const projects = store?.projects ?? NO_PROJECTS
  const icon = threadProjectIcon(projects, task.projectId)
  const iconId = icon?.id
  const iconName = icon?.name
  const projectIcon = useMemo(
    () => (iconId === undefined || iconName === undefined ? undefined : { id: iconId, name: iconName }),
    [iconId, iconName],
  )
  const press = useCallback(() => open({ host, task }), [open, host, task])
  const chat = useMemo(() => ({ selected: false, open: press }), [press])
  return (
    <HostScope host={host} store={store}>
      <SteadyTaskRow
        task={task}
        wide
        projectName={threadProjectName(projects, task.projectId)}
        projectIcon={projectIcon}
        hideHost
        ofChat={host === chatHost ? 'here' : 'elsewhere'}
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
  return <MessagesSquare size={13} className="kind" />
}

export const backToThreads = (host: string, chatId: string) => setBesideThread(host, chatId, null)
