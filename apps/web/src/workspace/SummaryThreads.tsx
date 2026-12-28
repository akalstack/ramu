import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import {
  summaryThreads,
  SUMMARY_THREADS,
  threadBoard,
  threadBoardTotals,
  type PlacedThread,
} from '@ramu/shared/chat/threadBoard'
import { threadsOf } from '@ramu/shared/chat/threadSummary'
import type { Task } from '@ramu/shared/types'
import { MessagesSquare } from '@/icons'
import { formatCount, t, useLanguage } from '../i18n'
import { useHandler } from '../lib/steadyProps'
import { useChatWork } from '../work/useChatWork'
import { useHost } from './HostProvider'
import { openThreads } from './panelOpen'
import { FoldRow, Row } from './summaryParts'
import { useSummaryActions } from './summaryPane'
import { threadListShown, watchThreadList } from './threadListShown'
import { ThreadLine, useOpenFromChat } from './ThreadsTab'
import { useWorkspace, useWorkspacesOf } from './workspace'

/** How long a thread that no longer asks, works or waits keeps its row, so its end is seen where it was. */
const LINGER_MS = 5000
/** A pointer that only crosses out of the list, or a menu opening from a row, does not let the rows move. */
const RELEASE_MS = 300

const keyOf = ({ host, task }: PlacedThread<Task>) => `${host}:${task.id}`

/**
 * The rows to draw, given those drawn now: the pressing threads in order, with one that just stopped being so left in
 * its place until `ended` names it. While the person points at the list nothing in it moves; new rows only fill it up.
 */
export function steadyRows(
  drawn: readonly string[],
  wanted: readonly string[],
  { exists, ended, pointed }: { exists: (key: string) => boolean; ended: ReadonlySet<string>; pointed: boolean },
): string[] {
  const there = drawn.filter(exists)
  if (pointed) return [...there, ...wanted.filter((key) => !there.includes(key))].slice(0, SUMMARY_THREADS)
  const rows = wanted.slice(0, SUMMARY_THREADS)
  for (const [index, key] of there.entries())
    if (!wanted.includes(key) && !ended.has(key)) rows.splice(Math.min(index, rows.length), 0, key)
  return rows.slice(0, SUMMARY_THREADS)
}

const NO_KEYS: ReadonlySet<string> = new Set()

function useSteadyRows(wanted: readonly string[], exists: (key: string) => boolean) {
  const [drawn, setDrawn] = useState<readonly string[]>([])
  const [ended, setEnded] = useState(NO_KEYS)
  const [pointed, setPointed] = useState(false)
  const release = useRef<ReturnType<typeof setTimeout>>(undefined)
  const rows = steadyRows(drawn, wanted, { exists, ended, pointed })
  const shown = rows.join('\n')
  const ending = rows.filter((key) => !wanted.includes(key) && !ended.has(key)).join('\n')
  const back = [...ended].some((key) => wanted.includes(key))
  useEffect(() => setDrawn(shown ? shown.split('\n') : []), [shown])
  useEffect(() => {
    if (!ending) return
    const timer = setTimeout(() => setEnded((held) => new Set([...held, ...ending.split('\n')])), LINGER_MS)
    return () => clearTimeout(timer)
  }, [ending])
  // One at work again may end again.
  useEffect(() => {
    if (back) setEnded((held) => new Set([...held].filter((key) => !wanted.includes(key))))
  }, [back, wanted])
  useEffect(() => () => clearTimeout(release.current), [])
  const hold = () => {
    clearTimeout(release.current)
    setPointed(true)
  }
  const letGo = () => {
    clearTimeout(release.current)
    release.current = setTimeout(() => setPointed(false), RELEASE_MS)
  }
  return { rows, pointing: { onPointerEnter: hold, onPointerLeave: letGo, onFocus: hold, onBlur: letGo } }
}

