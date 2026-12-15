import { copyText, failed } from '../runtime/feedback'
import { shownDone } from '@ramu/shared/chat/threadDone'
import {
  stoppableStarted,
  threadStopFacts,
  threadMenu,
  threadMenuFacts,
  type ThreadMenuAction,
  type ThreadMenuIcon,
} from '@ramu/shared/chat/threadMenu'
import { threadChipSource } from '@ramu/shared/chat/linkChips'
import { byNoun, threadNoun } from '@ramu/shared/chat/threadNoun'
import { SheetGroup, SheetOption } from './SheetOptions'
import { projectIdentity, useHostIdentities } from '../runtime/identities'
import { roomAction, roomActionLabel, threadStatus, titleSourceNote } from '@ramu/shared/chat/threadStatus'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { runsBy } from '../runtime/groupRuns'
import { translate, type TranslationValues } from '@ramu/shared/i18n'
import { readRemovalCommands, removalReview } from '@ramu/shared/chat/taskRemoval'
import { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import {
  Archive,
  ArchiveRestore,
  Copy,
  FolderSearch,
  ListChecks,
  Pencil,
  Pin,
  PinOff,
  Play,
  Square,
  SquarePen,
  SquareTerminal,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UsersRound,
  CalendarClock,
  CircleAlert,
  GitPullRequest,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  CircleSlash,
  Image,
  MessageSquareShare,
  Check,
  RotateCcw,
  FolderGit2,
  Link2,
  MessageCircleDashed,
  X,
} from '../icons'
import { useRouter } from 'expo-router'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import type { MobileProject } from '../runtime/types'
import { font, space } from '../theme'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStore, useStoreValue } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { VIEW_ONLY_WRITE_NOTICE } from '../runtime/viewerAccess'
import { useT, useSay } from '../i18n'
import { confirmDone } from './confirmDone'
import { runChatAction } from '../runtime/threadActions'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { Button, Sheet, T, TextField, type Icon } from './ui'
import { ProjectCommandSettings } from './ProjectCommandSettings'
import { ProjectRoutingSettings } from './ProjectRoutingSettings'
import { ProjectIconSheet } from './ProjectIconSheet'
import { useBulkThreadActions } from './BulkThreadActions'
import { confirmClearChat } from './clearChatAction'
import type { HeaderMenuAction } from './Screen'
import { FollowThreadSheet } from './FollowThreadSheet'
import { BulkModelSheet } from './BulkModelSheet'
import { afterDismissals } from '../runtime/presentation'

/**
 * Whether the thread's host is away, saying so when it is. A change to a thread is made on its host, so a tap on
 * Pin, Rename, Archive or Delete while the host is offline used to do nothing at all.
 */
function hostAway(
  store: { isOnline(id: string): boolean; language: Parameters<typeof translate>[0] },
  chat: { computerId: string },
): boolean {
  if (store.isOnline(chat.computerId)) return false
  Alert.alert(translate(store.language, 'This host is offline. Reconnect before taking this action.'))
  return true
}

