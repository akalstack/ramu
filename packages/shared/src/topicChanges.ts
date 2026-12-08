import type { TopicModel, TopicProject } from './types/workspace'

/** The parts of a topic an agent may set from the conversation. */
export type TopicChangeField = 'title' | 'icon' | 'instructions' | 'projects' | 'model'

/** A topic's settings as they were or became, for the fields a card names. */
export interface TopicChangeValues {
  title?: string
  icon?: string | null
  instructions?: string
  projects?: TopicProject[]
  model?: TopicModel | null
}

/** One setting a card shows, as the person reads it: a title key, and the value before and after. */
export interface TopicChangeRow {
  field: TopicChangeField
  /** An English copy key. */
  label: string
  before: string
  after: string
}

/**
 * What an agent set on a topic in one call, shown as a compact card in the chat where it asked. It applied at once;
 * Undo puts `before` back unless the person changed one of the fields since.
 */
export interface TopicChangeCard {
  id: string
  sessionId: string
  taskId: string
  topicId: string
  /** The topic's name when the card was made. */
  topic: string
  rows: TopicChangeRow[]
  before: TopicChangeValues
  after: TopicChangeValues
  state: 'applied' | 'undone'
  /** Why the last Undo was refused. */
  error?: string
  createdAt: number
}
