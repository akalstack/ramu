import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import {
  NO_PROJECT,
  TOPIC_ICON_MAX,
  TOPIC_INSTRUCTIONS_MAX,
  type RamuTopic,
  type TopicFolder,
  type TopicModel,
} from '@ramu/shared/types'
import { modelStepLabel } from '@ramu/shared/providers/providers'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { isChannelTopic, listLayout, topicMovedTo } from '@ramu/shared/topicList'
import { nextTopicName } from '@ramu/shared/topicEmoji'
import { Archive, Cpu, Folder, FolderInput, Hash } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import {
  topicSettingsChange,
  topicSettingsForm,
  topicUndoChange,
  type TopicSettingsChange,
  type TopicSettingsForm,
} from '../runtime/ramuTopics'
import { font, radius, space, useTheme } from '../theme'
import { EmojiGrid } from './EmojiGrid'
import { SheetGroup, SheetOption, useSheetInputStyle } from './SheetOptions'
import { Sheet, T, tap } from './ui'

const TITLE_MAX = 80

type Store = ReturnType<typeof useStore>
const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/**
 * **+ New topic** on the phone, as on the desktop: starts a topic named "New topic" at once and returns it, for its
 * chat to open with its details on the name. Its first message names it and picks its emoji unless the person does.
 */
export async function createTopic(store: Store, computerId: string): Promise<RamuTopic | null> {
  try {
    const open = await store.invoke(computerId, 'ramuChat.topics')
    return await store.invoke(computerId, 'ramuChat.topicCreate', {
      title: nextTopicName(open.map((topic) => topic.title)),
    })
  } catch (cause) {
    showError(reason(cause))
    return null
  }
}

/** Closes a topic at once, with Undo; its threads keep running and the main chat gets a summary. */
export function closeTopic(store: Store, say: ReturnType<typeof useSay>, computerId: string, after: () => void) {
  return (topic: RamuTopic) => {
    tap()
    void store
      .invoke(computerId, 'ramuChat.topicClose', topic.id)
      .then(() => {
        after()
        showToast(say('Closed {0}', { 0: topic.title }), {
          label: 'undo',
          run: () =>
            void store.invoke(computerId, 'ramuChat.topicReopen', topic.id).catch((cause) => showError(reason(cause))),
        })
      })
      .catch((cause: unknown) => showError(reason(cause)))
  }
}

type Panel = 'main' | 'icon' | 'project' | 'model' | 'folder'

/**
 * A topic's details, as the desktop's: its emoji and name, what it is about, the defaults its threads start with, and
 * Close topic. Each change saves as it is made, with Undo; there is nothing to confirm.
 */