/** Presents one review for the selected host; it never retries a deletion automatically. */
export async function confirmChatDeletion(
  store: Pick<ReturnType<typeof useStore>, 'invoke' | 'changeChat' | 'language' | 'computers' | 'chats'>,
  chat: Chat,
  done?: () => void,
  isCurrent: () => boolean = () => true,
  presented?: () => void,
) {
  const t = (text: string) => translate(store.language, text)
  const viewer = () => store.computers.find((host) => host.id === chat.computerId)?.access === 'viewer'
  if (viewer() || !isCurrent()) return
  try {
    const commands = await readRemovalCommands(
      (method, taskId) => store.invoke(chat.computerId, method, taskId),
      chat.taskId,
    )
    if (!isCurrent() || viewer()) return
    const unknown = commands.some((command) => command.state === 'unknown')
    const live = commands.some((command) => command.state !== 'unknown')
    const shared =
      !!chat.workspaceId &&
      store.chats.some(
        (other) =>
          other.computerId === chat.computerId &&
          other.taskId !== chat.taskId &&
          other.workspaceId === chat.workspaceId,
      )
    const canRemoveWorktree = chat.mode === 'worktree' && !unknown && !shared
    const noun = threadNoun(chat)
    let deleting = false
    const remove = async (removeWorktrees: boolean) => {
      if (deleting || !isCurrent() || viewer()) return
      deleting = true
      try {
        // Gone from the lists at once; a refusal brings it back with the reason.
        await store.changeChat(chat.id, { removed: true }, () =>
          commands.length
            ? store.invoke(chat.computerId, 'tasks.delete', chat.taskId, removeWorktrees, removalReview(commands))
            : store.invoke(chat.computerId, 'tasks.delete', chat.taskId, removeWorktrees),
        )
        done?.()
      } catch (error) {
        Alert.alert(
          byNoun(noun, t('Could not update chat'), t('Could not update thread')),
          t(error instanceof Error ? error.message : String(error)),
        )
      }
    }
    const host = store.computers.find((computer) => computer.id === chat.computerId)?.name ?? chat.computerId
    const message = [
      chat.title,
      host,
      canRemoveWorktree
        ? t('This removes the thread from the host. Choose whether to keep its worktree. Branches are kept.')
        : byNoun(
            noun,
            t('This removes the chat from the host.'),
            t('This removes the thread from the host. Files in the checkout stay.'),
          ),
      ...commands.map(
        (command) =>
          `${command.command} · ${t(command.state === 'unknown' ? 'Unknown' : command.state === 'stopping' ? 'Stopping' : 'Running')}`,
      ),
      ...(live
        ? [
            byNoun(
              noun,
              t(
                'Background commands must stop before the chat is deleted. If one keeps running, the chat stays so you can inspect or force stop it.',
              ),
              t(
                'Background commands must stop before the thread is deleted. If one keeps running, the thread stays so you can inspect or force stop it.',
              ),
            ),
          ]
        : []),
      ...(unknown
        ? [
            t(
              'Commands with unknown status cannot be stopped from here. Deleting forgets their saved output and keeps the checkout files. Check those commands on the host.',
            ),
          ]
        : []),
    ].join('\n\n')
    presented?.()
    Alert.alert(byNoun(noun, t('Delete chat?'), t('Delete thread?')), message, [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: live
          ? unknown
            ? byNoun(noun, t('Stop known commands and delete chat'), t('Stop known commands and delete thread'))
            : byNoun(noun, t('Stop commands and delete chat'), t('Stop commands and delete thread'))
          : unknown
            ? byNoun(noun, t('Delete chat and forget records'), t('Delete thread and forget records'))
            : t('Delete'),
        style: 'destructive',
        onPress: () => {
          void remove(false)
        },
      },
      ...(canRemoveWorktree
        ? [
            {
              text: t('Delete and remove worktree'),
              style: 'destructive' as const,
              onPress: () => {
                void remove(true)
              },
            },
          ]
        : []),
    ])
  } catch (error) {
    if (isCurrent())
      Alert.alert(
        byNoun(threadNoun(chat), t('Could not update chat'), t('Could not update thread')),
        error instanceof Error ? error.message : String(error),
      )
  }
}

/**
 * Offers to bring a thread back after it left the list (marked done or archived). Pinning, reopening and unarchiving
 * stay where you can see them, so they get no toast.
 */
export function offerThreadUndo(store: ReturnType<typeof useStore>, chat: Chat, kind: 'done' | 'archived') {
  showToast(kind === 'done' ? 'threadDone' : 'threadArchived', {
    label: 'undo',
    run: () =>
      void runChatAction(
        () => store,
        chat.id,
        kind === 'done' ? { doneAt: null } : { status: 'idle' },
        () => store.invoke(chat.computerId, kind === 'done' ? 'tasks.done' : 'tasks.archive', chat.taskId, false),
        `${chat.id}:${kind === 'done' ? 'done' : 'archive'}`,
      ),
  })
}

/** Marks a thread done, or reopens it; the caller has checked its host can take the change. */
async function toggleChatDone(latest: () => ReturnType<typeof useStore>, say: ReturnType<typeof useSay>, chat: Chat) {
  const change = (patch: ThreadPatch, call: () => Promise<unknown>) =>
    runChatAction(latest, chat.id, patch, call, `${chat.id}:done`)
  if (shownDone(chat)) {
    await change({ doneAt: null }, () => latest().invoke(chat.computerId, 'tasks.done', chat.taskId, false))
    return
  }
  // The row moves to Done at once; when that would stop running work, the person is asked while it shows there.
  const finished = await change({ doneAt: Date.now() }, async () => {
    const finish = await confirmDone(latest().invoke, say, [chat])
    if (!finish) throw new ActionCancelled()
    await latest().invoke(chat.computerId, 'tasks.done', ...finish(chat.taskId))
  })
  if (finished) offerThreadUndo(latest(), chat, 'done')
}

