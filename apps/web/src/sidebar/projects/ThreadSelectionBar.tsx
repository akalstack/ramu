import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { finishThreads } from '../../chat/FinishThreadDialog'
import { confirmArchive, reopens } from '../../chat/ThreadRoutinesDialog'
import { Archive, Check, Pin, PinOff, SlidersHorizontal, Trash2, X } from '@/icons'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../i18n'
import { useHost } from '../../workspace/HostProvider'
import { useComputers } from '../../workspace/computers'
import { offerThreadUndo } from './threadUndo'
import { animateThreadListChange } from '../../workspace/threadListMotion'
import { useWorkspace } from '../../workspace/workspace'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { errorText } from '../../workspace/TaskPane'
import { DeleteThreadDialog } from '../../chat/DeleteThreadDialog'
import { BulkModelDialog } from '../../chat/LazyBulkModelDialog'
import { ICON_BUTTON_CLASS } from './constants'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { threadSelection, useThreadSelection } from './threadSelection'

/** A thread that is working or waiting for an answer is finished or archived deliberately, one at a time. */
const busy = (task: Task) => task.status === 'running' || task.status === 'needs-input'
/** The owner's direct-message thread with a chat app stays while it is linked, so a selection never archives or deletes it. */
const removable = (task: Task) => !task.channel?.kept

/**
 * Bulk actions for the threads picked in the sidebar (Cmd/Ctrl-click, Shift-click for a range). Everything it does is
 * undoable except delete, which still goes through each thread's own review so a running command is never lost.
 */
export function useBulkThreadActions() {
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Task[]>([])
  const [changingModel, setChangingModel] = useState<Task[]>([])
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (!canWrite()) return false
    setError(null)
    try {
      await animateThreadListChange(async () => {
        if (canWrite()) await work()
      })
      return true
    } catch (reason) {
      if (!(reason instanceof ActionCancelled)) setError(errorText(reason))
      return false
    }
  }
  /**
   * Changes every thread's row at once, then confirms them with the host one by one. A refusal, or losing write access
   * or the host part of the way, puts back that row and the ones after it; the first refusal is what the bar says.
   */
  const changeEach = async (
    ids: string[],
    patch: ThreadPatch,
    kind: string,
    call: (id: string) => Promise<unknown>,
  ): Promise<void> => {
    let previous: Promise<unknown> | null = null
    const step = (id: string) => {
      if (!canWrite()) throw new ActionCancelled()
      return call(id)
    }
    const changes = ids.map((id) => {
      const before = previous
      const change = ws.changeThread(
        id,
        patch,
        () => (before ? before.then(() => step(id)) : step(id)),
        `${id}:${kind}`,
      )
      previous = change
      return change
    })
    const results = await Promise.allSettled(changes)
    const refused = results.find((result) => result.status === 'rejected')
    if (refused) throw refused.reason
  }
  const threadOf = (taskId: string) => ({ call: host.invoke, taskId })
  const pick = (ids: ReadonlySet<string>) => ws.tasks.filter((task) => ids.has(task.id))
  return {
    error,
    viewOnly,
    deleting,
    changingModel,
    clearError: () => setError(null),
    pin(tasks: Task[]) {
      const pin = !tasks.every((task) => task.pinnedAt)
      void run(() =>
        changeEach(
          tasks.filter((task) => !!task.pinnedAt !== pin).map((task) => task.id),
          { pinnedAt: pin ? Date.now() : null },
          'pin',
          (id) => host.invoke('tasks.pin', id, pin),
        ),
      )
    },
    done(tasks: Task[]) {
      const done = !tasks.every((task) => task.doneAt)
      const reopen = (ids: string[]) =>
        run(() => changeEach(ids, { doneAt: null }, 'done', (id) => host.invoke('tasks.done', id, false)))
      void (async () => {
        const eligible = tasks
          .filter(
            (task) =>
              task.status !== 'archived' && !!task.doneAt !== done && (done ? !busy(task) && removable(task) : true),
          )
          .map((task) => task.id)
        // Nothing selected can be marked done: say so rather than clear the selection as if it had worked.
        if (done && !eligible.length) {
          setError(t('The selected threads are still working. Stop them, or wait, before marking them done.'))
          return
        }
        if (!done) {
          if (await reopen(eligible)) threadSelection.clear()
          return
        }
        if (!canWrite()) return
        // The rows move to Done at once; marking done asks first when it would stop running work, and keeping it
        // running puts them back. The question waits until every row has moved.
        const finished = Promise.resolve().then(() => finishThreads(host.invoke, eligible))
        const changed = await run(() =>
          changeEach(eligible, { doneAt: Date.now() }, 'done', async () => {
            if (!(await finished)) throw new ActionCancelled()
          }),
        )
        if (!changed) return
        threadSelection.clear()
        offerThreadUndo('done', eligible.length, () => reopen(eligible), await reopens(eligible.map(threadOf)))
      })()
    },
    archive(tasks: Task[]) {
      void (async () => {
        if (!canWrite()) return
        const eligible = tasks.filter(removable).map((task) => task.id)
        const archived: string[] = []
        // One question for all of them, once every row has moved; keeping them puts the rows back.
        const asked = Promise.resolve().then(() => confirmArchive(eligible.map(threadOf)))
        asked.catch(() => {})
        const changed = await run(() =>
          changeEach(eligible, { status: 'archived' }, 'archive', async (id) => {
            const archiving = await asked
            if (!archiving) throw new ActionCancelled()
            await archiving.archive(threadOf(id))
            archived.push(id)
            ws.forgetTask(id)
          }),
        )
        if (changed) threadSelection.clear()
        // Offered for whatever was archived, also when another thread failed: those are gone from the list all the same.
        if (archived.length)
          offerThreadUndo('archived', archived.length, () =>
            run(() =>
              changeEach(archived, { status: 'idle' }, 'archive', async (id) => (await asked)!.undo(threadOf(id))),
            ),
          )
      })()
    },
    requestDelete: (tasks: Task[]) => {
      const doomed = tasks.filter(removable)
      if (canWrite() && doomed.length) setDeleting(doomed)
    },
    requestChangeModel: (tasks: Task[]) => {
      const eligible = tasks.filter((task) => task.status !== 'archived')
      if (canWrite() && eligible.length) setChangingModel(eligible)
    },
    cancelChangeModel: () => setChangingModel([]),
    pick,
    finishDelete: async () => {
      ws.forgetTask(deleting[0]!.id)
      setDeleting((queue) => queue.slice(1))
      if (deleting.length <= 1) threadSelection.clear()
    },
    cancelDelete: () => setDeleting([]),
  }
}

