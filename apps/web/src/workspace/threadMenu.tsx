import { useRef, useState, type ReactNode } from 'react'
import { threadChipSource } from '@ramu/shared/chat/linkChips'
import { isConversation } from '@ramu/shared/chat/conversations'
import { shownDone } from '@ramu/shared/chat/threadDone'
import { threadMenuActions, type ThreadMenuAction } from '@ramu/shared/chat/threadMenu'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import type { Task } from '@ramu/shared/types'
import {
  Archive,
  ArchiveRestore,
  Bug,
  CalendarClock,
  Check,
  Copy,
  GitPullRequest,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from '@/icons'
import { t } from '../i18n'
import { copyText } from '../ipc'
import type { MenuEntry } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { clearChatItems } from '../chat/clearChat'
import { DeleteThreadDialog } from '../chat/DeleteThreadDialog'
import { finishThreads } from '../chat/FinishThreadDialog'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ThreadPullRequestsDialog } from '../git/ThreadPullRequestsDialog'
import { useModelSets } from '../models/ModelSets'
import type { RoutineThread } from '../routines/RoutinesPage'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { errorText } from '../lib/errors'
import type { HostApi } from './HostProvider'
import { useFollowMenu } from './stopReporting'
import { runThreadAction } from './threadActions'
import { openReportProblem } from '../problems/reportProblem'
import { animateThreadListChange } from './threadListMotion'
import type { WorkspaceApi } from './workspace'

export interface ThreadMenuInput {
  task: Task
  host: HostApi
  /** The thread's host's store, read when needed so a list row does not follow every change to it. */
  store: () => WorkspaceApi | null
  /** The thread is on the host this window shows, whose settings and pages its actions use. */
  onScreen: boolean
  /** Its host can't take actions now (not loaded, or another host that is offline). */
  unavailable: boolean
  /** Starts renaming in place. */
  onRename: () => void
  /** Opens the thread, before one of its pull requests opens in it. */
  onOpen: () => void
  tabOpen?: boolean
  /** Renames its worktree, when it has one the person can name. */
  onRenameWorkspace?: () => void
  /** Another thread works in the same worktree, which deleting this one keeps. */
  sharedWorktree: boolean
  hostName?: string
}

/**
 * The desktop's thread menu, the same in the thread list and in the thread's header (see `threadMenuActions` for which
 * actions show and in what order; the phone's sheet follows it too), with the dialogs its actions open.
 */