/** One-shot pin/done/archive commands shared by the row's swipe actions. */
export function useChatCommands(chat: Chat) {
  const latest = useLatestStore()
  const say = useSay()
  const viewOnly = useStoreValue(
    ({ computers }) => computers?.find((host) => host.id === chat.computerId)?.access === 'viewer',
  )
  const revision = useRef(0)
  const loading = useRef(false)
  useEffect(
    () => () => {
      revision.current++
      loading.current = false
    },
    [chat.computerId, chat.taskId],
  )
  const writable = () =>
    latest().isOnline(chat.computerId) &&
    latest().computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  // The row changes at once; the host's answer confirms it, and a refusal puts it back with a toast and Try again.
  const change = async (patch: ThreadPatch, call: () => Promise<unknown>, kind: string) => {
    if (hostAway(latest(), chat) || !writable()) return false
    return runChatAction(latest, chat.id, patch, call, `${chat.id}:${kind}`)
  }
  return {
    viewOnly,
    pinned: chat.pinnedAt !== null,
    archived: chat.status === 'archived',
    // A thread still delivering reads as delivering, so it offers Mark done rather than Reopen.
    done: shownDone(chat),
    togglePin: () =>
      change(
        { pinnedAt: chat.pinnedAt === null ? Date.now() : null },
        () => latest().invoke(chat.computerId, 'tasks.pin', chat.taskId, chat.pinnedAt === null),
        'pin',
      ),
    toggleDone: async () => {
      if (hostAway(latest(), chat) || !writable()) return
      await toggleChatDone(latest, say, chat)
    },
    toggleArchive: async () => {
      const archiving = chat.status !== 'archived'
      const changed = await change(
        { status: archiving ? 'archived' : 'idle' },
        () => latest().invoke(chat.computerId, 'tasks.archive', chat.taskId, archiving),
        'archive',
      )
      if (changed && archiving) offerThreadUndo(latest(), chat, 'archived')
    },
    /** Asks first; `done` runs after the chat is gone (a chat screen leaves itself). */
    confirmDelete: (done?: () => void, presented?: () => void) => {
      if (hostAway(latest(), chat) || !writable() || loading.current) return
      loading.current = true
      const mine = revision.current
      void confirmChatDeletion(latest(), chat, done, () => revision.current === mine && writable(), presented).finally(
        () => {
          if (revision.current === mine) loading.current = false
        },
      )
    },
  }
}

/** The phone's drawing of each icon the shared menu names, in the sheet and (as SF Symbols) in the iOS header menu. */
const MENU_ICONS: Record<ThreadMenuIcon, Icon> = {
  select: ListChecks,
  rename: Pencil,
  workspace: FolderGit2,
  pin: Pin,
  unpin: PinOff,
  link: Link2,
  'pull-request': GitPullRequest,
  schedule: CalendarClock,
  model: SlidersHorizontal,
  follow: MessageSquareShare,
  stop: Square,
  clear: MessageCircleDashed,
  done: Check,
  reopen: RotateCcw,
  archive: Archive,
  unarchive: ArchiveRestore,
  close: X,
  problem: CircleAlert,
  delete: Trash2,
}
const MENU_SYMBOLS: Record<ThreadMenuIcon, HeaderMenuAction['icon']> = {
  select: 'checklist',
  rename: 'pencil',
  workspace: 'folder',
  pin: 'pin',
  unpin: 'pin.slash',
  link: 'link',
  'pull-request': 'arrow.triangle.pull',
  schedule: 'calendar.badge.clock',
  model: 'slider.horizontal.3',
  follow: 'bubble.left.and.bubble.right',
  clear: 'eraser',
  done: 'checkmark.circle',
  reopen: 'arrow.uturn.backward',
  archive: 'archivebox',
  unarchive: 'tray.and.arrow.up',
  stop: 'stop.fill',
  close: 'xmark',
  problem: 'exclamationmark.bubble',
  delete: 'trash',
}

export interface ChatMenuItem {
  action: ThreadMenuAction
  icon: Icon
  symbol: HeaderMenuAction['icon']
  label: string
  danger?: boolean
  onPress: () => void
}

/**
 * The shared chat and thread menu (`threadMenu`) as the phone draws it, in groups, with what each action does here. The
 * long-press sheet and the chat screen's header menu both use it, so they list the same actions as each other and as
 * the desktop.
 */
