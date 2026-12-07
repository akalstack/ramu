// Ramu's topics on the phone. No React Native in here, so it is unit tested.
import type { RamuTopic, TopicModel } from '@ramu/shared/types'

/** The key of Ramu's main chat in Ramu's list and its chat route; topics use their ids. */
export const EVERYTHING = 'everything'

/** What the settings sheet saves, as `ramuChat.topicUpdate` takes it. */
export type TopicSettingsChange = {
  title?: string
  projectIds?: string[]
  instructions?: string
  icon?: string | null
  model?: TopicModel | null
}

/** What the settings sheet holds while the person edits it. */
export interface TopicSettingsForm {
  title: string
  icon: string
  instructions: string
  /** '' while the topic has no project and none was picked. */
  defaultProject: string
  model: TopicModel | null
}

/** The sheet's starting values: the topic's own, its first project on this host as the default. */
export function topicSettingsForm(
  topic: Pick<RamuTopic, 'title' | 'projects' | 'instructions' | 'icon' | 'model'>,
): TopicSettingsForm {
  return {
    title: topic.title,
    icon: topic.icon ?? '',
    instructions: topic.instructions ?? '',
    defaultProject: topic.projects.find((project) => !project.host)?.id ?? '',
    model: topic.model ?? null,
  }
}

/**
 * Only what the person changed, as the desktop saves it, so a save never rewrites a setting changed elsewhere
 * meanwhile. The default project leads the topic's projects on this host; projects on other hosts are left as they are.
 */
export function topicSettingsChange(
  topic: Pick<RamuTopic, 'title' | 'projects' | 'instructions' | 'icon' | 'model'>,
  form: TopicSettingsForm,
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

/** What puts back the settings `change` replaced, for a change's Undo. */
export function topicUndoChange(
  topic: Pick<RamuTopic, 'title' | 'projects' | 'instructions' | 'icon' | 'model'>,
  change: TopicSettingsChange,
): TopicSettingsChange {
  const undo: TopicSettingsChange = {}
  if (change.title !== undefined) undo.title = topic.title
  if (change.icon !== undefined) undo.icon = topic.icon ?? null
  if (change.instructions !== undefined) undo.instructions = topic.instructions ?? ''
  if (change.projectIds !== undefined)
    undo.projectIds = topic.projects.filter((project) => !project.host).map((project) => project.id)
  if (change.model !== undefined) undo.model = topic.model ?? null
  return undo
}