type BulkThreadActions = ReturnType<typeof useBulkThreadActions>
/** What a row does with the picked threads. */
type RowBulkActions = Pick<BulkThreadActions, 'pin' | 'done' | 'archive' | 'requestDelete' | 'requestChangeModel'>

/**
 * Provided by the list that owns the selection bar; rows outside it cannot be selected. Every row reads it, so it is one
 * object for as long as the list is shown: a new one would draw every row again whenever any thread changed.
 */
const BulkThreadActionsContext = createContext<RowBulkActions | null>(null)
export const useBulkActionsContext = () => useContext(BulkThreadActionsContext)

/**
 * Lets the threads inside be picked together, with one bar for them. A list inside another scope joins it, so the same
 * selection never gets two bars. The tree keeps its shape when `enabled` changes, so nothing inside is rebuilt.
 */
export function ThreadSelectionScope({ enabled = true, children }: { enabled?: boolean; children: ReactNode }) {
  const outer = useBulkActionsContext()
  const own = useBulkThreadActions()
  const owns = enabled && !outer
  const latest = useRef(own)
  latest.current = own
  const [steady] = useState<RowBulkActions>(() => ({
    pin: (tasks) => latest.current.pin(tasks),
    done: (tasks) => latest.current.done(tasks),
    archive: (tasks) => latest.current.archive(tasks),
    requestDelete: (tasks) => latest.current.requestDelete(tasks),
    requestChangeModel: (tasks) => latest.current.requestChangeModel(tasks),
  }))
  return (
    <BulkThreadActionsContext.Provider value={owns ? steady : outer}>
      {owns && <ThreadSelectionBar actions={own} />}
      {children}
    </BulkThreadActionsContext.Provider>
  )
}

