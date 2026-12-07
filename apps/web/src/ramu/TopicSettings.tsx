import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { NO_PROJECT, TOPIC_ICON_MAX, TOPIC_INSTRUCTIONS_MAX, type RamuTopic, type TopicModel } from '@ramu/shared/types'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { Button } from '@/components/desktop-button'
import { EmojiPicker } from '@/components/emoji-picker'
import { Input } from '@/components/desktop-input'
import { Textarea } from '@/components/ui/textarea'
import { notify } from '@/components/app-toaster'
import { Hash, MessagesSquare, Target } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dropdown } from '../Menu'
import { ModelChoice } from '../settings/ModelChoice'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { dropTopic } from './topicLayout'
import { useRamuTopics, useTopicFolders } from './topics'
import { useTopicCalls } from './TopicTabs'

const NONE = ''

/** What a change to a topic sends, as `ramuChat.topicUpdate` takes it. */
export type TopicSettingsChange = {
  title?: string
  projectIds?: string[]
  instructions?: string
  icon?: string | null
  model?: TopicModel | null
}

/** A field of Topic details a menu action opens it on. */
export type TopicSettingsField = 'title' | 'icon' | 'instructions'

/** The topic whose details are open, and the field they opened on. One at a time, kept while the app runs. */
let shown: { topicId: string; focus: TopicSettingsField } | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function showTopicDetails(topicId: string | null, focus: TopicSettingsField = 'title') {
  shown = topicId ? { topicId, focus } : null
  for (const listener of listeners) listener()
}

export const useTopicDetails = () => useSyncExternalStore(subscribe, () => shown)

/** The fallback mark of a topic with no emoji: # for a topic, a speech bubble for a chat-app group's. */
export function TopicMark({ topic, size = 15 }: { topic: RamuTopic; size?: number }) {
  return isChannelTopic(topic) ? (
    <MessagesSquare size={size} className="text-muted-foreground" />
  ) : (
    <Hash size={size} className="text-muted-foreground" />
  )
}

/**
 * A topic's mark: its emoji, or # without one. While the topic works toward a goal a small badge sits on its corner;
 * the goal never takes the emoji's place.
 */
export function TopicIcon({ goal, children }: { goal: boolean; children: ReactNode }) {
  return (
    <span className="relative flex size-full items-center justify-center">
      {children}
      {goal && (
        <span
          className="absolute -right-1 -bottom-1 flex size-2.5 items-center justify-center rounded-full bg-(--window) text-brand [&_svg]:size-2!"
          title={t('Working toward goal')}
        >
          <Target aria-label={t('Goal')} />
        </span>
      )}
    </span>
  )
}

/**
 * A topic's details: its emoji and name, what it is about, and the defaults its threads start with. Each change saves
 * as it is made, with Undo; there is nothing to confirm.
 */
