import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { NO_PROJECT, TOPIC_ICON_MAX, TOPIC_INSTRUCTIONS_MAX, type RamuTopic, type TopicModel } from '@ramu/shared/types'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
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

/**
 * The topic whose details are open, and the field they opened on (none when ⌘\ opened them, so focus stays in the
 * message box). One at a time, kept while the app runs.
 */
let shown: { topicId: string; focus: TopicSettingsField | null } | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function showTopicDetails(topicId: string | null, focus: TopicSettingsField | null = 'title') {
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
 * The open topic's details beside its chat, as a thread's inspector sits beside it (⌘\): its emoji and name, what it
 * is about, the defaults its threads start with and its projects. Each change saves as it is made, with Undo; there is
 * nothing to confirm. Nothing shows while the topic's details are closed.
 */
export function TopicInspector({ topic }: { topic: RamuTopic }) {
  useLanguage()
  const details = useTopicDetails()
  if (details?.topicId !== topic.id) return null
  return <TopicDetails key={topic.id} topic={topic} focus={details.focus} onClose={() => showTopicDetails(null)} />
}

function TopicDetails({
  topic,
  focus,
  onClose,
}: {
  topic: RamuTopic
  focus: TopicSettingsField | null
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
  const instructionsRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setTitle(topic.title), [topic.title])
  useEffect(() => setInstructions(topic.instructions ?? ''), [topic.instructions])
  // A topic + just made opens its chat, whose message box takes focus as it mounts; the field takes it back after.
  useEffect(() => {
    if (focus !== 'title' && focus !== 'instructions') return
    const timer = setTimeout(() => {
      if (focus === 'title') nameRef.current?.select()
      else instructionsRef.current?.focus()
    }, 120)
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
  const elsewhere = topic.projects.filter((project) => project.host)
  const projects = ws.projects.filter((project) => project.id !== NO_PROJECT)
  const model = topic.model ?? null
  const linked = topic.channels.filter((binding) => !binding.thread)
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
  /** Adds or removes one project, keeping the default first unless it is the one removed. */
  const toggleProject = (id: string, on: boolean) => {
    const next = on ? [...local, id] : local.filter((entry) => entry !== id)
    void save({ projectIds: next }, { projectIds: local })
  }

  const block = 'flex flex-col gap-2 px-4 py-3'
  const heading = 'm-0 flex items-center gap-2 text-caption font-medium text-muted-foreground'
  const label = 'text-caption text-muted-foreground'
  return (
    <aside
      className="topic-inspector flex w-[300px] min-w-0 flex-none flex-col overflow-y-auto border-l border-(--line) text-control"
      aria-label={t('Topic details')}
      onKeyDown={(event) => {
        // Menus and pickers opened from here draw in a portal; their Escape only closes them.
        if (event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node))
          onClose()
      }}
    >
      <div className="flex items-center gap-2.5 border-b border-(--line) px-4 py-3">
        <EmojiPicker
          value={topic.icon ?? null}
          fallback={<TopicMark topic={topic} size={18} />}
          label={t('Topic icon')}
          max={TOPIC_ICON_MAX}
          defaultOpen={focus === 'icon'}
          className="size-9 rounded-[10px] text-[20px]"
          onChange={(icon) => void save({ icon }, { icon: topic.icon ?? null })}
          onRemove={() => void save({ icon: null }, { icon: topic.icon ?? null })}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Input
            ref={nameRef}
            value={title}
            maxLength={80}
            aria-label={t('Name')}
            className="-ml-1.5 h-7 min-w-0 border-transparent bg-transparent! px-1.5 text-body font-semibold hover:border-edge focus-visible:border-ring"
            onChange={(event) => setTitle(event.target.value)}
            onBlur={saveTitle}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                event.preventDefault()
                setTitle(topic.title)
              }
            }}
          />
          <span className="flex items-center gap-1 text-caption text-muted-foreground">
            {t('Saves as you go')} · <kbd>esc</kbd> {t('closes')}
          </span>
        </div>
      </div>

      <section className={block}>
        <h3 className={heading}>{t('About')}</h3>
        <Textarea
          ref={instructionsRef}
          value={instructions}
          maxLength={TOPIC_INSTRUCTIONS_MAX}
          aria-label={t('Instructions')}
          className="max-h-60 min-h-28 border-transparent bg-transparent! text-control shadow-[inset_0_0_0_1px_var(--line-2)]"
          placeholder={t(
            'What this topic is about and how to work on it, such as: The phone release. Work in the ramu project, keep changes small and ask before you push.',
          )}
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={saveInstructions}
        />
      </section>

      <section className={block}>
        <h3 className={heading}>{t('Defaults')}</h3>
        <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5">
          {projects.length > 0 && (
            <>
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
            </>
          )}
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
          <span className="-mt-1 text-caption text-muted-foreground">
            {t('Default model, the one Main chat runs on')}
          </span>
          {!isChannelTopic(topic) && (
            <>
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
            </>
          )}
        </div>
      </section>

      {(projects.length > 0 || elsewhere.length > 0) && (
        <section className={block}>
          <h3 className={heading}>
            <span className="flex-1">{t('Projects')}</span>
            <span className="font-normal">{t('They set what the topic knows')}</span>
          </h3>
          <div className="flex flex-col gap-1">
            {projects.map((project) => (
              <label key={project.id} className="flex h-7 min-w-0 items-center gap-2">
                <Checkbox
                  checked={local.includes(project.id)}
                  onCheckedChange={(checked) => toggleProject(project.id, checked === true)}
                />
                <span className="min-w-0 truncate">{project.name}</span>
              </label>
            ))}
            {elsewhere.map((project) => (
              <span key={`${project.host}:${project.name}`} className="flex h-7 min-w-0 items-center gap-2 pl-6">
                <span className="min-w-0 truncate">{project.name}</span>
                <span className="text-muted-foreground">{t('on {0}', { 0: project.host ?? '' })}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="mt-auto flex items-center gap-2 border-t border-(--line) px-4 py-3">
        <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
          {linked.length > 0 && t('{0} is linked here', { 0: linked.map((binding) => binding.name).join(', ') })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="text-bad hover:text-bad"
          onClick={() => {
            onClose()
            void calls.close(topic.id)
          }}
        >
          {t('Close topic')}
        </Button>
      </div>
    </aside>
  )
}
