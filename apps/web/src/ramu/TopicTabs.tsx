import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TopicChannelBinding, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import {
  CheckCheck,
  FileText,
  Folder,
  FolderOpen,
  Info,
  Layers,
  Link,
  MessageSquarePlus,
  MessagesSquare,
  Pencil,
  RotateCcw,
  SmilePlus,
  Sparkles,
  X,
  type LucideIcon,
} from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { afterMenuCloses, Dialog, type MenuEntry } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { TOPIC_STALE_MS, topicLastActive, selectTopic, selectedTopic, useRamuTopics, useTopicFolders } from './topics'
import { arrangedTopics, arrangement, dropTopic } from './topicLayout'
import { showTopicDetails, type TopicSettingsChange, type TopicSettingsField } from './TopicSettings'
import { openTopicDraft } from './topicDraft'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { NO_PROJECT } from '@ramu/shared/types'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { useModelSets } from '../models/ModelSets'
import { modelOption } from '../models/modelOptions'
import { useAppSettings } from '../settings/AppSettings'
import { isChannelTopic, listLayout, type ListLayout } from '@ramu/shared/topicList'
import { MAIN_CHAT_LINK } from '@ramu/shared/chatLinks'
import { mainChatTitle } from '@ramu/shared/workThreads'
import { copyText } from '../ipc'
import { useClearChat } from './clearChat'

