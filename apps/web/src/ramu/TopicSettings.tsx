import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  NO_PROJECT,
  TOPIC_ICON_MAX,
  TOPIC_INSTRUCTIONS_MAX,
  type RamuTopic,
  type TopicModel,
  type TopicProject,
} from '@ramu/shared/types'
import type { WorkModelChoice } from '@ramu/shared/providers/workModel'
import { Input } from '@/components/desktop-input'
import { Textarea } from '@/components/ui/textarea'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog, Dropdown } from '../Menu'
import { ModelChoice } from '../settings/ModelChoice'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

const NONE = ''

/** What the sheet changes, as `ramuChat.topicUpdate` takes it. */
export type TopicSettingsChange = {
  title?: string
  projectIds?: string[]
  instructions?: string
  icon?: string | null
  model?: TopicModel | null
}

/**
 * Only what the person changed, so saving a sheet never rewrites a setting someone else changed meanwhile. The default
 * project leads the topic's own projects; projects on other hosts are kept as they are.
 */
export function topicSettingsChange(
  topic: Pick<RamuTopic, 'title' | 'projects' | 'instructions' | 'icon' | 'model'>,
  form: { title: string; icon: string; instructions: string; defaultProject: string; model: TopicModel | null },
): TopicSettingsChange {
  const change: TopicSettingsChange = {}
  const title = form.title.trim()
  if (title && title !== topic.title) change.title = title
  if (form.icon.trim() !== (topic.icon ?? '')) change.icon = form.icon.trim() || null
  if (form.instructions.trim() !== (topic.instructions ?? '')) change.instructions = form.instructions.trim()
  const local = topic.projects.filter((project) => !project.host).map((project) => project.id)
  if (form.defaultProject && form.defaultProject !== local[0])
    change.projectIds = [form.defaultProject, ...local.filter((id) => id !== form.defaultProject)]
  const was = topic.model ?? null
  if (was?.provider !== form.model?.provider || was?.model !== form.model?.model) change.model = form.model
  return change
}

/** A field of Topic settings a menu action opens it on. */
export type TopicSettingsField = 'title' | 'icon' | 'instructions'

/** A topic's settings: name, icon, instructions, default project and model, opened on `focus`. */
export function TopicSettingsSheet({
  topic,
  focus = 'title',
  onClose,
}: {
  topic: RamuTopic
  focus?: TopicSettingsField
  onClose: () => void
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const queries = useQueryClient()
  const { canWrite } = useHostWriteAccess()
  const [title, setTitle] = useState(topic.title)
  const [icon, setIcon] = useState(topic.icon ?? '')
  const [instructions, setInstructions] = useState(topic.instructions ?? '')
  const local = topic.projects.filter((project: TopicProject) => !project.host)
  const [defaultProject, setDefaultProject] = useState(local[0]?.id ?? NONE)
  const [model, setModel] = useState<TopicModel | null>(topic.model ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const choice: WorkModelChoice = model ? { ...model, effort: null } : { use: 'default' }
  const save = async () => {
    if (!canWrite() || !title.trim()) return
    const change = topicSettingsChange(topic, { title, icon, instructions, defaultProject, model })
    if (!Object.keys(change).length) return onClose()
    setBusy(true)
    setError(null)
    try {
      await host.invoke('ramuChat.topicUpdate', topic.id, change)
      await queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topics') })
      onClose()
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }
  const label = 'flex flex-col gap-1 text-caption text-muted-foreground'
  return (
    <Dialog
      title={t('Topic settings')}
      confirmLabel={t('Save')}
      confirmDisabled={!title.trim()}
      busy={busy}
      error={error}
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <div className="flex items-end gap-2">
        <label className={`${label} w-16 flex-none`}>
          {t('Icon')}
          <Input
            autoFocus={focus === 'icon'}
            value={icon}
            maxLength={TOPIC_ICON_MAX}
            placeholder="💬"
            aria-label={t('Icon')}
            onChange={(event) => setIcon(event.target.value)}
          />
        </label>
        <label className={`${label} min-w-0 flex-1`}>
          {t('Name')}
          <Input
            autoFocus={focus === 'title'}
            value={title}
            maxLength={80}
            aria-label={t('Name')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
      </div>
      <label className={label}>
        {t('Instructions')}
        <Textarea
          autoFocus={focus === 'instructions'}
          value={instructions}
          maxLength={TOPIC_INSTRUCTIONS_MAX}
          rows={5}
          aria-label={t('Instructions')}
          placeholder={t('What this topic is about, such as: the phone release, in the ramu project.')}
          onChange={(event) => setInstructions(event.target.value)}
        />
      </label>
      <label className={label}>
        {t('Default project')}
        <Dropdown
          label={t('Default project')}
          value={defaultProject}
          options={[
            ...(defaultProject ? [] : [{ value: NONE, label: t('No project') }]),
            ...ws.projects
              .filter((project) => project.id !== NO_PROJECT)
              .map((project) => ({ value: project.id, label: project.name })),
          ]}
          onChange={setDefaultProject}
        />
      </label>
      <div className={label}>
        {t('Model')}
        <ModelChoice
          label={t('Model')}
          fullWidth
          withoutThread
          value={choice}
          onChange={(value) =>
            setModel(value && !('use' in value) ? { provider: value.provider, model: value.model } : null)
          }
        />
        <span>{t('The default model is the one the main chat runs on.')}</span>
      </div>
    </Dialog>
  )
}