export function TopicSettingsSheet({
  topic,
  computerId,
  focusName = false,
  onClose,
  onSaved,
  onCloseTopic,
}: {
  /** null keeps the sheet closed. */
  topic: RamuTopic | null
  computerId: string
  /** Opens with the name ready to type, for a topic + just made. */
  focusName?: boolean
  onClose: () => void
  onSaved: () => void
  onCloseTopic: (topic: RamuTopic) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const inputStyle = useSheetInputStyle()
  const longStyle = useSheetInputStyle(true)
  const [form, setForm] = useState<TopicSettingsForm | null>(null)
  const [panel, setPanel] = useState<Panel>('main')
  const [folders, setFolders] = useState<TopicFolder[]>([])
  const [topics, setTopics] = useState<RamuTopic[]>([])
  const topicKey = topic?.id ?? null
  // The sheet starts from the topic as it was when opened; the host's refresh doesn't overwrite what is being typed.
  useEffect(() => {
    setForm(topic ? topicSettingsForm(topic) : null)
    setPanel('main')
    if (!topic) return
    void store
      .invoke(computerId, 'ramuChat.topicFolders')
      .then(setFolders)
      .catch(() => {})
    void store
      .invoke(computerId, 'ramuChat.topics')
      .then(setTopics)
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicKey])

  const projects = store.projects.filter((project) => project.computerId === computerId && project.id !== NO_PROJECT)
  const catalogs = store.catalogs[computerId] ?? []
  const visible = store.appPreferences[computerId]?.visibleModels
  const models = catalogs.flatMap((catalog) =>
    catalog.models
      .filter(
        (model) =>
          (!model.isLegacy && isModelListed(visible, { provider: catalog.provider, id: model.id })) ||
          (form?.model?.provider === catalog.provider && form.model.model === model.id),
      )
      .map((model) => ({ provider: catalog.provider, model: model.id })),
  )
  const modelLabel = (model: TopicModel | null) =>
    model ? modelStepLabel({ ...model, effort: null }, catalogs) : say('Default model')
  const projectName = (id: string) =>
    projects.find((project) => project.id === id)?.name ??
    topic?.projects.find((project) => project.id === id)?.name ??
    say('No project')

  /** Saves the form with `next` in it, offering Undo with what it replaced. */
  const commit = (next: Partial<TopicSettingsForm>) => {
    if (!topic || !form) return
    const updated = { ...form, ...next }
    setForm(updated)
    const change = topicSettingsChange(topic, updated)
    if (!Object.keys(change).length) return
    const undo = topicUndoChange(topic, change)
    const send = (what: TopicSettingsChange) => store.invoke(computerId, 'ramuChat.topicUpdate', topic.id, what)
    void send(change)
      .then(() => {
        onSaved()
        showToast(say('Updated {0}', { 0: change.title ?? topic.title }), {
          label: 'undo',
          run: () =>
            void send(undo)
              .then(onSaved)
              .catch((cause: unknown) => showError(reason(cause))),
        })
      })
      .catch((cause: unknown) => showError(reason(cause)))
  }
  const moveTo = (folderId: string | null) => {
    if (!topic) return
    const before = topic.folderId ?? null
    const layout = listLayout(topics.length ? topics : [topic], folders)
    void store
      .invoke(computerId, 'ramuChat.topicArrange', topicMovedTo(layout, topic.id, folderId))
      .then(() => {
        onSaved()
        showToast(say('Updated {0}', { 0: topic.title }), {
          label: 'undo',
          run: () =>
            void store
              .invoke(computerId, 'ramuChat.topicArrange', topicMovedTo(layout, topic.id, before))
              .then(onSaved)
              .catch((cause: unknown) => showError(reason(cause))),
        })
      })
      .catch((cause: unknown) => showError(reason(cause)))
  }

  const back = () => setPanel('main')
  const folderName = folders.find((folder) => folder.id === topic?.folderId)?.title
  return (
    <Sheet
      open={!!topic && !!form}
      onClose={onClose}
      title={
        panel === 'icon'
          ? say('Topic icon')
          : panel === 'project'
            ? say('Default project')
            : panel === 'model'
              ? say('Model')
              : panel === 'folder'
                ? say('Folder')
                : say('Topic details')
      }
      {...(panel === 'main' ? {} : { onBack: back })}
    >
      {!topic || !form ? null : panel === 'icon' ? (
        <EmojiGrid
          value={form.icon || null}
          max={TOPIC_ICON_MAX}
          onPick={(icon) => {
            commit({ icon })
            back()
          }}
          onRemove={() => {
            commit({ icon: '' })
            back()
          }}
        />
      ) : panel === 'project' ? (
        <SheetGroup footer={say('New threads in this topic start here unless you name another project.')}>
          {projects.length ? (
            projects.map((project) => (
              <SheetOption
                key={project.id}
                title={project.name}
                selected={project.id === form.defaultProject}
                onPress={() => {
                  commit({ defaultProject: project.id })
                  back()
                }}
              />
            ))
          ) : (
            <SheetOption title={say('No projects on this host yet')} disabled />
          )}
        </SheetGroup>
      ) : panel === 'model' ? (
        <SheetGroup footer={say('Default model, the one Main chat runs on')}>
          {[null, ...models].map((model) => (
            <SheetOption
              key={model ? `${model.provider}\n${model.model}` : 'everything'}
              title={modelLabel(model)}
              selected={
                model
                  ? form.model?.provider === model.provider && form.model.model === model.model
                  : form.model === null
              }
              onPress={() => {
                commit({ model })
                back()
              }}
            />
          ))}
        </SheetGroup>
      ) : panel === 'folder' ? (
        <SheetGroup>
          {[null, ...folders].map((folder) => (
            <SheetOption
              key={folder?.id ?? 'none'}
              title={folder?.title ?? say('No folder')}
              selected={(topic.folderId ?? null) === (folder?.id ?? null)}
              onPress={() => {
                if ((topic.folderId ?? null) !== (folder?.id ?? null)) moveTo(folder?.id ?? null)
                back()
              }}
            />
          ))}
        </SheetGroup>
      ) : (
        <View style={{ gap: space.m, paddingBottom: space.l }}>
          <View style={{ paddingHorizontal: space.l, paddingTop: space.s, flexDirection: 'row', gap: space.s }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={say('Topic icon')}
              onPress={() => {
                tap()
                setPanel('icon')
              }}
              style={({ pressed }) => ({
                width: 48,
                height: 48,
                borderRadius: radius.m,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? c.pressed : c.raised2,
              })}
            >
              {form.icon ? (
                <Text style={{ fontSize: 24 }}>{form.icon}</Text>
              ) : (
                <Hash size={20} color={c.soft} strokeWidth={1.8} />
              )}
            </Pressable>
            <TextInput
              value={form.title}
              onChangeText={(title) => setForm((was) => (was ? { ...was, title } : was))}
              onEndEditing={() => (form.title.trim() ? commit({}) : setForm({ ...form, title: topic.title }))}
              autoFocus={focusName}
              selectTextOnFocus={focusName}
              maxLength={TITLE_MAX}
              placeholderTextColor={c.placeholder}
              accessibilityLabel={say('Name')}
              returnKeyType="done"
              style={[inputStyle, { flex: 1, fontWeight: '600' }]}
            />
          </View>
          <View style={{ paddingHorizontal: space.l, gap: space.xs }}>
            <T size={font.caption} tone="muted">
              {say('About')}
            </T>
            <TextInput
              value={form.instructions}
              onChangeText={(instructions) => setForm((was) => (was ? { ...was, instructions } : was))}
              onEndEditing={() => commit({})}
              multiline
              maxLength={TOPIC_INSTRUCTIONS_MAX}
              placeholder={say(
                'What this topic is about and how to work on it, such as: The phone release. Work in the ramu project, keep changes small and ask before you push.',
              )}
              placeholderTextColor={c.placeholder}
              accessibilityLabel={say('Instructions')}
              style={longStyle}
            />
          </View>
          <SheetGroup title={say('Defaults')}>
            <SheetOption
              icon={Folder}
              title={say('Default project')}
              help={form.defaultProject ? projectName(form.defaultProject) : say('No project')}
              onPress={() => setPanel('project')}
            />
            <SheetOption
              icon={Cpu}
              title={say('Model')}
              help={modelLabel(form.model)}
              onPress={() => setPanel('model')}
            />
            {isChannelTopic(topic) ? null : (
              <SheetOption
                icon={FolderInput}
                title={say('Folder')}
                help={folderName ?? say('No folder')}
                onPress={() => setPanel('folder')}
              />
            )}
          </SheetGroup>
          <SheetGroup footer={say('Its threads keep running; the main chat gets a summary.')}>
            <SheetOption icon={Archive} danger title={say('Close topic')} onPress={() => onCloseTopic(topic)} />
          </SheetGroup>
        </View>
      )}
    </Sheet>
  )
}
