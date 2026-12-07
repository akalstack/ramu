import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TopicChannelBinding, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog, type MenuEntry } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { TOPIC_STALE_MS, topicLastActive, selectTopic } from './topics'
import { arrangedTopics, arrangement } from './topicLayout'
import { isChannelTopic, type ListLayout } from '@ramu/shared/topicList'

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
    update: async (topicId: string, change: { title?: string; projectIds?: string[] }) => {
      await host.invoke('ramuChat.topicUpdate', topicId, change)
      await refresh()
    },
    close: async (topicId: string) => {
      if (!canWrite()) return
      try {
        await host.invoke('ramuChat.topicClose', topicId)
        selectTopic(host.id, null)
        await refresh()
      } catch (error) {
        notifyError(errorText(error), t('Close topic'))
      }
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

/**
 * A topic's actions, for its row in Ramu's list: renaming, its projects, where its chat-app groups go, and closing it.
 * `dialogs` holds the rename or projects dialog while one is open.
 */
export function useTopicMenu(
  topic: RamuTopic,
  topics: RamuTopic[],
  /** The list's folders and how to move a topic between them; absent where the topic has no place in a list. */
  folders?: { list: TopicFolder[]; move: (folderId: string | null) => void },
): { items: MenuEntry[]; dialogs: ReactNode } {
  const calls = useTopicCalls()
  const { viewOnly } = useHostWriteAccess()
  const [dialog, setDialog] = useState<'rename' | 'projects' | 'folder' | null>(null)
  const folderItems: MenuEntry[] = folders
    ? [
        {
          key: 'folder',
          label: t('Move to folder'),
          submenu: [
            ...folders.list
              .filter((folder) => folder.id !== topic.folderId)
              .map((folder) => ({ key: folder.id, label: folder.title, onSelect: () => folders.move(folder.id) })),
            ...(topic.folderId ? [{ key: 'out', label: t('Out of folder'), onSelect: () => folders.move(null) }] : []),
            { key: 'new', label: t('New folder…'), onSelect: () => setDialog('folder') },
          ],
        },
      ]
    : []
  const groups = topic.channels.filter((binding) => !binding.thread)
  const items: MenuEntry[] = viewOnly
    ? []
    : [
        { key: 'rename', label: t('Rename…'), onSelect: () => setDialog('rename') },
        { key: 'projects', label: t('Projects…'), onSelect: () => setDialog('projects') },
        ...folderItems,
        ...groups.flatMap((binding): MenuEntry[] => [
          { key: `sep:${binding.conversationId}`, separator: true },
          {
            key: `send:${binding.conversationId}`,
            label: t('Send {0} to…', { 0: binding.name }),
            submenu: [
              ...topics
                .filter((other) => other.id !== topic.id)
                .map((other) => ({
                  key: other.id,
                  label: other.title,
                  onSelect: () => void calls.bind(binding, other.id),
                })),
              { key: 'main', label: t('Main chat'), onSelect: () => void calls.bind(binding, null) },
            ],
          },
        ]),
        { key: 'sep:close', separator: true },
        { key: 'close', label: t('Close topic'), onSelect: () => void calls.close(topic.id) },
      ]
  const dialogs = (
    <>
      {dialog === 'rename' && (
        <TopicNameDialog
          title={t('Rename topic')}
          confirmLabel={t('Rename')}
          name={topic.title}
          onSave={(title) => calls.update(topic.id, { title })}
          onClose={() => setDialog(null)}
        />
      )}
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
    </>
  )
  return { items, dialogs }
}

/** **New topic**: names a topic of Ramu's chat on the host of the `HostProvider` above and opens it. */
export function NewTopicDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: () => void }) {
  useLanguage()
  const calls = useTopicCalls()
  return (
    <TopicNameDialog
      title={t('New topic')}
      confirmLabel={t('Start topic')}
      name=""
      onSave={async (title) => {
        await calls.create(title)
        onCreated?.()
      }}
      onClose={onClose}
    />
  )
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
