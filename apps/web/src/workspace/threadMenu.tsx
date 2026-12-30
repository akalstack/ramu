import { useEffect, useState, type ReactNode } from 'react'
import { threadMarkdown } from '@ramu/shared/chat/threadMarkdown'
import { shownDone } from '@ramu/shared/chat/threadDone'
import {
  foldThreadMenu,
  threadMenu,
  threadMenuFacts,
  threadStopFacts,
  type ThreadMenuAction,
  type ThreadMenuIcon,
  type ThreadMenuItem,
} from '@ramu/shared/chat/threadMenu'
import { byNoun, threadNoun } from '@ramu/shared/chat/threadNoun'
import { mergeTarget } from '@ramu/shared/chat/threadFork'
import { threadChipSource } from '@ramu/shared/chat/linkChips'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import type { Task } from '@ramu/shared/types'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Bot,
  Bug,
  CalendarClock,
  Check,
  CirclePause,
  Copy,
  Eye,
  EyeOff,
  FolderClosed,
  GitBranch,
  GitFork,
  GitMerge,
  GitPullRequest,
  Info,
  Layers,
  LayoutList,
  Link2,
  ListChecks,
  ListTree,
  MessageCircleDashed,
  MessageSquareShare,
  Pencil,
  Pin,
  PinOff,
  Play,
  RepositoryGlyph,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from '@/icons'