function ThreadSelectionBar({ actions }: { actions: BulkThreadActions }) {
  useLanguage()
  const ids = useThreadSelection()
  const computers = useComputers()
  const host = useHost()
  const ws = useWorkspace()
  const tasks = actions.pick(ids)
  const deleteSelected = useRef(() => {})
  deleteSelected.current = () => {
    if (tasks.length && !actions.viewOnly && !actions.deleting.length) actions.requestDelete(tasks)
  }
  useEffect(() => {
    if (!ids.size) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !['Escape', 'Delete', 'Backspace'].includes(event.key)) return
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, [contenteditable="true"], [role="dialog"]')
      )
        return
      if (event.key === 'Escape') return threadSelection.clear()
      // Delete and Backspace open each thread's own delete review, as the toolbar's Delete does.
      event.preventDefault()
      deleteSelected.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ids.size])
  const current = actions.deleting[0]
  const unavailable = actions.viewOnly || tasks.some((task) => task.status === 'archived')
  if (!tasks.length && !current && !actions.changingModel.length) return null
  const allPinned = tasks.every((task) => task.pinnedAt)
  const allDone = tasks.every((task) => task.doneAt)
  return (
    <>
      {tasks.length > 0 && (
        <div
          role="toolbar"
          aria-label={t('Selected threads')}
          // The accent is see-through, so it lies over the sidebar's own color to hide the rows passing under the bar.
          className="sticky top-0 z-10 mb-1 flex items-center gap-0.5 rounded-(--radius-row) bg-(--sidebar) bg-linear-to-r from-accent to-accent p-[2px_4px_2px_8px] text-control"
        >
          <span className="min-w-0 flex-1 truncate tabular-nums" role="status">
            {t('{0} selected', { 0: tasks.length })}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={allPinned ? t('Unpin selected') : t('Pin selected')}
            title={allPinned ? t('Unpin selected') : t('Pin selected')}
            disabled={unavailable}
            onClick={() => actions.pin(tasks)}
          >
            {allPinned ? <PinOff size={14} /> : <Pin size={14} />}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={allDone ? t('Reopen selected') : t('Mark selected done')}
            title={allDone ? t('Reopen selected') : t('Mark selected done')}
            disabled={unavailable}
            onClick={() => actions.done(tasks)}
          >
            <Check size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Change model for selected…')}
            title={t('Change model for selected…')}
            disabled={unavailable}
            onClick={() => actions.requestChangeModel(tasks)}
          >
            <SlidersHorizontal size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Archive selected')}
            title={t('Archive selected')}
            disabled={unavailable}
            onClick={() => actions.archive(tasks)}
          >
            <Archive size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            disabled={actions.viewOnly}
            aria-label={t('Delete selected…')}
            title={t('Delete selected… (Delete)')}
            onClick={() => actions.requestDelete(tasks)}
          >
            <Trash2 size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Clear selection')}
            title={t('Clear selection (Esc)')}
            onClick={() => threadSelection.clear()}
          >
            <X size={14} />
          </Button>
        </div>
      )}
      {actions.error && (
        <div role="alert" className="error text-bad text-caption p-[1px_10px_4px]" onClick={actions.clearError}>
          {actions.error}
        </div>
      )}
      {current && (
        <DeleteThreadDialog
          key={current.id}
          task={current}
          hostName={computers?.computers.find((computer) => computer.id === host.id)?.name}
          sharedWorktree={ws.tasks.some(
            (other) => other.id !== current.id && other.workspaceId === current.workspaceId && !!current.workspaceId,
          )}
          onCancel={actions.cancelDelete}
          onDeleted={actions.finishDelete}
        />
      )}
      {actions.changingModel.length > 0 && (
        <BulkModelDialog
          target={{
            kind: 'selection',
            items: actions.changingModel.map((task) => ({ hostId: host.id, task })),
          }}
          onClose={actions.cancelChangeModel}
        />
      )}
    </>
  )
}
