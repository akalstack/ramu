import { randomUUID } from 'node:crypto'
import type { RamuTopic, TopicModel, TopicProject } from '@ramu/shared/types'
import type { TopicChangeCard, TopicChangeRow, TopicChangeValues } from '@ramu/shared/topicChanges'

const CARDS = 'topic-change-cards'
/** Cards kept per host; the oldest go first. */
const MAX_CARDS = 200
/** The id a card of the main chat's own setup names in place of a topic's. */
export const MAIN_CHAT_CARD = 'main-chat'

interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

const projectNames = (projects: TopicProject[] | undefined) =>
  (projects ?? []).map((project) => project.name).join(', ')
const modelName = (model: TopicModel | null | undefined) => (model ? model.model || model.provider : '')

/** The values a topic has now, for the fields a card may name. */
export function valuesOf(topic: RamuTopic): TopicChangeValues {
  return {
    title: topic.title,
    icon: topic.icon ?? null,
    instructions: topic.instructions ?? '',
    projects: topic.projects,
    model: topic.model ?? null,
  }
}

const sameModel = (a: TopicModel | null | undefined, b: TopicModel | null | undefined) =>
  (a?.provider ?? '') === (b?.provider ?? '') && (a?.model ?? '') === (b?.model ?? '')
const sameProjects = (a: TopicProject[] | undefined, b: TopicProject[] | undefined) =>
  JSON.stringify((a ?? []).map((p) => [p.name, p.host ?? ''])) ===
  JSON.stringify((b ?? []).map((p) => [p.name, p.host ?? '']))

/** The fields that differ between two states, as the rows a card shows. */
export function changeRows(before: TopicChangeValues, after: TopicChangeValues): TopicChangeRow[] {
  const clip = (text: string) => (text.length > 120 ? `${text.slice(0, 119)}…` : text)
  const rows: TopicChangeRow[] = []
  if (before.title !== after.title)
    rows.push({ field: 'title', label: 'Name', before: before.title ?? '', after: after.title ?? '' })
  if ((before.icon ?? null) !== (after.icon ?? null))
    rows.push({ field: 'icon', label: 'Emoji', before: before.icon ?? '', after: after.icon ?? '' })
  if ((before.instructions ?? '') !== (after.instructions ?? ''))
    rows.push({
      field: 'instructions',
      label: 'Instructions',
      before: clip(before.instructions ?? ''),
      after: clip(after.instructions ?? ''),
    })
  if (!sameProjects(before.projects, after.projects))
    rows.push({
      field: 'projects',
      label: 'Default project',
      before: projectNames(before.projects),
      after: projectNames(after.projects),
    })
  if (!sameModel(before.model, after.model))
    rows.push({ field: 'model', label: 'Model', before: modelName(before.model), after: modelName(after.model) })
  return rows
}

/** Whether a field still holds what a card set, so Undo would not overwrite the person's own later edit. */
function unchanged(field: TopicChangeRow['field'], now: TopicChangeValues, set: TopicChangeValues): boolean {
  switch (field) {
    case 'title':
      return now.title === set.title
    case 'icon':
      return (now.icon ?? null) === (set.icon ?? null)
    case 'instructions':
      return (now.instructions ?? '') === (set.instructions ?? '')
    case 'projects':
      return sameProjects(now.projects, set.projects)
    case 'model':
      return sameModel(now.model, set.model)
  }
}

/** What a card's Undo reads and writes: a topic, or the main chat's own setup. */
export interface TopicChangeTarget {
  /** The current values; throws when the topic is gone. */
  values(id: string): TopicChangeValues
  /** Puts the given fields back. */
  restore(id: string, values: TopicChangeValues): Promise<void>
}

/** Undo's reads and writes on topics. */
export function topicTarget(topics: {
  get(id: string): RamuTopic
  update(
    id: string,
    change: {
      title?: string
      projectIds?: string[]
      projects?: TopicProject[]
      instructions?: string
      icon?: string | null
      model?: TopicModel | null
    },
  ): RamuTopic
  applyModel(topic: RamuTopic): Promise<void>
}): TopicChangeTarget {
  return {
    values: (id) => valuesOf(topics.get(id)),
    restore: async (id, values) => {
      const projects = values.projects
      const updated = topics.update(id, {
        ...(values.title !== undefined ? { title: values.title } : {}),
        ...(values.icon !== undefined ? { icon: values.icon } : {}),
        ...(values.instructions !== undefined ? { instructions: values.instructions } : {}),
        ...(projects
          ? {
              projectIds: projects.filter((project) => !project.host).map((project) => project.id),
              projects: projects.filter((project) => project.host),
            }
          : {}),
        ...(values.model !== undefined ? { model: values.model } : {}),
      })
      if (values.model !== undefined) await topics.applyModel(updated)
    },
  }
}

/**
 * What agents set on topics and on the main chat, each call one card in the chat with Undo. Undo puts the earlier
 * values back, and is refused for a field the person changed since, so it never overwrites their own edit.
 */
export class TopicChanges {
  constructor(
    private readonly store: Store,
    private readonly target: TopicChangeTarget,
    private readonly shown: (sessionId: string, cardId: string) => void,
    private readonly changed: () => void,
  ) {}

  list(): TopicChangeCard[] {
    return this.store.getAppState<TopicChangeCard[]>(CARDS, [])
  }

  get(cardId: string): TopicChangeCard | null {
    return this.list().find((card) => card.id === cardId) ?? null
  }

  private save(card: TopicChangeCard): TopicChangeCard {
    this.store.setAppState(CARDS, [...this.list().filter((entry) => entry.id !== card.id), card].slice(-MAX_CARDS))
    this.changed()
    return card
  }

  /** Records a change already made, and shows its card in the chat that made it; null when nothing differs. */
  record(
    session: { sessionId: string; taskId: string },
    target: { id: string; name: string },
    before: TopicChangeValues,
    after: TopicChangeValues,
  ): TopicChangeCard | null {
    const rows = changeRows(before, after)
    if (!rows.length) return null
    const fields = new Set<string>(rows.map((row) => row.field))
    const pick = (values: TopicChangeValues): TopicChangeValues =>
      Object.fromEntries(Object.entries(values).filter(([key]) => fields.has(key))) as TopicChangeValues
    const card = this.save({
      id: randomUUID(),
      sessionId: session.sessionId,
      taskId: session.taskId,
      topicId: target.id,
      topic: target.name,
      rows,
      before: pick(before),
      after: pick(after),
      state: 'applied',
      createdAt: Date.now(),
    })
    this.shown(session.sessionId, card.id)
    return card
  }

  async undo(cardId: string): Promise<TopicChangeCard> {
    const card = this.get(cardId)
    if (!card) throw new Error('That change is no longer in the list.')
    if (card.state === 'undone') return card
    const refuse = (error: string) => {
      this.save({ ...card, error })
      throw new Error(error)
    }
    let now: TopicChangeValues
    try {
      now = this.target.values(card.topicId)
    } catch {
      return refuse('That topic is gone.')
    }
    if (card.rows.some((row) => !unchanged(row.field, now, card.after)))
      return refuse('You changed this topic since. Change it in the topic’s details.')
    await this.target.restore(card.topicId, card.before)
    return this.save({ ...card, state: 'undone', error: undefined })
  }
}