/** The threads a project or thread leads, in the groups of the Threads tab, from what this window already holds. */
function useLed(taskId: string) {
  const { id: host } = useHost()
  const ws = useWorkspace()
  const work = useChatWork()
  const task = ws.task(taskId)
  const project = !!task && isConversation(task)
  return useMemo(() => {
    const threads: readonly PlacedThread<Task>[] = project
      ? work.of(host, taskId)
      : threadsOf(taskId, ws.tasks).map((led) => ({ host, task: led }))
    const placed = new Map(threads.map((thread) => [thread.task, thread]))
    const sections = threadBoard(threads.map((thread) => thread.task))
    const all = sections.flatMap((section) => section.threads.map((led) => placed.get(led)!))
    return { host, project, sections, all, pressing: summaryThreads(sections).map((led) => placed.get(led)!) }
  }, [host, project, taskId, work, ws.tasks])
}

const TOTAL_TONE = { working: 'text-(--run)', 'needs-you': 'text-need', review: '' }

/** How the threads stand, at the end of the group's heading: "1 working · 2 to review". */
export function ThreadTotals({ taskId }: { taskId: string }) {
  useLanguage()
  const totals = threadBoardTotals(useLed(taskId).sections)
  if (!totals.length) return null
  return (
    <span className="summary-totals min-w-0 truncate font-normal">
      {totals.map((part, index) => (
        <Fragment key={part.group}>
          {index > 0 && ' · '}
          <span className={TOTAL_TONE[part.group]}>{t(part.text, part.values)}</span>
        </Fragment>
      ))}
    </span>
  )
}

/**
 * The threads that ask the person, failed, work, wait or have work to review, a few at most, with the way to all of
 * them: a project's open its Threads tab, and a thread's, which has none, unfold here. While the Threads tab shows the
 * list itself, the heading's totals are enough.
 */
export function SummaryThreadRows({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { host, project, all, pressing } = useLed(taskId)
  const { closePopover } = useSummaryActions(taskId)
  const listed = useSyncExternalStore(watchThreadList, () => threadListShown(host, taskId))
  const [unfolded, setUnfolded] = useState(false)
  const byKey = useMemo(() => new Map(all.map((thread) => [keyOf(thread), thread])), [all])
  const wanted = useMemo(() => pressing.map(keyOf), [pressing])
  const { rows, pointing } = useSteadyRows(wanted, (key) => byKey.has(key))
  const openBeside = useOpenFromChat(host, taskId)
  const open = useHandler((thread: PlacedThread<Task>) => {
    closePopover()
    if (project) openBeside(thread)
    else ws.openTask(thread.task.id)
  })
  // An older finished thread may still be only on its host.
  const partly = useWorkspacesOf([...new Set([host, ...all.map((thread) => thread.host)])]).some(
    (store) => store?.heldDone && store.heldDone.floor !== 'end',
  )
  if (!all.length || listed) return null
  const named = new Set(all.map(({ host: on, task }) => `${on}:${task.projectId}`)).size > 1
  const line = (thread: PlacedThread<Task>) => (
    <ThreadLine
      key={keyOf(thread)}
      thread={thread}
      chatHost={host}
      selected={false}
      open={open}
      oneLine={named ? 'named' : 'plain'}
    />
  )
  const total = `${formatCount(all.length)}${project && partly ? '+' : ''}`
  const rest = all.filter((thread) => !rows.includes(keyOf(thread)))
  return (
    <>
      {rows.length > 0 && (
        <div className="flex flex-col gap-0.5" {...pointing}>
          {rows.map((key) => line(byKey.get(key)!))}
        </div>
      )}
      {project ? (
        <Row
          quiet
          icon={<MessagesSquare aria-hidden="true" />}
          value={total}
          onClick={() => {
            closePopover()
            openThreads(ws, taskId)
          }}
        >
          {t('View all')}
        </Row>
      ) : (
        rest.length > 0 && (
          <>
            {unfolded && (
              <div data-unfolded="" className="flex flex-col gap-0.5">
                {rest.map(line)}
              </div>
            )}
            <FoldRow
              icon={<MessagesSquare aria-hidden="true" />}
              open={unfolded}
              onToggle={() => setUnfolded((shown) => !shown)}
            >
              {unfolded ? (
                t('Show less')
              ) : (
                <>
                  <span className="flex-none">{t('View all')}</span>
                  <span className="text-caption tabular-nums">{total}</span>
                </>
              )}
            </FoldRow>
          </>
        )
      )}
    </>
  )
}