export function useChatMenu(
  chat: Chat | undefined,
  {
    close,
    onSelect,
    onRename,
    onFollow,
    onChangeModel,
    onGone,
  }: {
    /** Closes the surface the menu opened from, before an action runs. */
    close: () => void
    /** Selects the row, where the menu opens from a list. */
    onSelect?: () => void
    onRename: () => void
    onFollow: () => void
    onChangeModel?: () => void
    /** Runs once the thread is deleted or archived, so a thread screen can leave itself. */
    onGone?: () => void
  },
): ChatMenuItem[][] {
  const latest = useLatestStore()
  const router = useRouter()
  const say = useSay()
  const viewOnly = useStoreValue(
    (store) => store.computers?.find((host) => host.id === chat?.computerId)?.access === 'viewer',
  )
  const online = useStoreValue((store) => (chat ? store.isOnline(chat.computerId) : false))
  // Two numbers-only reads, so the menu redraws only when what it offers to stop changes.
  const stoppable = !!chat && threadStopFacts(chat, []).stoppable
  const startedRunning = useStoreValue((store) =>
    chat
      ? stoppableStarted(
          chat.taskId,
          (store.chats ?? [])
            .filter((other) => other.computerId === chat.computerId)
            .map((other) => ({ ...other, id: other.taskId })),
        )
      : 0,
  )
  const deleting = useRef(false)
  // Called before a thread screen knows its thread, so its hooks run in the same order either way.
  if (!chat) return []
  const reachable = () =>
    latest().isOnline(chat.computerId) &&
    latest().computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  /** Whether its host can take a change now, saying so when it is offline. */
  const writable = () => !hostAway(latest(), chat) && reachable()
  /** A quick action: the row changes at once, the host confirms after, and a refusal puts it back with Try again. */
  const change = (patch: ThreadPatch, call: () => Promise<unknown>, kind: string) => {
    if (!writable()) return Promise.resolve(false)
    close()
    return runChatAction(() => latest(), chat.id, patch, call, `${chat.id}:${kind}`)
  }
  const stop = (call: () => Promise<unknown>) => {
    if (!writable()) return
    close()
    void call().catch((error: unknown) =>
      Alert.alert(say('Stop'), error instanceof Error ? error.message : String(error)),
    )
  }
  const archived = chat.status === 'archived'
  const actions: Record<ThreadMenuAction, () => void> = {
    select: () => {
      close()
      onSelect?.()
    },
    rename: () => {
      if (writable()) onRename()
    },
    // The phone has no worktree names or tabs; the model offers these on the desktop only.
    'rename-workspace': () => {},
    close: () => {},
    pin: () =>
      void change(
        { pinnedAt: chat.pinnedAt === null ? Date.now() : null },
        () => latest().invoke(chat.computerId, 'tasks.pin', chat.taskId, chat.pinnedAt === null),
        'pin',
      ),
    copy: () => {
      close()
      // Pasted into a message box it is the thread's chip; anywhere else it reads as a Markdown link.
      void copyText(threadChipSource(chat.title, chat.taskId))
    },
    'pull-requests': () => {
      if (hostAway(latest(), chat)) return
      close()
      afterDismissals(() => router.push({ pathname: '/chat/[id]/pull-requests', params: { id: chat.id } }))
    },
    schedule: () => {
      if (!writable()) return
      close()
      afterDismissals(() =>
        router.push({ pathname: '/routine-edit', params: { computer: chat.computerId, thread: chat.id } }),
      )
    },
    'change-model': () => {
      if (writable()) onChangeModel?.()
    },
    follow: () => {
      if (writable()) onFollow()
    },
    'clear-chat': () => {
      close()
      confirmClearChat(chat, () => latest(), writable)
    },
    stop: () => stop(() => latest().invoke(chat.computerId, 'threads.stopStarted', [chat.taskId], false)),
    'stop-started': () => stop(() => latest().invoke(chat.computerId, 'threads.stopChildren', chat.taskId)),
    done: () => {
      if (!writable()) return
      close()
      void toggleChatDone(latest, say, chat)
    },
    archive: () =>
      void change(
        { status: archived ? 'idle' : 'archived' },
        () => latest().invoke(chat.computerId, 'tasks.archive', chat.taskId, !archived),
        'archive',
      ).then((changed) => {
        if (changed && !archived) {
          offerThreadUndo(latest(), chat, 'archived')
          onGone?.()
        }
      }),
    'report-problem': () => {
      close()
      afterDismissals(() =>
        router.push({ pathname: '/report', params: { host: chat.computerId, thread: chat.taskId, title: chat.title } }),
      )
    },
    delete: () => {
      if (!writable() || deleting.current) return
      deleting.current = true
      void confirmChatDeletion(latest(), chat, onGone, reachable, close).finally(() => {
        deleting.current = false
      })
    },
  }
  const facts = threadMenuFacts(chat, {
    viewOnly,
    list: !!onSelect,
    stoppable,
    startedRunning,
    changeModel: online && !!onChangeModel,
  })
  return threadMenu(facts).map((group) =>
    group.map((item) => ({
      action: item.action,
      icon: MENU_ICONS[item.icon],
      symbol: MENU_SYMBOLS[item.icon],
      label: say(item.label, item.values),
      ...(item.danger ? { danger: true } : {}),
      onPress: actions[item.action],
    })),
  )
}

