import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TopicChannelBinding, RamuTopic } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { Archive, Ellipsis, Target } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { TOPIC_STALE_MS, topicLastActive, selectTopic } from './topics'
import { topicTitleFrom } from './TopicTabsList'

/** Calls on the topics of the host on screen, reading the list again after each change. */
function useTopicCalls() {
  const host = useHost()
  const queries = useQueryClient()
  const { canWrite } = useHostWriteAccess()
  const refresh = () => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topics') })
  return {
    host,
    canWrite,
    create: async (title: string, projectIds?: string[]) => {
      const topic = await host.invoke('ramuChat.topicCreate', { title, ...(projectIds ? { projectIds } : {}) })
      await refresh()
      selectTopic(host.id, topic.id)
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

/** Names a new topic, or renames one. */
function TopicNameDialog({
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

/** A topic tab's actions in the page header: **Close topic**, and a menu with renaming, projects and its groups. */
export function TopicActions({ topic, topics }: { topic: RamuTopic; topics: RamuTopic[] }) {
  useLanguage()
  const calls = useTopicCalls()
  const { viewOnly } = useHostWriteAccess()
  const [dialog, setDialog] = useState<'rename' | 'projects' | null>(null)
  const groups = topic.channels.filter((binding) => !binding.thread)
  const items: MenuEntry[] = [
    { key: 'rename', label: t('Rename…'), onSelect: () => setDialog('rename') },
    { key: 'projects', label: t('Projects…'), onSelect: () => setDialog('projects') },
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
  if (viewOnly) return null
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-foreground"
        title={t('Archive this topic; its threads keep running and the main chat gets a summary.')}
        onClick={() => void calls.close(topic.id)}
      >
        <Archive data-icon="inline-start" />
        {t('Close topic')}
      </Button>
      <Menu label={t('Topic options')} icon={<Ellipsis size={14} />} items={items} />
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
    </>
  )
}

/** A quiet line in a topic untouched for a week, offering to close it. */
export function StaleTopicNote({ topic, now = Date.now() }: { topic: RamuTopic; now?: number }) {
  useLanguage()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const [kept, setKept] = useState(false)
  if (kept || now - topicLastActive(topic, (taskId) => ws.task(taskId)) < TOPIC_STALE_MS) return null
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

/** **New topic** under a message in Ramu's main chat: a topic on its subject, opened at once. */
export function TopicMessageButton({ taskId, text }: { taskId?: string; text: string }) {
  useLanguage()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const [open, setOpen] = useState(false)
  const chat = taskId ? ws.task(taskId) : undefined
  if (chat?.kind !== 'ramu-chat' || chat.topic || !text.trim()) return null
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground hover:text-foreground"
        aria-label={t('New topic')}
        title={t('Start a topic on this')}
        onClick={() => calls.canWrite() && setOpen(true)}
      >
        <Target size={14} />
      </Button>
      {open && (
        <TopicNameDialog
          title={t('New topic')}
          confirmLabel={t('Start topic')}
          name={topicTitleFrom(text)}
          onSave={(title) => calls.create(title)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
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