import { contextKey, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { cachedDataOn } from '../dataQueries'
import { showInExplorer } from '../sidebar/explorer/explorerReveal'
import { setBesideThread } from './besideThreads'
import { openFiles } from './panelOpen'
import { setSavedPanelTarget } from './panelTarget'
import { projectCtx, workspaceOfTask } from './workspaceModel'
import { t } from '../i18n'
import { formatKeys } from '../commands'
import { copyText } from '../ipc'
import { afterMenuCloses, Dialog, type MenuEntry } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { readToolCallDisplay, setToolCallDisplay } from '../chat/toolCallDisplay'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { clearAfterUndo } from '../chat/clearChat'
import { openChatContext, openInstructions } from '../chat/openInstructions'
import { BulkModelDialog } from '../chat/LazyBulkModelDialog'
import { DeleteThreadDialog } from '../chat/DeleteThreadDialog'
import type { Archiving } from '@ramu/shared/chat/threadRoutines'
import { finishThreads } from '../chat/FinishThreadDialog'
import { confirmArchive, offerRoutines, reopens } from '../chat/ThreadRoutinesDialog'
import { RenameThreadDialog } from '../chat/RenameThreadDialog'
import { GroupNameDialog } from '../navigation/GroupNameDialog'
import { allGroups, moveToGroup, moveToNewGroup } from '../navigation/projectGroups'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { openThreadPullRequest } from '../git/openThreadPullRequest'
import { ThreadPullRequestsDialog } from '../git/ThreadPullRequestsDialog'
import { useInitialSettingsReader } from '../models/ModelSets'
import type { RoutineThread } from '../routines/RoutinesPage'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { errorText } from '../lib/errors'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { useHost, type HostApi } from './HostProvider'
import { useComputers } from './computers'
import { useHostSelection } from './HostSelection'
import { useWorkspace, type WorkspaceApi } from './workspace'
import { WorkspaceNameDialog } from './WorkspaceNameDialog'
import { askThread, useThreadScreen, type ThreadScreenAction } from './threadScreen'
import { useFollowMenu } from './stopReporting'
import { runThreadAction } from './threadActions'
import { pauseWithUndo } from './pauseProject'
import { openReportProblem } from '../problems/reportProblem'
import { animateThreadListChange } from './threadListMotion'

/** The desktop's drawing of each icon the shared menu names. */
const MENU_ICONS: Record<ThreadMenuIcon, typeof Pin> = {
  select: ListChecks,
  rename: Pencil,
  workspace: RepositoryGlyph,
  pin: Pin,
  unpin: PinOff,
  group: LayoutList,
  copy: Copy,
  'pull-request': GitPullRequest,
  schedule: CalendarClock,
  model: SlidersHorizontal,
  follow: MessageSquareShare,
  clear: MessageCircleDashed,
  stop: Square,
  pause: CirclePause,
  resume: Play,
  done: Check,
  reopen: RotateCcw,
  archive: Archive,
  unarchive: ArchiveRestore,
  close: X,
  problem: Bug,
  delete: Trash2,
  link: Link2,
  branch: GitBranch,
  continue: GitFork,
  host: ArrowUpRight,
  details: Info,
  instructions: ListChecks,
  context: Layers,
  merge: GitMerge,
  find: Search,
  'show-tool-calls': Eye,
  'hide-tool-calls': EyeOff,
  agents: Bot,
  aside: MessageCircleDashed,
}

export interface ThreadMenuInput {
  task: Task
  host: HostApi
  /** The thread's host's store, read when needed so a list row does not follow every change to it. */
  store: () => WorkspaceApi | null
  /** The thread is on the host this window shows, whose settings and pages its actions use. */
  onScreen: boolean
  /** Its host can't take actions now (not loaded, or another host that is offline). */
  unavailable: boolean
  /** Selects the row, where the menu opens from a list that can select several. */
  onSelectRow?: () => void
  /** Opens the thread, before an action that needs it on screen. */
  onOpen: () => void
  tabOpen?: boolean
  /** Another thread works in the same worktree, which deleting this one keeps. */
  sharedWorktree: boolean
  hostName?: string
}

/**
 * The desktop's chat and thread menu, the same in the thread list and on the thread's title (the shared `threadMenu`
 * decides which actions show, in what groups and order; the phone draws from it too), with the dialogs its actions open.
 * `entries` works the menu out when it opens, so a list of closed menus costs nothing.
 */
export function useThreadMenu(input: ThreadMenuInput): {
  entries: () => MenuEntry[]
  dialogs: ReactNode
  /** Whether a title is being made for it now. */
  naming: boolean
  /** The quick actions a row also offers as buttons. */
  actions: {
    togglePin(): Promise<boolean>
    markDone(): Promise<void>
    reopen(): Promise<boolean>
    unarchive(): Promise<boolean>
    archive(): Promise<void>
    schedule(): void
    /** The thread's list of pull requests, to open, link or remove one. */
    showPullRequests(): void
    /** A project's details, its list of threads, and its files: its own folder's, or those of one item of its context. */
    showDetails(): void
    showThreads(): void
    showFiles(item?: ChatContextItem): void
  }
} {
  const { task, host, store, onScreen, unavailable } = input
  const { viewOnly, canWrite } = useHostWriteAccess()
  const initialSettings = useInitialSettingsReader()
  const [managingPullRequests, setManagingPullRequests] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [naming, setNaming] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [namingGroup, setNamingGroup] = useState(false)
  const [changingModel, setChangingModel] = useState(false)
  const [renamingWorkspace, setRenamingWorkspace] = useState<{
    host: string
    openedOn: string
    workspace: { id: string; name: string }
  } | null>(null)
  const { activeHost } = useHostSelection()
  const computers = useComputers()
  // Cleared only when there is something to clear: an update that changes nothing still costs a memoized row one more
  // drawing on its next change.
  const renameLeftBehind =
    !!renamingWorkspace && (renamingWorkspace.host !== host.id || renamingWorkspace.openedOn !== activeHost)
  useEffect(() => {
    if (renameLeftBehind) setRenamingWorkspace(null)
  }, [renameLeftBehind])
  const ownWorkspace = () =>
    task.workspaceId ? store()?.workspaces?.find((entry) => entry.id === task.workspaceId) : undefined
  const follow = useFollowMenu(task, store, host.invoke)
  const refresh = () => store()?.refresh() ?? Promise.resolve()
  const archived = task.status === 'archived'
  const done = shownDone(task)
  const offline = unavailable || host.status !== 'connected'

  /** A quick action: the list changes at once and the host confirms after; a refusal puts it back with a toast. */
  const change = (patch: ThreadPatch, call: () => Promise<unknown>, kind: string): Promise<boolean> => {
    const current = store()
    if (!canWrite() || !current) return Promise.resolve(false)
    return animateThreadListChange(() => runThreadAction(current, task.id, patch, call, `${task.id}:${kind}`))
  }
  const reopen = () => change({ doneAt: null }, () => host.invoke('tasks.done', task.id, false), 'done')
  const thread = { call: host.invoke, taskId: task.id }
  const unarchive = async () => {
    const changed = await change({ status: 'idle' }, () => host.invoke('tasks.archive', task.id, false), 'archive')
    if (changed) offerRoutines([thread])
    return changed
  }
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
    if (finished) offerThreadUndo('done', 1, reopen, await reopens([thread]))
  }
  const archive = async () => {
    let archiving: Archiving | null = null
    const changed = await change(
      { status: 'archived' },
      async () => {
        archiving = await confirmArchive([thread])
        if (!archiving) throw new ActionCancelled()
        await archiving.archive(thread)
        store()?.forgetTask(task.id)
      },
      'archive',
    )
    if (changed)
      offerThreadUndo('archived', 1, () => change({ status: 'idle' }, () => archiving!.undo(thread), 'archive'))
  }

  const suggestName = async () => {
    // A failed name is a notice in the dialog, not a line that stays under the thread: the thread itself is fine.
    if (!canWrite()) throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
    setNaming(true)
    try {
      const named = await host.invoke('tasks.generateTitle', task.id, initialSettings(), true)
      await refresh()
      return named.title
    } finally {
      setNaming(false)
    }
  }
  const stop = async (call: () => Promise<unknown>) => {
    if (!canWrite()) return
    await call().catch((reason) => notifyError(errorText(reason), t('Stop')))
  }
  const later = (open: () => void) => () => afterMenuCloses(open)
  /** The conversation as Markdown: its main session's events, read from the host (every host serves them). */
  const copyThread = async () => {
    const session = (await host.invoke('agent.list', task.id)).findLast((entry) => !entry.parentId)
    if (!session) throw new Error(t('Nothing to copy yet.'))
    const events = await host.invoke('agent.events', session.id)
    await copyText(
      threadMarkdown(events, {
        title: task.title,
        toolCalls: readToolCallDisplay(toolCallKind),
      }),
    )
  }
  const copied = (text: string) =>
    void copyText(text).then(
      () => notify.add({ type: 'success', title: t('Copied'), timeout: TOAST_MS.success }),
      (reason) => notifyError(errorText(reason), t('Copy')),
    )
  /** An action of the conversation: the thread comes on screen first, once the menu has handed focus back. */
  const inThread = (action: ThreadScreenAction) => () =>
    afterMenuCloses(() => {
      input.onOpen()
      askThread(task.id, action)
    })
  const showFiles = (item?: ChatContextItem) => {
    // Files opens on what was last chosen in it, so the choice is made before the project comes on screen.
    setSavedPanelTarget(host.id, task.id, item?.kind === 'repository' ? projectCtx(item.id) : null)
    if (item?.kind === 'folder')
      showInExplorer(() => {}, {
        hostId: host.id,
        workspace: workspaceOfTask(task),
        repoId: HOST_FILES_REPO,
        // Read from the disk's root, which the host's own files are named from.
        path: item.path.replace(/^\/+/, ''),
      })
    inThread('files')()
  }
  /** What a project's row and title offer beside its details, as its hover card does. */
  const projectEntries = (): MenuEntry[] => {
    const context = viewOnly ? [] : (cachedDataOn(host.id, 'chats.context', task.id) ?? [])
    const named = (Icon: typeof Pin, label: string) => (
      <>
        <Icon size={14} className="flex-none" /> <span className="min-w-0 max-w-64 truncate">{label}</span>
      </>
    )
    const own = () => showFiles()
    const files = { key: 'files', label: named(FolderClosed, t('Files')) }
    return [
      { key: 'threads', label: named(ListTree, t('Threads')), onSelect: inThread('threads') },
      // A viewer is refused the files by the host.
      ...(viewOnly
        ? []
        : context.length
          ? [
              {
                ...files,
                submenu: [
                  { key: 'files:own', label: named(FolderClosed, t('Project folder')), onSelect: own },
                  ...context.map((item) => ({
                    key: `files:${contextKey(item)}`,
                    label: named(item.kind === 'folder' ? FolderClosed : RepositoryGlyph, item.name),
                    onSelect: () => showFiles(item),
                  })),
                ],
              },
            ]
          : [{ ...files, onSelect: own }]),
    ]
  }
  /** What each action does here; the shared model decides which show, in what groups, with which label and icon. */
  const actions: Record<ThreadMenuAction, () => void> = {
    select: () => input.onSelectRow?.(),
    rename: later(() => {
      if (canWrite()) setRenaming(true)
    }),
    'rename-workspace': () => {
      const workspace = ownWorkspace()
      if (canWrite() && workspace) setRenamingWorkspace({ host: host.id, openedOn: activeHost, workspace })
    },
    pin: () => void togglePin(),
    group: () => {},
    copy: () =>
      void copyThread().then(
        () =>
          notify.add({
            type: 'success',
            title: t('Conversation copied'),
            timeout: TOAST_MS.success,
          }),
        (reason) => notifyError(errorText(reason), t('Copy conversation as text')),
      ),
    'pull-requests': () => setManagingPullRequests(true),
    schedule: () => {
      // Routines open in this window's own host's page, so another host's thread brings its host on screen first.
      if (!onScreen) return inThread('schedule')()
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
    'change-model': later(() => {
      if (canWrite()) setChangingModel(true)
    }),
    follow: () => {},
    instructions: () =>
      afterMenuCloses(() =>
        openInstructions({ hostId: host.id, taskId: task.id, readOnly: task.instructions === 'started' }),
      ),
    context: () => afterMenuCloses(() => openChatContext({ hostId: host.id, taskId: task.id })),
    'clear-chat': later(() => {
      if (canWrite()) setClearing(true)
    }),
    stop: () => void stop(() => host.invoke('threads.stopStarted', [task.id], false)),
    'stop-started': () => void stop(() => host.invoke('threads.stopChildren', task.id)),
    pause: () => void stop(() => pauseWithUndo(host.invoke, task.id, 'menu')),
    resume: () => void stop(() => host.invoke('chats.resume', task.id)),
    done: () => void (done ? reopen() : markDone()),
    archive: () => void (archived ? unarchive() : archive()),
    close: () => store()?.closeTask(task.id),
    'report-problem': () => openReportProblem({ hostId: host.id, taskId: task.id, title: task.title }),
    delete: () => {
      if (canWrite()) setDeleting(true)
    },
    'copy-link': () => copied(threadChipSource(task.title, task.id)),
    'copy-branch': () => copied(task.branch ?? ''),
    continue: inThread('continue'),
    'continue-host': inThread('continue-host'),
    'merge-back': inThread('merge-back'),
    details: inThread('details'),
    find: inThread('find'),
    // The same device choice as Settings › Appearance, for every chat or every thread at once.
    'tool-calls': () =>
      afterMenuCloses(() => {
        input.onOpen()
        setToolCallDisplay(toolCallKind, readToolCallDisplay(toolCallKind) === 'shown' ? 'hidden' : 'shown')
      }),
    agents: inThread('agents'),
    aside: inThread('aside'),
  }
  const disabled: Partial<Record<ThreadMenuAction, boolean>> = {
    'rename-workspace': offline,
    'pull-requests': offline,
  }
  const noun = threadNoun(task)
  const toolCallKind = noun === 'chat' ? 'chats' : 'threads'
  const titles: Partial<Record<ThreadMenuAction, string>> = {
    select: byNoun(
      noun,
      t('Select several projects to act on at once. Cmd/Ctrl-click or Shift-click also works.'),
      t('Select several threads to act on at once. Cmd/Ctrl-click or Shift-click also works.'),
    ),
    close: byNoun(
      noun,
      t('Closes the tab. The project stays and nothing is deleted.'),
      t('Closes the tab. Threads keep running and nothing is deleted.'),
    ),
  }
  const labelled = ({ icon, label, values }: Pick<ThreadMenuItem, 'icon' | 'label' | 'values'>) => {
    const Icon = MENU_ICONS[icon]
    return (
      <>
        <Icon size={14} className="flex-none" /> <span className="min-w-0 max-w-64 truncate">{t(label, values)}</span>
      </>
    )
  }
  const entry = (item: ThreadMenuItem): MenuEntry => ({
    key: item.action,
    label: labelled(item),
    ...(item.keys ? { keys: formatKeys(item.keys) } : {}),
    ...(titles[item.action] ? { title: titles[item.action] } : {}),
    ...(item.danger ? { danger: true } : {}),
    ...(disabled[item.action]
      ? { disabled: true, title: host.status === 'connecting' ? t('Connecting…') : t('Host is offline') }
      : {}),
    onSelect: actions[item.action],
  })
  /**
   * Where the thread works, for the ones without the row under a message box that says it: a device that only reads, a
   * thread still being set up, an archived one.
   */
  const placeEntries = (): MenuEntry[] => {
    if (!viewOnly && !archived && task.executionState) return []
    const current = store()
    const project = current?.projectOf(task.id)
    if (!current || !project) return []
    const worktree = ownWorkspace()
    const checkout = worktree ? t('Isolated worktree') : t('Current checkout')
    const path = worktree?.path ?? project.root
    const repositories = (current.bindings[task.id] ?? []).filter((binding) => !binding.folderOnly && !binding.notGit)
    const lines =
      repositories.length > 1
        ? repositories.map((binding) => [binding.repoName, checkout, binding.checkedOut ?? binding.taskBranch])
        : [[project.name, checkout, worktree?.branch ?? task.branch]]
    return [
      ...lines.map((line, index) => ({ key: `place-${index}`, heading: line.filter(Boolean).join(' · ') })),
      ...(path
        ? [
            {
              key: 'copy-path',
              title: path,
              label: (
                <>
                  <Copy size={14} className="flex-none" /> {t('Copy path')}
                </>
              ),
              onSelect: () => copied(path),
            },
          ]
        : []),
      { key: 'sep-place', separator: true },
    ]
  }
  /** The person's groups to choose from, a new one, and the way out of the one it is in. */
  const groupEntries = (): MenuEntry[] => {
    const known = allGroups()
    const move = (to: string | null) => () => {
      if (canWrite()) moveToGroup(task.id, to)
    }
    return [
      ...known.map(({ group }) => ({
        key: group.id,
        label: group.name,
        selected: task.group?.id === group.id,
        onSelect: move(group.id),
      })),
      ...(known.length ? [{ key: 'groups-separator', separator: true as const }] : []),
      {
        key: 'new-group',
        label: t('New group…'),
        onSelect: later(() => {
          if (canWrite()) setNamingGroup(true)
        }),
      },
      ...(task.group ? [{ key: 'no-group', label: t('Remove from group'), onSelect: move(null) }] : []),
    ]
  }
  const entries = (): MenuEntry[] => {
    const tasks = store()?.tasks ?? []
    const groups = threadMenu(
      threadMenuFacts(task, {
        viewOnly,
        list: !!input.onSelectRow,
        workspace: !!ownWorkspace(),
        tabOpen: input.tabOpen,
        changeModel: !offline,
        ...threadStopFacts(task, tasks),
      }),
      {
        toolCalls: readToolCallDisplay(toolCallKind),
        started: !!task.executionState,
        hosts: (computers?.computers ?? [])
          .filter((computer) => computer.id !== host.id && computer.status === 'connected')
          .map((computer) => computer.name),
        mergeTarget: mergeTarget(task, (id) => tasks.find((other) => other.id === id)?.title)?.title,
        branch: task.branch,
        placeRow: !!task.executionState,
      },
    )
    return [
      ...placeEntries(),
      ...groups.flatMap((group, index) => [
        ...(index ? [{ key: `sep-${group[0]!.action}`, separator: true as const }] : []),
        ...foldThreadMenu(group).flatMap((item): MenuEntry[] => {
          if ('items' in item)
            return [{ key: item.folder, label: labelled(item), submenu: item.items.map((each) => entry(each)) }]
          // Following lists the chats to report to, and stopping reports, as its own entries.
          if (item.action === 'follow') return follow.entries().filter((each) => !each.separator)
          if (item.action === 'group')
            return [{ key: 'group', label: labelled(item), disabled: offline, submenu: groupEntries() }]
          return item.action === 'details' ? [entry(item), ...projectEntries()] : [entry(item)]
        }),
      ]),
    ]
  }

  const dialogs = (
    <>
      {renaming && (
        <RenameThreadDialog
          task={task}
          online={!viewOnly && !offline}
          onSave={(title) => change({ title }, () => host.invoke('tasks.rename', task.id, title), 'rename')}
          // The model settings are this window's own host's, so naming stays with the host on screen.
          {...(onScreen ? { onSuggest: suggestName } : {})}
          onClose={() => setRenaming(false)}
        />
      )}
      {namingGroup && (
        <GroupNameDialog onSave={(name) => moveToNewGroup(task.id, name)} onClose={() => setNamingGroup(false)} />
      )}
      {clearing && (
        <Dialog
          title={t('Clear this conversation?')}
          confirmLabel={t('Clear conversation')}
          danger
          onConfirm={() => {
            setClearing(false)
            clearAfterUndo(() => host.invoke('chats.clear', task.id))
          }}
          onCancel={() => setClearing(false)}
        >
          <p>{t('Its messages so far are deleted. The project stays where it is and starts fresh.')}</p>
          {task.instructions === 'set' && <p>{t('Its instructions are kept.')}</p>}
        </Dialog>
      )}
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
            const ws = onScreen && store()
            if (ws) openThreadPullRequest(ws, task.id, pr)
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
      {renamingWorkspace && !renameLeftBehind && (
        <WorkspaceNameDialog
          key={`${host.id}:${renamingWorkspace.workspace.id}`}
          workspace={renamingWorkspace.workspace}
          online={!viewOnly && host.status === 'connected'}
          onSave={async (name, before) => {
            if (!canWrite()) throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
            await host.invoke('workspaces.rename', renamingWorkspace.workspace.id, name, before)
            await refresh()
          }}
          onClose={() => setRenamingWorkspace((current) => (current === renamingWorkspace ? null : current))}
        />
      )}
      {changingModel && (
        <BulkModelDialog target={{ kind: 'chat', hostId: host.id, task }} onClose={() => setChangingModel(false)} />
      )}
    </>
  )
  return {
    entries,
    dialogs,
    naming,
    actions: {
      togglePin,
      markDone,
      reopen,
      unarchive,
      archive,
      schedule: actions.schedule,
      showPullRequests: () => setManagingPullRequests(true),
      showDetails: inThread('details'),
      showThreads: inThread('threads'),
      showFiles,
    },
  }
}

/**
 * The menu of the thread open in this window, with this window's host, open tabs and worktrees read for it: the same
 * entries as its row in the list, for the thread's header to show.
 */
export function useOpenThreadMenu(task: Task) {
  const ws = useWorkspace()
  const host = useHost()
  const computers = useComputers()
  const menu = useThreadMenu({
    task,
    host,
    store: () => ws,
    onScreen: true,
    unavailable: false,
    onOpen: () => {},
    tabOpen: ws.ui.openTaskIds.includes(task.id),
    sharedWorktree:
      !!task.workspaceId && ws.tasks.some((entry) => entry.id !== task.id && entry.workspaceId === task.workspaceId),
    hostName: computers?.computers.find((computer) => computer.id === host.id)?.name,
  })
  // Its row on another host's list asks for these once the thread is here.
  useThreadScreen(task.id, {
    schedule: menu.actions.schedule,
    threads: () => {
      setBesideThread(host.id, task.id, null)
      ws.openView(task.id, { kind: 'threads' })
    },
    files: () => openFiles(ws, task.id),
  })
  return menu
}
