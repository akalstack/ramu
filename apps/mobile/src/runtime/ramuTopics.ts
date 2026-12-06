// Ramu's chats on the phone, as the desktop lists them: Everything first, then each open topic. No React Native in here,
// so it is unit tested.
import type { RamuTopic, TopicModel } from '@ramu/shared/types'

/** The key of Ramu's main chat in the row of chats; topics use their ids. */
export const EVERYTHING = 'everything'

/** One chat in the row above Ramu's chat. */
export interface TopicChip {
  key: string
  /** Untranslated for Everything (`copy`), else the topic's own title. */
  label: string
  copy: boolean
  /** The topic's emoji, drawn before its title. */
  emoji?: string
  /** A topic a chat-app group or thread is bound to, drawn with a chat mark when it has no emoji. */
  channel: boolean
  /** What needs the person in that chat. */
  badge: number
  /** Topics have settings and can be closed; Everything is Ramu's main chat and never is. */
  editable: boolean
}

/** Everything pinned first, then the open topics in the host's order (oldest first), each with what needs you there. */
export function topicChips(
  topics: readonly Pick<RamuTopic, 'id' | 'title' | 'icon' | 'channels'>[],
  counts: { main: number; topics: Record<string, number> },
): TopicChip[] {
  return [
    { key: EVERYTHING, label: 'Everything', copy: true, channel: false, badge: counts.main, editable: false },
    ...topics.map((topic) => ({
      key: topic.id,
      label: topic.title,
      copy: false,
      ...(topic.icon?.trim() ? { emoji: topic.icon.trim() } : {}),
      channel: topic.channels.length > 0,
      badge: counts.topics[topic.id] ?? 0,
      editable: true,
    })),
  ]
}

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