/** Calls on the topics of the host on screen, reading the list again after each change. */
export function useTopicCalls() {
  const host = useHost()
  const queries = useQueryClient()
  const { canWrite } = useHostWriteAccess()
  const ws = useWorkspace()
  const refresh = () => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topics') })
  const refreshFolders = () =>
    Promise.all([refresh(), queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topicFolders') })])
  /** Runs a folder change, telling the person when the host refuses it. */
  const folderCall = async (call: () => Promise<unknown>) => {
    if (!canWrite()) return
    try {
      await call()
    } catch (error) {
      notifyError(errorText(error), t('Folder'))
    } finally {
      await refreshFolders()
    }
  }
  return {
    host,
    canWrite,
    create: async (title: string, projectIds?: string[]) => {
      const topic = await host.invoke('ramuChat.topicCreate', { title, ...(projectIds ? { projectIds } : {}) })
      await refresh()
      selectTopic(host.id, topic.id)
      // A thread opened from Ramu's list would otherwise stay in front of the new topic's empty chat.
      ws.showRamu()
      return topic
    },
    /**
     * **+ New topic**: opens a draft of a topic, in `folderId` when given, with nothing made on the host yet. Its first
     * message makes the topic, names it and picks its emoji; leaving the draft before then leaves nothing behind.
     */
    createNew: (folderId: string | null = null) => {
      if (!canWrite()) return
      openTopicDraft(host.id, folderId)
      // A thread opened from Ramu's list would otherwise stay in front of the draft.
      ws.showRamu()
    },
    update: async (topicId: string, change: TopicSettingsChange) => {
      await host.invoke('ramuChat.topicUpdate', topicId, change)
      await refresh()
    },
    /**
     * Closes a topic. Only the topic on screen hands its place to the main chat; closing another leaves the open chat
     * where it is. Its row leaves at once, and Undo brings it back, open again if it was.
     */
    close: async (topicId: string) => {
      if (!canWrite()) return
      const key = ipcQueryKeyOn(host.id, 'ramuChat.topics')
      const before = queries.getQueryData<RamuTopic[]>(key)
      const title = before?.find((entry) => entry.id === topicId)?.title
      const wasOpen = selectedTopic(host.id) === topicId
      try {
        await host.invoke('ramuChat.topicClose', topicId)
      } catch (error) {
        notifyError(errorText(error), t('Close topic'))
        return
      }
      if (wasOpen) selectTopic(host.id, null)
      queries.setQueryData<RamuTopic[]>(key, (current) => current?.filter((entry) => entry.id !== topicId))
      void refresh()
      notify.add({
        timeout: TOAST_MS.info,
        title: title ? t('Closed {0}', { 0: title }) : t('Topic closed'),
        actionProps: {
          children: t('Undo'),
          onClick: () =>
            void host
              .invoke('ramuChat.topicReopen', topicId)
              .then(async () => {
                await refresh()
                if (wasOpen) selectTopic(host.id, topicId)
              })
              .catch((error: unknown) => notifyError(errorText(error), t('Undo'))),
        },
      })
    },
    createFolder: (title: string, topicIds: string[]) =>
      folderCall(() => host.invoke('ramuChat.folderCreate', title, topicIds)),
    renameFolder: (folderId: string, title: string) =>
      folderCall(() => host.invoke('ramuChat.folderRename', folderId, title)),
    deleteFolder: (folderId: string) => folderCall(() => host.invoke('ramuChat.folderDelete', folderId)),
    /** Saves a dragged layout, showing it at once; the host's answer then replaces it. */
    arrange: (layout: ListLayout) => {
      queries.setQueryData<RamuTopic[]>(ipcQueryKeyOn(host.id, 'ramuChat.topics'), (current) =>
        current ? arrangedTopics(current, layout) : current,
      )
      queries.setQueryData<TopicFolder[]>(ipcQueryKeyOn(host.id, 'ramuChat.topicFolders'), (current) =>
        current ? layout.folders.flatMap(({ id }) => current.filter((folder) => folder.id === id)) : current,
      )
      return folderCall(() => host.invoke('ramuChat.topicArrange', arrangement(layout)))
    },
    bind: async (binding: TopicChannelBinding, topicId: string | null) => {
      try {
        await host.invoke(
          'ramuChat.topicBind',
          { channelId: binding.channelId, conversationId: binding.conversationId, thread: binding.thread },
          topicId,
        )
        await refresh()
      } catch (error) {
        notifyError(errorText(error), t('Topic'))
      }
    },
  }
}

/** Names a new topic or folder, or renames one. */
export function TopicNameDialog({
  title,
  confirmLabel,
  name,
  onSave,
  onClose,
}: {
  title: string
  confirmLabel: string
  name: string
  onSave: (name: string) => Promise<unknown>
  onClose: () => void
}) {
  useLanguage()
  const [value, setValue] = useState(name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = value.trim()
  const save = async () => {
    if (!trimmed) return
    setBusy(true)
    setError(null)
    try {
      await onSave(trimmed)
      onClose()
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={title}
      confirmLabel={confirmLabel}
      confirmDisabled={!trimmed}
      busy={busy}
      error={error}
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <Input
        autoFocus
        value={value}
        maxLength={80}
        aria-label={t('Name')}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void save()
        }}
      />
    </Dialog>
  )
}

/** **Projects…**: the projects a topic is about, which set its context and the defaults of the threads it starts. */
function TopicProjectsDialog({ topic, onClose }: { topic: RamuTopic; onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const [chosen, setChosen] = useState(
    () => new Set(topic.projects.filter((project) => !project.host).map((project) => project.id)),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const others = topic.projects.filter((project) => project.host)
  const save = async () => {
    setBusy(true)
    try {
      await calls.update(topic.id, { projectIds: [...chosen] })
      onClose()
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('Projects of “{0}”', { 0: topic.title })}
      confirmLabel={t('Save')}
      busy={busy}
      error={error}
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <p className="m-0 text-caption text-muted-foreground">
        {t('They set what the topic knows and where its threads start. It can still work anywhere.')}
      </p>
      <div className="flex max-h-72 flex-col gap-1.5 overflow-auto">
        {ws.projects.map((project) => (
          <label key={project.id} className="flex items-center gap-2 text-control">
            <Checkbox
              checked={chosen.has(project.id)}
              onCheckedChange={(checked) =>
                setChosen((before) => {
                  const next = new Set(before)
                  if (checked === true) next.add(project.id)
                  else next.delete(project.id)
                  return next
                })
              }
            />
            {project.name}
          </label>
        ))}
        {others.map((project) => (
          <span key={`${project.host}:${project.name}`} className="text-caption text-muted-foreground">
            {t('{0} on {1}', { 0: project.name, 1: project.host ?? '' })}
          </span>
        ))}
      </div>
    </Dialog>
  )
}

/** A topic action's name after its line icon, as the title menu draws them. */
const withIcon = (Icon: LucideIcon, label: string) => (
  <>
    <Icon aria-hidden="true" />
    {label}
  </>
)

/**
 * The main chat's actions for its row's ⋯, right-click menu: rename it (the name it keeps on every device, as
 * chat_update sets it) or give it back its default name, mark it read, clear it, and copy a link that opens it.
 */
export function useMainChatMenu(chat: { taskId: string | null; name: string | null }): {
  items: MenuEntry[]
  dialogs: ReactNode
} {
  const host = useHost()
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const [renaming, setRenaming] = useState(false)
  const clearing = useClearChat()
  const rename = (name: string) => host.invoke('ramuChat.rename', name)
  const markRead = async (taskId: string) => {
    ws.markRead([taskId])
    const notices = await host.invoke('notices.list')
    await Promise.all(
      notices
        .filter((notice) => notice.taskId === taskId && notice.kind === 'done')
        .map((notice) => host.invoke('notices.dismiss', notice.id)),
    )
  }
  const failed = (error: unknown) => notifyError(errorText(error), t('Main chat'))
  const copy = {
    key: 'copy-link',
    label: withIcon(Link, t('Copy link')),
    onSelect: () =>
      void copyText(MAIN_CHAT_LINK).catch((error: unknown) => notifyError(errorText(error), t('Copy link'))),
  }
  const taskId = chat.taskId
  const items: MenuEntry[] = viewOnly
    ? [copy]
    : [
        {
          key: 'rename',
          label: withIcon(Pencil, t('Rename…')),
          onSelect: () => afterMenuCloses(() => setRenaming(true)),
        },
        ...(chat.name
          ? [
              {
                key: 'reset-name',
                label: withIcon(RotateCcw, t('Reset name to “{0}”', { 0: t('Main chat') })),
                onSelect: () => void rename('').catch(failed),
              },
            ]
          : []),
        // Before its first open the chat has no task yet, so nothing in it can be unread.
        ...(taskId
          ? [
              {
                key: 'mark-read',
                label: withIcon(CheckCheck, t('Mark read')),
                onSelect: () => void markRead(taskId).catch(failed),
              },
              {
                key: 'clear',
                label: withIcon(MessageSquarePlus, t('Clear…')),
                onSelect: () => afterMenuCloses(() => clearing.ask({ taskId })),
              },
            ]
          : []),
        copy,
      ]
  const dialogs = (
    <>
      {renaming && (
        <TopicNameDialog
          title={t('Rename main chat')}
          confirmLabel={t('Rename')}
          name={chat.name ?? t('Main chat')}
          onSave={rename}
          onClose={() => setRenaming(false)}
        />
      )}
      {clearing.dialog}
    </>
  )
  return { items, dialogs }
}

/**
 * A topic's actions, one list for its row's ⋯ and right-click menu in Ramu's list and for the title menu over its chat:
 * its details (name, icon, instructions), its default project and model, then its projects, its folder, where
 * its chat-app groups go, clearing its chat, and closing it. `dialogs` holds the dialog one of them opened.
 */
export function useTopicMenu(topic: RamuTopic): { items: MenuEntry[]; dialogs: ReactNode } {
  const host = useHost()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const { viewOnly } = useHostWriteAccess()
  const connected = host.status !== 'offline'
  const topics = useRamuTopics(host.id, connected).data ?? []
  const folders = useTopicFolders(host.id, connected).data ?? []
  const { catalogs } = useModelSets()
  const { visibleModels } = useAppSettings().preferences
  const [dialog, setDialog] = useState<'projects' | 'folder' | null>(null)
  const clearing = useClearChat()
  /** Opens the topic over Ramu's chat with its details on `focus`. */
  const details = (focus: TopicSettingsField) =>
    afterMenuCloses(() => {
      selectTopic(host.id, topic.id)
      ws.showRamu()
      showTopicDetails(topic.id, focus)
    })
  const update = (change: TopicSettingsChange) =>
    void calls.update(topic.id, change).catch((error: unknown) => notifyError(errorText(error), t('Topic')))
  const local = topic.projects.filter((project) => !project.host).map((project) => project.id)
  const projects = ws.projects.filter((project) => project.id !== NO_PROJECT)
  const model = topic.model ?? null
  const models = catalogs
    .flatMap((catalog) => catalog.models)
    .filter(
      (entry) =>
        (!entry.isLegacy && isModelListed(visibleModels, entry)) ||
        (model?.provider === entry.provider && model.model === entry.id),
    )
  const moveTo = (folderId: string | null) => {
    const next = dropTopic(
      listLayout(topics, folders),
      topic.id,
      folderId ? { kind: 'folder', id: folderId } : { kind: 'top' },
      () => isChannelTopic(topic),
    )
    if (next) void calls.arrange(next)
  }
  const groups = topic.channels.filter((binding) => !binding.thread)
  const items: MenuEntry[] = viewOnly
    ? []
    : [
        { key: 'details', label: withIcon(Info, t('Topic details…')), onSelect: () => details('title') },
        { key: 'rename', label: withIcon(Pencil, t('Rename…')), onSelect: () => details('title') },
        { key: 'icon', label: withIcon(SmilePlus, t('Change icon…')), onSelect: () => details('icon') },
        { key: 'instructions', label: withIcon(FileText, t('Instructions…')), onSelect: () => details('instructions') },
        { key: 'sep:settings', separator: true },
        ...(projects.length
          ? [
              {
                key: 'default-project',
                label: withIcon(Folder, t('Default project')),
                submenu: projects.map((project) => ({
                  key: project.id,
                  label: project.name,
                  selected: local[0] === project.id,
                  onSelect: () => update({ projectIds: [project.id, ...local.filter((id) => id !== project.id)] }),
                })),
              },
            ]
          : []),
        {
          key: 'model',
          label: withIcon(Sparkles, t('Model')),
          submenu: [
            { key: 'default', label: t('Default model'), selected: !model, onSelect: () => update({ model: null }) },
            ...models.map((entry) => ({
              key: `${entry.provider}:${entry.id}`,
              label: modelOption(entry, entry.id).label,
              selected: model?.provider === entry.provider && model.model === entry.id,
              onSelect: () => update({ model: { provider: entry.provider, model: entry.id } }),
            })),
          ],
        },
        {
          key: 'projects',
          label: withIcon(Layers, t('Projects…')),
          onSelect: () => afterMenuCloses(() => setDialog('projects')),
        },
        ...(isChannelTopic(topic)
          ? []
          : [
              {
                key: 'folder',
                label: withIcon(FolderOpen, t('Move to folder')),
                submenu: [
                  ...folders
                    .filter((folder) => folder.id !== topic.folderId)
                    .map((folder) => ({ key: folder.id, label: folder.title, onSelect: () => moveTo(folder.id) })),
                  ...(topic.folderId ? [{ key: 'out', label: t('Out of folder'), onSelect: () => moveTo(null) }] : []),
                  {
                    key: 'new',
                    label: t('New folder…'),
                    onSelect: () => afterMenuCloses(() => setDialog('folder')),
                  },
                ],
              },
            ]),
        ...groups.flatMap((binding): MenuEntry[] => [
          { key: `sep:${binding.conversationId}`, separator: true },
          {
            key: `send:${binding.conversationId}`,
            label: withIcon(MessagesSquare, t('Send {0} to…', { 0: binding.name })),
            submenu: [
              ...topics
                .filter((other) => other.id !== topic.id)
                .map((other) => ({
                  key: other.id,
                  label: other.title,
                  onSelect: () => void calls.bind(binding, other.id),
                })),
              {
                key: 'main',
                label: mainChatTitle(ws.tasks) ?? t('Main chat'),
                onSelect: () => void calls.bind(binding, null),
              },
            ],
          },
        ]),
        { key: 'sep:close', separator: true },
        {
          key: 'clear',
          label: withIcon(MessageSquarePlus, t('Clear…')),
          onSelect: () => afterMenuCloses(() => clearing.ask({ taskId: topic.taskId })),
        },
        {
          key: 'close',
          label: withIcon(X, t('Close topic')),
          danger: true,
          onSelect: () => void calls.close(topic.id),
        },
      ]
  const dialogs = (
    <>
      {dialog === 'projects' && <TopicProjectsDialog topic={topic} onClose={() => setDialog(null)} />}
      {dialog === 'folder' && (
        <TopicNameDialog
          title={t('New folder')}
          confirmLabel={t('Create folder')}
          name=""
          onSave={(title) => calls.createFolder(title, [topic.id])}
          onClose={() => setDialog(null)}
        />
      )}
      {clearing.dialog}
    </>
  )
  return { items, dialogs }
}

/** A quiet line in a topic untouched for a week, offering to close it. A chat-app group's topic is never offered: a
 * quiet group is normal, and its next message would only start the topic again. */
export function StaleTopicNote({ topic, now = Date.now() }: { topic: RamuTopic; now?: number }) {
  useLanguage()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const [kept, setKept] = useState(false)
  if (kept || isChannelTopic(topic) || now - topicLastActive(topic, (taskId) => ws.task(taskId)) < TOPIC_STALE_MS)
    return null
  return (
    <div
      role="status"
      className="mx-auto flex w-full max-w-[calc(var(--chat-column-width)_+_2rem)] flex-none items-center gap-2 px-4 pt-3 text-caption text-muted-foreground"
    >
      <span className="min-w-0 flex-1">{t('Nothing has happened here for a week. Close this topic?')}</span>
      <Button variant="ghost" size="xs" onClick={() => void calls.close(topic.id)}>
        {t('Close topic')}
      </Button>
      <Button variant="ghost" size="xs" onClick={() => setKept(true)}>
        {t('Keep')}
      </Button>
    </div>
  )
}

/** **Start a topic for this project** in a project's menu: a topic with that one project, opened on Ramu's page. */
export function useTopicForProject() {
  // No query cache here: the sidebar has none of its own, and Ramu's tabs refetch on the host's workspace change.
  const host = useHost()
  const { canWrite } = useHostWriteAccess()
  const ws = useWorkspace()
  return (projectId: string, name: string) => {
    if (!canWrite()) return
    void host
      .invoke('ramuChat.topicCreate', { title: name, projectIds: [projectId] })
      .then((topic) => {
        selectTopic(host.id, topic.id)
        ws.showRamu()
      })
      .catch((error) => notifyError(errorText(error), t('Start a topic for this project')))
  }
}
