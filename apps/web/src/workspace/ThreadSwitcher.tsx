import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { THREAD_BOARD_LABELS, type PlacedThread } from '@ramu/shared/chat/threadBoard'
import { shownDone } from '@ramu/shared/chat/threadDone'
import { foldText, type DoneLine } from '@ramu/shared/chat/threadFold'
import type { BoardView } from '@ramu/shared/chat/workViews'
import type { ListSteps } from '@ramu/shared/listSteps'
import type { Task } from '@ramu/shared/types'
import { ItemSwitcher, SwitchList, type SwitchRow } from '../components/item-switcher'
import { formatCount, t, useLanguage } from '../i18n'
import { useHandler } from '../lib/steadyProps'
import { TaskEnd } from '../sidebar/projects/TaskStateIcon'
import { threadKey, useThreadGroups } from './threadGroups'
import { setBesideThread, takeOpenedBeside, useSwitchSlot } from './besideThreads'
import { HostScope, useWorkspaceOf } from './workspace'

type Placed = PlacedThread<Task>
interface Chat {
  host: string
  chatId: string
}

/** Previous, next and the list to pick from, for the thread open from a chat's list, in that thread's own header. */
export function ThreadSwitcher({
  chat,
  openKey,
  steps,
  total,
  others,
  view,
  line,
  seeks,
  placed,
  onMore,
  onShow,
}: {
  chat: Chat
  openKey: string
  steps: ListSteps
  total: number
  /** Whether the list has any other thread, open or done. */
  others: boolean
  view: BoardView
  /** What is left to read of the part it goes through. */
  line: DoneLine | null
  /** Whether to read on until the open thread is found. */
  seeks: boolean
  placed: ReadonlyMap<string, Placed>
  onMore: () => void
  onShow: (thread: Placed) => void
}) {
  const slot = useSwitchSlot(openKey)
  const at = steps.keys.indexOf(openKey)
  const last = at === steps.keys.length - 1
  /** Asked to go on past what is read. */
  const waits = useRef(false)
  /** The arrow pressed, which keeps the keyboard: the message box would send what is typed there on another Enter. */
  const pressed = useRef<'previous' | 'next' | null>(null)
  const go = useHandler((key: string | undefined, by: 'previous' | 'next') => {
    const thread = key === undefined ? undefined : placed.get(key)
    if (!thread) return
    const arrow = slot?.querySelector(`[data-step="${by}"]`)
    pressed.current = arrow && arrow === document.activeElement ? by : null
    onShow(thread)
    if (pressed.current) takeOpenedBeside({ host: thread.host, taskId: thread.task.id })
  })
  useLayoutEffect(() => {
    if (!slot || !pressed.current) return
    slot.querySelector<HTMLElement>(`[data-step="${pressed.current}"]`)?.focus({ preventScroll: true })
    pressed.current = null
  }, [slot, openKey])
  // The next step of the done ones is read before the last is reached, so going on does not wait.
  const wants = line?.state === 'ready' && (at < 0 ? seeks : at >= steps.keys.length - 2)
  const read = useHandler(onMore)
  useEffect(() => {
    if (wants) read()
  }, [wants, steps.keys.length, read])
  useEffect(() => {
    if (!waits.current || last) return
    waits.current = false
    go(steps.keys[at + 1], 'next')
  }, [last, at, steps.keys, go])
  useEffect(() => {
    waits.current = false
  }, [openKey])
  if (!slot) return null
  const next = !last
    ? () => go(steps.keys[at + 1], 'next')
    : line
      ? () => {
          waits.current = true
          onMore()
        }
      : null
  return createPortal(
    <ItemSwitcher
      steps={{ at, total, previous: at > 0 ? () => go(steps.keys[at - 1], 'previous') : null, next }}
      names={{ previous: t('Previous thread'), next: t('Next thread'), choose: t('Switch thread') }}
      list={
        others
          ? (close) => (
              <ThreadChoices
                chat={chat}
                openKey={openKey}
                steps={steps}
                view={view}
                onPick={(thread) => {
                  close()
                  onShow(thread)
                }}
                onAll={() => {
                  close()
                  setBesideThread(chat.host, chat.chatId, null)
                }}
              />
            )
          : null
      }
    />,
    slot,
  )
}

/** The chat's threads to pick from: those the arrows go through, in their order, then the done ones under their fold. */
function ThreadChoices({
  chat,
  openKey,
  steps,
  view,
  onPick,
  onAll,
}: {
  chat: Chat
  openKey: string
  steps: ListSteps
  view: BoardView
  onPick: (thread: Placed) => void
  onAll: () => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [doneOpen, setDoneOpen] = useState(steps.part === 'done')
  // Typed words narrow what the list's own search and filters already leave.
  const words = [view.query.trim(), query.trim()].filter(Boolean).join(' ')
  const { open, done } = useThreadGroups(chat.host, chat.chatId, { ...view, query: words }, doneOpen)
  const seeks = !!query.trim()
  const rank = new Map(steps.keys.map((key, at) => [key, at]))
  const place = (thread: Placed) => rank.get(threadKey(thread)) ?? steps.keys.length
  const inOrder = steps.part === 'open' ? [...open].sort((a, b) => place(a) - place(b)) : open
  const all = new Map([...open, ...done.part.rows].map((thread) => [threadKey(thread), thread]))
  const { line } = done.part
  const more = line && foldText.moreDone(line, formatCount)
  const away = foldText.missingDone(done.missing)
  return (
    <SwitchList
      label={t('Switch thread')}
      search={t('Search threads')}
      query={query}
      onQuery={setQuery}
      value={openKey}
      rows={inOrder.map(rowOf)}
      done={{
        label: t(THREAD_BOARD_LABELS.done),
        total: done.part.total,
        open: seeks || doneOpen,
        onToggle: seeks ? null : () => setDoneOpen(!doneOpen),
        rows: done.part.rows.map(rowOf),
        more: more ? { label: t(more.text, more.values), run: done.more } : null,
        note: done.missing.length ? t(away.text, away.values) : undefined,
      }}
      all={{ label: t('View all threads'), run: onAll }}
      onPick={(key) => {
        const thread = all.get(key)
        if (thread) onPick(thread)
      }}
    />
  )
}

const rowOf = (thread: Placed): SwitchRow => ({
  value: threadKey(thread),
  label: thread.task.title,
  end: (
    <HostScope host={thread.host}>
      <RowEnd thread={thread} />
    </HostScope>
  ),
})

/** A thread's state mark and its time, as its row in the list ends. */
function RowEnd({ thread: { host, task } }: { thread: Placed }) {
  const unread = !!useWorkspaceOf(host)?.unread.has(task.id)
  return <TaskEnd task={task} unread={unread} done={shownDone(task)} />
}
