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
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Textarea } from '@/components/ui/textarea'
import { Hash, MessagesSquare, Settings2 } from '@/icons'
import { isChannelTopic } from '@ramu/shared/topicList'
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

/** A topic's own row above its chat: its icon and name, its default project, and its settings. */
export function TopicHeader({ topic }: { topic: RamuTopic }) {
  useLanguage()
  const { viewOnly } = useHostWriteAccess()
  const [editing, setEditing] = useState(false)
  const project = topic.projects[0]
  return (
    <div className="flex h-11 flex-none items-center gap-2 border-b border-(--line) px-4">
      <span className="flex size-5 flex-none items-center justify-center text-control" aria-hidden="true">
        {topic.icon ||
          (isChannelTopic(topic) ? (
            <MessagesSquare size={15} className="text-muted-foreground" />
          ) : (
            <Hash size={15} className="text-muted-foreground" />
          ))}
      </span>
      <h2 className="m-0 min-w-0 truncate text-control font-medium text-foreground">{topic.title}</h2>
      {project && (
        <span className="min-w-0 truncate text-caption text-muted-foreground" title={t('Default project')}>
          {project.name}
        </span>
      )}
      <span className="flex-1" />
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground hover:text-foreground"
        aria-label={t('Topic settings')}
        title={t('Topic settings')}
        disabled={viewOnly}
        onClick={() => setEditing(true)}
      >
        <Settings2 />
      </Button>
      {editing && <TopicSettingsSheet topic={topic} onClose={() => setEditing(false)} />}
    </div>
  )
}

/** A topic's settings: name, icon, instructions, default project and model. */
export function TopicSettingsSheet({ topic, onClose }: { topic: RamuTopic; onClose: () => void }) {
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
            autoFocus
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
