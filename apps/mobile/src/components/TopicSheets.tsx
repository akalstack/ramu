import { useEffect, useState } from 'react'
import { TextInput, View } from 'react-native'
import { NO_PROJECT, TOPIC_ICON_MAX, TOPIC_INSTRUCTIONS_MAX, type RamuTopic, type TopicModel } from '@ramu/shared/types'
import { modelStepLabel } from '@ramu/shared/providers/providers'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { Archive, Cpu, Folder } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { topicSettingsChange, topicSettingsForm, type TopicSettingsForm } from '../runtime/ramuTopics'
import { font, space, useTheme } from '../theme'
import { SheetGroup, SheetOption, useSheetInputStyle } from './SheetOptions'
import { Button, Sheet, T } from './ui'

const TITLE_MAX = 80

/** A new topic: a name, then its own chat opens. */
export function NewTopicSheet({
  open,
  onClose,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  onCreate: (title: string) => Promise<void>
}) {
  const say = useSay()
  const { c } = useTheme()
  const inputStyle = useSheetInputStyle()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setTitle('')
    setError(null)
    setBusy(false)
  }, [open])
  const submit = () => {
    if (busy || !title.trim()) return
    setBusy(true)
    setError(null)
    onCreate(title.trim()).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    })
  }
  return (
    <Sheet open={open} onClose={onClose} title={say('New topic')}>
      <View style={{ paddingHorizontal: space.l, gap: space.m, paddingTop: space.s }}>
        <T tone="muted">{say('A topic is its own chat with Ramu, with its own threads, beside the main chat.')}</T>
        <TextInput
          value={title}
          onChangeText={setTitle}
          autoFocus
          maxLength={TITLE_MAX}
          placeholder={say('Topic name')}
          placeholderTextColor={c.placeholder}
          accessibilityLabel={say('Topic name')}
          returnKeyType="done"
          onSubmitEditing={submit}
          style={inputStyle}
        />
        {error ? (
          <T size={font.caption} tone="bad">
            {error}
          </T>
        ) : null}
        <Button title={say('Start topic')} disabled={busy || !title.trim()} onPress={submit} />
      </View>
    </Sheet>
  )
}

type Panel = 'main' | 'project' | 'model'

/** A topic's settings, as the desktop's: name, icon, instructions, default project and model, and Close topic. */
export function TopicSettingsSheet({
  topic,
  computerId,
  onClose,
  onSaved,
  onCloseTopic,
}: {
  /** null keeps the sheet closed. */
  topic: RamuTopic | null
  computerId: string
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const topicKey = topic?.id ?? null
  // The sheet starts from the topic as it was when opened; the host's refresh doesn't overwrite what is being typed.
  useEffect(() => {
    setForm(topic ? topicSettingsForm(topic) : null)
    setPanel('main')
    setBusy(false)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicKey])
  const set = (change: Partial<TopicSettingsForm>) => setForm((was) => (was ? { ...was, ...change } : was))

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
    model ? modelStepLabel({ ...model, effort: null }, catalogs) : say('Same as the main chat')
  const projectName = (id: string) =>
    projects.find((project) => project.id === id)?.name ??
    topic?.projects.find((project) => project.id === id)?.name ??
    say('No project')

  const save = () => {
    if (!topic || !form || busy || !form.title.trim()) return
    const change = topicSettingsChange(topic, form)
    if (!Object.keys(change).length) return onClose()
    setBusy(true)
    setError(null)
    void store
      .invoke(computerId, 'ramuChat.topicUpdate', topic.id, change)
      .then(() => {
        onSaved()
        onClose()
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason))
        setBusy(false)
      })
  }

  const back = () => setPanel('main')
  return (
    <Sheet
      open={!!topic && !!form}
      onClose={onClose}
      title={panel === 'project' ? say('Default project') : panel === 'model' ? say('Model') : say('Topic settings')}
      {...(panel === 'main' ? {} : { onBack: back })}
    >
      {!topic || !form ? null : panel === 'project' ? (
        <SheetGroup footer={say('New threads in this topic start here unless you name another project.')}>
          {projects.length ? (
            projects.map((project) => (
              <SheetOption
                key={project.id}
                title={project.name}
                selected={project.id === form.defaultProject}
                onPress={() => {
                  set({ defaultProject: project.id })
                  back()
                }}
              />
            ))
          ) : (
            <SheetOption title={say('No projects on this host yet')} disabled />
          )}
        </SheetGroup>
      ) : panel === 'model' ? (
        <SheetGroup footer={say('The default model is the one the main chat runs on.')}>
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
                set({ model })
                back()
              }}
            />
          ))}
        </SheetGroup>
      ) : (
        <View style={{ gap: space.m, paddingBottom: space.l }}>
          <View style={{ paddingHorizontal: space.l, gap: space.s, paddingTop: space.s }}>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <View style={{ width: 64, gap: 4 }}>
                <T size={font.caption} tone="muted">
                  {say('Icon')}
                </T>
                <TextInput
                  value={form.icon}
                  onChangeText={(icon) => set({ icon })}
                  maxLength={TOPIC_ICON_MAX}
                  placeholder="💬"
                  placeholderTextColor={c.placeholder}
                  accessibilityLabel={say('Icon')}
                  style={[inputStyle, { textAlign: 'center' }]}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <T size={font.caption} tone="muted">
                  {say('Name')}
                </T>
                <TextInput
                  value={form.title}
                  onChangeText={(title) => set({ title })}
                  maxLength={TITLE_MAX}
                  placeholderTextColor={c.placeholder}
                  accessibilityLabel={say('Name')}
                  style={inputStyle}
                />
              </View>
            </View>
            <T size={font.caption} tone="muted" style={{ marginTop: space.s }}>
              {say('Instructions')}
            </T>
            <TextInput
              value={form.instructions}
              onChangeText={(instructions) => set({ instructions })}
              multiline
              maxLength={TOPIC_INSTRUCTIONS_MAX}
              placeholder={say('What this topic is about, such as: the phone release, in the ramu project.')}
              placeholderTextColor={c.placeholder}
              accessibilityLabel={say('Instructions')}
              style={longStyle}
            />
          </View>
          <SheetGroup>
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
          </SheetGroup>
          <View style={{ paddingHorizontal: space.l, gap: space.s }}>
            {error ? (
              <T size={font.caption} tone="bad">
                {error}
              </T>
            ) : null}
            <Button title={say('Save')} disabled={busy || !form.title.trim()} onPress={save} />
          </View>
          <SheetGroup footer={say('Its threads keep running; the main chat gets a summary.')}>
            <SheetOption icon={Archive} danger title={say('Close topic')} onPress={() => onCloseTopic(topic)} />
          </SheetGroup>
        </View>
      )}
    </Sheet>
  )
}