type Extra = { icon: Icon; label: string; onPress?: () => void; group?: string; heading?: string }

/** Long-press actions for a chat or thread, the same as the desktop's menu for it, with the screen's own above. */
export function ChatActionsSheet({
  chat,
  open,
  onClose,
  rename = false,
  follow = false,
  changeModel = false,
  extras = [],
  onSelect,
  onGone,
}: {
  chat: Chat
  open: boolean
  onClose: () => void
  rename?: boolean
  /** Shows only the choice of a chat to report to, as the header menu's Follow in chat… does; `onClose` ends it. */
  follow?: boolean
  /** Opens only the bulk model/login sheet, as the header menu's Change model action does; `onClose` ends it. */
  changeModel?: boolean
  /** Screen-specific actions listed above the shared ones; each runs once the sheet has closed. Each `group` is set apart by a divider. */
  extras?: Extra[]
  /** Selects the row, where the sheet opens from a list: Select leads the menu. */
  onSelect?: () => void
  /** Runs once the thread is deleted or archived, so a thread screen can leave itself. */
  onGone?: () => void
}) {
  // Always mounted under an open thread, so it draws from what it shows only; a tap reads the store as it is then.
  const latest = useLatestStore()
  const language = useStoreValue((store) => store.language)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const [naming, setNaming] = useState(false)
  const titleRequest = useRef(false)
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(chat.title)
  // Set as the sheet opens, not when the title changes under it: a title the host generates while the person types
  // a new one would otherwise close the form and drop what they typed.
  useEffect(() => {
    if (open) {
      setRenaming(rename)
      setTitle(chat.title)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [open, rename] by design; the title is read as of that run
  }, [open, rename])
  const viewOnly = useStoreValue(
    (store) => store.computers?.find((host) => host.id === chat.computerId)?.access === 'viewer',
  )
  const writable = () =>
    latest().isOnline(chat.computerId) &&
    latest().computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  const say = (text: string, values?: TranslationValues) => translate(language, text, values)
  const noun = threadNoun(chat)
  const couldNotUpdate = () => byNoun(noun, say('Could not update chat'), say('Could not update thread'))
  const run = async (fn: () => Promise<unknown>) => {
    if (hostAway(latest(), chat) || !writable()) return
    onClose()
    try {
      await fn()
      // A thread's own action changes that thread; the rest of the host is read as it changes.
      await latest().refresh(chat.computerId, new Set([chat.taskId]))
    } catch (error) {
      Alert.alert(couldNotUpdate(), error instanceof Error ? error.message : String(error))
    }
  }
  const saveTitle = () => {
    const next = title.trim()
    if (!next || hostAway(latest(), chat) || !writable()) return
    onClose()
    if (next !== chat.title)
      void runChatAction(
        () => latest(),
        chat.id,
        { title: next },
        () => latest().invoke(chat.computerId, 'tasks.rename', chat.taskId, next),
        `${chat.id}:rename`,
      )
  }
  /** Asks the host for a title from the conversation: it names the thread at once and fills the field to keep or edit. */
  const suggestName = () => {
    if (!chat.settings || hostAway(latest(), chat) || !writable() || titleRequest.current) return
    titleRequest.current = true
    setNaming(true)
    void latest()
      .invoke(chat.computerId, 'tasks.generateTitle', chat.taskId, chat.settings, true)
      .then((named) => {
        setTitle(named.title)
        return latest().refresh(chat.computerId, new Set([chat.taskId]))
      })
      .catch((error: unknown) => Alert.alert(couldNotUpdate(), error instanceof Error ? error.message : String(error)))
      .finally(() => {
        titleRequest.current = false
        setNaming(false)
      })
  }
  const [following, setFollowing] = useState(false)
  const [changingModel, setChangingModel] = useState(false)
  const menu = useChatMenu(chat, {
    close: onClose,
    ...(onSelect ? { onSelect } : {}),
    onRename: () => setRenaming(true),
    onFollow: () => {
      onClose()
      setTimeout(() => setFollowing(true), 300)
    },
    onChangeModel: () => {
      onClose()
      setTimeout(() => setChangingModel(true), 300)
    },
    ...(onGone ? { onGone } : {}),
  })
  type Row = { icon: Icon; label: string; danger?: boolean; onPress?: () => void; group: string; heading?: string }
  const rows: Row[] = [
    ...extras.map((extra) => ({
      group: 'screen',
      ...extra,
      onPress: extra.onPress
        ? () => {
            onClose()
            setTimeout(extra.onPress!, 300)
          }
        : undefined,
    })),
    // A start, a next turn or heavy commands waiting for room on its host go ahead at once, whatever its pressure.
    ...(!viewOnly && (chat.hold?.kind === 'room' || chat.hold?.kind === 'command')
      ? [
          {
            icon: Play,
            label: say(roomActionLabel(roomAction(chat) ?? 'start')),
            group: 'hold',
            onPress: () => void run(() => latest().invoke(chat.computerId, 'threads.startNow', chat.taskId)),
          },
          // As on the desktop: a thread's own start or next turn moves up the line, and a start can be cancelled
          // (marked done, with Undo). Heavy commands keep the order their agents started them in.
          ...(chat.hold.kind === 'room' && (chat.hold.position ?? 1) > 1
            ? [
                {
                  icon: ArrowUp,
                  label: say('Move up'),
                  group: 'hold',
                  onPress: () =>
                    void run(() => latest().invoke(chat.computerId, 'threads.moveParked', chat.taskId, 'up')),
                },
                {
                  icon: ChevronsUp,
                  label: say('Move to front'),
                  group: 'hold',
                  onPress: () =>
                    void run(() => latest().invoke(chat.computerId, 'threads.moveParked', chat.taskId, 'front')),
                },
              ]
            : []),
          ...(chat.hold.kind !== 'room' || chat.hold.next
            ? []
            : [
                {
                  icon: CircleSlash,
                  label: say('Cancel start'),
                  group: 'hold',
                  onPress: () =>
                    void run(async () => {
                      await latest().invoke(chat.computerId, 'tasks.done', chat.taskId, true)
                      offerThreadUndo(latest(), chat, 'done')
                    }),
                },
              ]),
        ]
      : []),
    ...menu.flatMap((group, index) =>
      group.map((item) => ({
        icon: item.icon,
        label: item.label,
        ...(item.danger ? { danger: true } : {}),
        onPress: item.onPress,
        group: `menu-${index}`,
      })),
    ),
  ]
  const status = threadStatus(chat, false, chat.goal)
  const about = [
    status && status.full !== status.short ? say(status.full, status.values) : null,
    status?.next ? say(status.next) : null,
    chat.startedFrom ? threadOriginLabel(chat.startedFrom, say) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const pendingName = naming || chat.titleGenerationState === 'pending'
  return (
    <>
      <Sheet open={open} onClose={onClose} title={renaming ? say('Rename') : chat.title}>
        {viewOnly ? <T tone="text2">{VIEW_ONLY_WRITE_NOTICE[language]}</T> : null}
        {renaming ? (
          <View style={{ padding: space.l, gap: space.m }}>
            <TextField
              autoFocus
              editable={!viewOnly && !pendingName}
              value={title}
              onChangeText={setTitle}
              placeholder={byNoun(noun, say('Chat title'), say('Thread title'))}
              returnKeyType="done"
              onSubmitEditing={saveTitle}
            />
            {titleSourceNote(chat.titleSource) ? (
              <T size={font.caption} tone="text2">
                {say(titleSourceNote(chat.titleSource)!)}
              </T>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
              {chat.settings ? (
                <Button
                  kind="ghost"
                  icon={Sparkles}
                  title={pendingName ? byNoun(noun, say('Naming chat'), say('Naming thread')) : say('Suggest a name')}
                  disabled={viewOnly || pendingName || !online}
                  onPress={suggestName}
                />
              ) : null}
              <View style={{ flex: 1 }} />
              <Button kind="ghost" title={say('Cancel')} onPress={() => setRenaming(false)} />
              <Button
                title={say('Save')}
                disabled={viewOnly || pendingName || !title.trim() || title.trim() === chat.title}
                onPress={saveTitle}
              />
            </View>
          </View>
        ) : (
          <>
            {/* What the desktop's hover card says: where the thread stands, what lets it go on, and who started it. */}
            {about ? (
              <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
                {about}
              </T>
            ) : null}
            {runsBy(rows, (row) => row.group).map((run) => (
              <SheetGroup key={run[0]!.label} title={run[0]!.heading}>
                {run.map((row) => (
                  <SheetOption
                    key={row.label}
                    icon={row.icon}
                    title={row.label}
                    danger={row.danger}
                    disabled={!row.onPress}
                    onPress={row.onPress}
                  />
                ))}
              </SheetGroup>
            ))}
          </>
        )}
      </Sheet>
      <FollowThreadSheet
        chat={chat}
        open={following || follow}
        onClose={() => {
          setFollowing(false)
          if (follow) onClose()
        }}
      />
      <BulkModelSheet
        target={{ kind: 'chat', chat }}
        open={changingModel || changeModel}
        onClose={() => {
          setChangingModel(false)
          if (changeModel) onClose()
        }}
      />
    </>
  )
}

/** Long-press actions for a project, as on the desktop's project menu: new chat, rename, terminal, remove. */
export function ProjectActionsSheet({
  project,
  open,
  onClose,
}: {
  project: MobileProject
  open: boolean
  onClose: () => void
}) {
  const store = useStore()
  const scope = `${project.computerId}:${project.id}`
  const latest = useRef({ store, scope })
  latest.current = { store, scope }
  const viewOnly = store.computers?.find((host) => host.id === project.computerId)?.access === 'viewer'
  const writable = () =>
    latest.current.scope === scope &&
    latest.current.store.isOnline(project.computerId) &&
    latest.current.store.computers?.find((host) => host.id === project.computerId)?.access !== 'viewer'
  const t = useT()
  const router = useRouter()
  const [managingActions, setManagingActions] = useState(false)
  const [routing, setRouting] = useState(false)
  const [changingIcon, setChangingIcon] = useState(false)
  const bulk = useBulkThreadActions()
  // As on the desktop: the project's open threads, leaving pinned and done ones where they are. Undo is on the toast.
  const archivable = store.chats.filter(
    (chat) =>
      chat.computerId === project.computerId &&
      chat.projectId === project.id &&
      chat.status !== 'archived' &&
      chat.pinnedAt === null &&
      !chat.doneAt,
  )
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(project.name)
  useEffect(() => {
    if (open) {
      setManagingActions(false)
      setRouting(false)
      setChangingIcon(false)
      setRenaming(false)
      setName(project.name)
    }
  }, [open, project.name])
  const raw = project.id.slice(project.id.indexOf(':') + 1)
  const hostProjects = (store.projects ?? [])
    .filter((entry) => entry.computerId === project.computerId)
    .map((entry) => entry.id.slice(entry.id.indexOf(':') + 1))
  const identities = useHostIdentities(project.computerId)
  const identity = projectIdentity(identities, project.id)
  const run = async (fn: () => Promise<unknown>) => {
    if (!writable()) return
    onClose()
    try {
      await fn()
      await store.refresh(project.computerId)
    } catch (error) {
      Alert.alert(
        translate(store.language, 'Could not update project'),
        error instanceof Error ? error.message : String(error),
      )
    }
  }
  const later = (fn: () => void, hostAction = true) => {
    if (hostAction && !writable()) return
    onClose()
    afterDismissals(() => {
      if (!hostAction || writable()) fn()
    })
  }
  const say = (text: string) => translate(store.language, text)
  // Everyday actions first; setup and removal last.
  const items: {
    key: string
    icon: Icon
    label: string
    danger?: boolean
    viewer?: boolean
    /** Work in the project, edit it, set it up, remove it: each group is set apart by a divider. */
    group: 'work' | 'edit' | 'setup' | 'danger'
    onPress(): void
  }[] = [
    {
      key: 'new',
      group: 'work',
      icon: SquarePen,
      label: say('New thread'),
      viewer: true,
      onPress: () => later(() => router.push({ pathname: '/new', params: { project: project.id } }), false),
    },
    {
      key: 'files',
      group: 'work',
      icon: FolderSearch,
      label: say('Browse files'),
      onPress: () =>
        later(() =>
          router.push({ pathname: '/explorer', params: { computer: project.computerId, ctx: `project:${raw}` } }),
        ),
    },
    {
      key: 'terminal',
      group: 'work',
      icon: SquareTerminal,
      label: say('Open terminal'),
      onPress: () =>
        later(() =>
          router.push({ pathname: '/terminal', params: { computer: project.computerId, ctx: `project:${raw}` } }),
        ),
    },
    // The chip's picker: pin the project to another identity; its next thread uses that identity's accounts.
    ...(identity && identities
      ? identities.settings.identities
          .filter((entry) => entry.id !== identity.identityId)
          .map((entry) => ({
            key: `identity:${entry.id}`,
            group: 'edit' as const,
            icon: UsersRound,
            label: translate(store.language, 'Use {name} for this project', { name: entry.name }),
            onPress: () => {
              if (!writable()) return
              onClose()
              void store.invoke(project.computerId, 'identities.pin', raw, entry.id).catch(failed)
            },
          }))
      : []),
    {
      key: 'rename',
      group: 'edit',
      icon: Pencil,
      label: say('Rename'),
      onPress: () => {
        if (writable()) setRenaming(true)
      },
    },
    {
      key: 'icon',
      group: 'edit',
      icon: Image,
      label: say('Change icon…'),
      onPress: () => {
        if (writable()) setChangingIcon(true)
      },
    },
    // The host keeps one order for its projects, the one the desktop's list is dragged into, so a move here shows there.
    ...([-1, 1] as const).flatMap((by) => {
      const order = moveProject(hostProjects, raw, by)
      return order
        ? [
            {
              key: by < 0 ? 'move-up' : 'move-down',
              group: 'edit' as const,
              icon: by < 0 ? ArrowUp : ArrowDown,
              label: say(by < 0 ? 'Move up' : 'Move down'),
              onPress: () => void run(() => store.invoke(project.computerId, 'projects.reorder', order)),
            },
          ]
        : []
    }),
    {
      key: 'copy',
      group: 'edit',
      icon: Copy,
      label: say('Copy folder path'),
      viewer: true,
      onPress: () => {
        onClose()
        if (project.root) void copyText(project.root)
      },
    },
    {
      key: 'routing',
      group: 'setup',
      icon: Sparkles,
      label: say('Names for Choose for me…'),
      onPress: () => {
        if (writable()) setRouting(true)
      },
    },
    {
      key: 'actions',
      group: 'setup',
      icon: ListChecks,
      label: t.manageProjectActions,
      onPress: () => {
        if (writable()) setManagingActions(true)
      },
    },
    ...(archivable.length
      ? [
          {
            key: 'archive',
            group: 'danger' as const,
            icon: Archive,
            label: say('Archive threads'),
            onPress: () => {
              if (!writable()) return
              onClose()
              void bulk.archive(archivable)
            },
          },
        ]
      : []),
    {
      key: 'remove',
      group: 'danger',
      icon: Trash2,
      label: say('Remove project…'),
      danger: true,
      onPress: () => {
        if (!writable()) return
        onClose()
        Alert.alert(
          say('Remove project?'),
          `${project.name}\n\n${say(
            'Its threads, archived ones included, are deleted with their agent transcripts, and their running agents and commands stop. Folders, worktrees and branches on the host stay.',
          )}`,
          [
            { text: say('Cancel'), style: 'cancel' },
            {
              text: say('Remove'),
              style: 'destructive',
              onPress: () =>
                void run(() => store.invoke(project.computerId, 'projects.remove', raw, { deleteThreads: true })),
            },
          ],
        )
      },
    },
  ]
  if (changingIcon)
    return (
      <ProjectIconSheet
        key={`${project.computerId}:${raw}`}
        project={project}
        open={open}
        readOnly={viewOnly}
        onClose={onClose}
      />
    )
  if (routing)
    return <ProjectRoutingSettings key={`${project.computerId}:${raw}`} project={project} onClose={onClose} />
  if (managingActions)
    return (
      <ProjectCommandSettings
        key={`${project.computerId}:${raw}`}
        hostId={project.computerId}
        projectId={raw}
        projectName={project.name}
        open={open}
        onClose={onClose}
      />
    )
  return (
    <Sheet open={open} onClose={onClose} title={renaming ? say('Rename project') : project.name}>
      {viewOnly ? <T tone="text2">{VIEW_ONLY_WRITE_NOTICE[store.language]}</T> : null}
      {renaming ? (
        <View style={{ padding: space.l, gap: space.m }}>
          <TextField
            autoFocus
            editable={!viewOnly}
            value={name}
            onChangeText={setName}
            placeholder={say('Project name')}
            returnKeyType="done"
            onSubmitEditing={() =>
              name.trim() && void run(() => store.invoke(project.computerId, 'projects.rename', raw, name.trim()))
            }
          />
          <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
            <Button kind="ghost" title={say('Cancel')} onPress={() => setRenaming(false)} />
            <Button
              title={say('Save')}
              disabled={viewOnly || !name.trim() || name.trim() === project.name}
              onPress={() => void run(() => store.invoke(project.computerId, 'projects.rename', raw, name.trim()))}
            />
          </View>
        </View>
      ) : (
        runsBy(
          items.filter((item) => !viewOnly || item.viewer),
          (item) => item.group,
        ).map((run) => (
          <SheetGroup key={run[0]!.key}>
            {run.map((item) => (
              <SheetOption
                key={item.key}
                icon={item.icon}
                title={item.label}
                danger={item.danger}
                disabled={!item.onPress}
                onPress={item.onPress}
              />
            ))}
          </SheetGroup>
        ))
      )}
    </Sheet>
  )
}