export function useThreadMenu(input: ThreadMenuInput): {
  entries: MenuEntry[]
  dialogs: ReactNode
  /** Whether a title is being made for it now. */
  naming: boolean
  /** The quick actions a row also offers as buttons. */
  actions: {
    togglePin(): Promise<boolean>
    markDone(): Promise<void>
    reopen(): Promise<boolean>
    unarchive(): Promise<boolean>
  }
} {
  const { task, host, store, onScreen, unavailable } = input
  const { viewOnly, canWrite } = useHostWriteAccess()
  const { initialSettings } = useModelSets()
  const [managingPullRequests, setManagingPullRequests] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [naming, setNaming] = useState(false)
  const titleRequest = useRef(false)
  const ws = store()
  const follow = useFollowMenu(onScreen ? task : undefined, ws, host.invoke)
  const refresh = () => store()?.refresh() ?? Promise.resolve()
  const archived = task.status === 'archived'
  const done = shownDone(task)
  const kept = !!task.channel?.kept && !archived && !done
  const offline = unavailable || host.status !== 'connected'

  /** A quick action: the list changes at once and the host confirms after; a refusal puts it back with a toast. */
  const change = (patch: ThreadPatch, call: () => Promise<unknown>, kind: string): Promise<boolean> => {
    const current = store()
    if (!canWrite() || !current) return Promise.resolve(false)
    return animateThreadListChange(() => runThreadAction(current, task.id, patch, call, `${task.id}:${kind}`))
  }
  const reopen = () => change({ doneAt: null }, () => host.invoke('tasks.done', task.id, false), 'done')
  const unarchive = () => change({ status: 'idle' }, () => host.invoke('tasks.archive', task.id, false), 'archive')
  const togglePin = () =>
    change(
      { pinnedAt: task.pinnedAt ? null : Date.now() },
      () => host.invoke('tasks.pin', task.id, !task.pinnedAt),
      'pin',
    )
  const markDone = async () => {
    // The thread moves to Done at once; when that would stop running work, the person is asked while it shows there.
    const finished = await change(
      { doneAt: Date.now() },
      async () => {
        if (!(await finishThreads(host.invoke, [task.id]))) throw new ActionCancelled()
      },
      'done',
    )
    if (finished) offerThreadUndo('done', 1, reopen)
  }
  const archive = async () => {
    const changed = await change(
      { status: 'archived' },
      async () => {
        await host.invoke('tasks.archive', task.id, true)
        store()?.forgetTask(task.id)
      },
      'archive',
    )
    if (changed) offerThreadUndo('archived', 1, unarchive)
  }

  const entries: Record<ThreadMenuAction, MenuEntry[]> = {
    copy: [
      {
        key: 'copy-thread',
        label: (
          <>
            <Copy size={14} /> {t('Copy thread')}
          </>
        ),
        onSelect: () =>
          void copyText(threadChipSource(task.title, task.id)).catch((reason) =>
            notifyError(errorText(reason), t('Copy thread')),
          ),
      },
    ],
    rename: [
      {
        key: 'rename',
        label: (
          <>
            <Pencil size={14} /> {t('Rename')}
          </>
        ),
        onSelect: () => {
          if (canWrite()) input.onRename()
        },
      },
    ],
    'rename-workspace': input.onRenameWorkspace
      ? [
          {
            key: 'rename-workspace',
            label: t('Rename workspace…'),
            disabled: offline,
            onSelect: () => {
              if (canWrite()) input.onRenameWorkspace?.()
            },
          },
        ]
      : [],
    'rename-ai': [
      {
        key: 'rename-ai',
        label: (
          <>
            <Sparkles size={14} />{' '}
            {t(
              naming || task.titleGenerationState === 'pending'
                ? 'Naming thread'
                : task.titleGenerationState === 'failed'
                  ? 'Retry title generation'
                  : 'Rename with AI',
            )}
          </>
        ),
        // The model settings are this window's own host's, so naming stays with the host on screen.
        disabled: naming || task.titleGenerationState === 'pending' || !onScreen,
        onSelect: () => {
          if (!canWrite() || !onScreen || titleRequest.current) return
          titleRequest.current = true
          setNaming(true)
          // A failed name is a notice, not a line that stays under the thread: the thread itself is fine.
          void host
            .invoke('tasks.generateTitle', task.id, initialSettings, true)
            .then(refresh)
            .catch((reason: unknown) => notifyError(errorText(reason), t('Rename with AI')))
            .finally(() => {
              titleRequest.current = false
              setNaming(false)
            })
        },
      },
    ],
    pin: [
      {
        key: 'pin',
        label: (
          <>
            {task.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />} {task.pinnedAt ? t('Unpin') : t('Pin')}
          </>
        ),
        onSelect: () => void togglePin(),
      },
    ],
    'pull-requests': [
      {
        key: 'pull-requests',
        label: (
          <>
            <GitPullRequest size={14} /> {t('Pull requests…')}
          </>
        ),
        disabled: offline,
        onSelect: () => setManagingPullRequests(true),
      },
    ],
    schedule: [
      {
        key: 'routine',
        label: (
          <>
            <CalendarClock size={14} /> {t('Schedule a message…')}
          </>
        ),
        // Routines open in this window's own host's page.
        disabled: !onScreen,
        onSelect: () => {
          const current = store()
          if (!canWrite() || !current) return
          const thread: RoutineThread = {
            id: task.id,
            title: task.title,
            projectId: task.projectId,
            workspaceId: task.workspaceId,
          }
          current.setSidebar('routines')
          // The page mounts first; it then opens its editor for this thread.
          setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:routine', { detail: { thread } })), 100)
        },
      },
    ],
    follow: onScreen ? follow.entries : [],
    'clear-chat': clearChatItems(task, () => host.invoke('chats.clear', task.id)),
    done: [
      {
        key: 'done',
        label: (
          <>
            {done ? <RotateCcw size={14} /> : <Check size={14} />} {done ? t('Reopen') : t('Mark done')}
          </>
        ),
        onSelect: () => void (done ? reopen() : markDone()),
      },
    ],
    archive: [
      archived
        ? {
            key: 'unarchive',
            label: (
              <>
                <ArchiveRestore size={14} /> {t('Unarchive')}
              </>
            ),
            onSelect: () => void unarchive(),
          }
        : {
            key: 'archive',
            label: (
              <>
                <Archive size={14} /> {t('Archive')}
              </>
            ),
            onSelect: () => void archive(),
          },
    ],
    close: [
      {
        key: 'close',
        label: (
          <>
            <X size={14} /> {t('Close workspace')}
          </>
        ),
        title: t('Closes the tab. Threads keep running and nothing is deleted.'),
        onSelect: () => store()?.closeTask(task.id),
      },
    ],
    'report-problem': [
      { key: 'report-sep', separator: true },
      {
        key: 'report-problem',
        label: (
          <>
            <Bug size={14} /> {t('Report a problem…')}
          </>
        ),
        onSelect: () => openReportProblem({ hostId: host.id, taskId: task.id, title: task.title }),
      },
    ],
    delete: [
      {
        key: 'delete',
        label: (
          <>
            <Trash2 size={14} /> {t('Delete…')}
          </>
        ),
        danger: true,
        onSelect: () => {
          if (canWrite()) setDeleting(true)
        },
      },
    ],
  }
  const shown = threadMenuActions({
    archived,
    done,
    kept,
    conversation: isConversation(task),
    viewOnly,
    workspace: !!input.onRenameWorkspace,
    tabOpen: input.tabOpen,
  }).flatMap((action) => entries[action])

  const dialogs = (
    <>
      {follow.dialog}
      {managingPullRequests && (
        <ThreadPullRequestsDialog
          taskId={task.id}
          title={task.title}
          invoke={host.invoke}
          onOpenPullRequest={(pr) => {
            setManagingPullRequests(false)
            input.onOpen()
            // Another host's thread opens in its own window state; its pull request opens from there.
            if (onScreen)
              store()?.openView(task.id, {
                kind: 'pull-request',
                repoId: pr.repoId,
                url: pr.url,
                number: pr.number,
                title: pr.title,
              })
          }}
          onClose={() => {
            setManagingPullRequests(false)
            void refresh()
          }}
        />
      )}
      {deleting && (
        <DeleteThreadDialog
          task={task}
          hostName={input.hostName}
          sharedWorktree={input.sharedWorktree}
          onCancel={() => setDeleting(false)}
          onDeleted={async () => {
            store()?.forgetTask(task.id)
            setDeleting(false)
          }}
        />
      )}
    </>
  )
  return { entries: shown, dialogs, naming, actions: { togglePin, markDone, reopen, unarchive } }
}