export function TopicDetails({
  topic,
  focus,
  onClose,
}: {
  topic: RamuTopic
  focus: TopicSettingsField
  onClose: () => void
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const calls = useTopicCalls()
  const connected = host.status !== 'offline'
  const topics = useRamuTopics(host.id, connected).data ?? []
  const folders = useTopicFolders(host.id, connected).data ?? []
  const [title, setTitle] = useState(topic.title)
  const [instructions, setInstructions] = useState(topic.instructions ?? '')
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => setTitle(topic.title), [topic.title])
  useEffect(() => setInstructions(topic.instructions ?? ''), [topic.instructions])
  // A topic + just made opens its chat, whose message box takes focus as it mounts; the name takes it back after.
  useEffect(() => {
    if (focus !== 'title') return
    const timer = setTimeout(() => nameRef.current?.select(), 120)
    return () => clearTimeout(timer)
  }, [focus])

  /** Saves `change`, offering Undo with what it replaced. */
  const save = async (change: TopicSettingsChange, undo: TopicSettingsChange) => {
    if (!calls.canWrite()) return
    try {
      await calls.update(topic.id, change)
    } catch (error) {
      notifyError(errorText(error), t('Topic details'))
      return
    }
    notify.add({
      timeout: TOAST_MS.info,
      title: t('Updated {0}', { 0: change.title ?? topic.title }),
      actionProps: {
        children: t('Undo'),
        onClick: () =>
          void calls.update(topic.id, undo).catch((error: unknown) => notifyError(errorText(error), t('Undo'))),
      },
    })
  }
  const saveTitle = () => {
    const next = title.trim()
    if (!next) return setTitle(topic.title)
    if (next !== topic.title) void save({ title: next }, { title: topic.title })
  }
  const saveInstructions = () => {
    const next = instructions.trim()
    if (next !== (topic.instructions ?? ''))
      void save({ instructions: next }, { instructions: topic.instructions ?? '' })
  }

  const local = topic.projects.filter((project) => !project.host).map((project) => project.id)
  const projects = ws.projects.filter((project) => project.id !== NO_PROJECT)
  const model = topic.model ?? null
  const moveTo = (folderId: string) => {
    const before = listLayout(topics, folders)
    const next = dropTopic(before, topic.id, folderId ? { kind: 'folder', id: folderId } : { kind: 'top' }, () =>
      isChannelTopic(topic),
    )
    if (!next) return
    void calls.arrange(next).then(() =>
      notify.add({
        timeout: TOAST_MS.info,
        title: t('Updated {0}', { 0: topic.title }),
        actionProps: { children: t('Undo'), onClick: () => void calls.arrange(before) },
      }),
    )
  }

  const row = 'grid grid-cols-[112px_minmax(0,1fr)] items-start gap-x-3 gap-y-1'
  const label = 'pt-[7px] text-caption text-muted-foreground'
  const heading = 'm-0 text-caption font-medium text-muted-foreground'
  return (
    <div
      className="flex flex-col gap-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <div className="flex items-center gap-2">
        <EmojiPicker
          value={topic.icon ?? null}
          fallback={<TopicMark topic={topic} />}
          label={t('Topic icon')}
          max={TOPIC_ICON_MAX}
          onChange={(icon) => void save({ icon }, { icon: topic.icon ?? null })}
          onRemove={() => void save({ icon: null }, { icon: topic.icon ?? null })}
        />
        <Input
          ref={nameRef}
          autoFocus={focus === 'title'}
          value={title}
          maxLength={80}
          aria-label={t('Name')}
          className="h-8 min-w-0 flex-1 border-transparent bg-transparent text-body font-medium hover:border-edge focus-visible:border-ring"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={saveTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              event.stopPropagation()
              setTitle(topic.title)
            }
          }}
        />
      </div>

      <section className="flex flex-col gap-1.5">
        <h3 className={heading}>{t('About')}</h3>
        <Textarea
          autoFocus={focus === 'instructions'}
          value={instructions}
          maxLength={TOPIC_INSTRUCTIONS_MAX}
          aria-label={t('Instructions')}
          className="max-h-60 min-h-16 text-control"
          placeholder={t(
            'What this topic is about and how to work on it, such as: The phone release. Work in the ramu project, keep changes small and ask before you push.',
          )}
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={saveInstructions}
        />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className={heading}>{t('Defaults')}</h3>
        {projects.length > 0 && (
          <div className={row}>
            <span className={label}>{t('Default project')}</span>
            <Dropdown
              label={t('Default project')}
              className="w-full"
              value={local[0] ?? NONE}
              options={[
                ...(local[0] ? [] : [{ value: NONE, label: t('No project') }]),
                ...projects.map((project) => ({ value: project.id, label: project.name })),
              ]}
              onChange={(id) =>
                id &&
                id !== local[0] &&
                void save({ projectIds: [id, ...local.filter((entry) => entry !== id)] }, { projectIds: local })
              }
            />
          </div>
        )}
        <div className={row}>
          <span className={label}>{t('Model')}</span>
          <ModelChoice
            label={t('Model')}
            fullWidth
            withoutThread
            value={model ? { ...model, effort: null } : { use: 'default' }}
            onChange={(value) => {
              const next = value && !('use' in value) ? { provider: value.provider, model: value.model } : null
              if (next?.provider !== model?.provider || next?.model !== model?.model)
                void save({ model: next }, { model })
            }}
          />
          <span />
          <span className="text-caption text-muted-foreground">{t('Default model, the one Main chat runs on')}</span>
        </div>
        {!isChannelTopic(topic) && (
          <div className={row}>
            <span className={label}>{t('Folder')}</span>
            <Dropdown
              label={t('Folder')}
              className="w-full"
              value={topic.folderId ?? NONE}
              options={[
                { value: NONE, label: t('No folder') },
                ...folders.map((folder) => ({ value: folder.id, label: folder.title })),
              ]}
              onChange={(id) => id !== (topic.folderId ?? NONE) && moveTo(id)}
            />
          </div>
        )}
      </section>

      <div className="flex border-t border-(--line) pt-3">
        <Button
          variant="ghost"
          size="sm"
          className="text-bad"
          onClick={() => {
            onClose()
            void calls.close(topic.id)
          }}
        >
          {t('Close topic')}
        </Button>
      </div>
    </div>
  )
}
