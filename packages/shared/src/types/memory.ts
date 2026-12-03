import type { AgentProvider } from './agent'

export interface MemoryPreferences {
  /** Agents of every provider read and write Ramu's shared memory. */
  enabled: boolean
  /** Periodically consolidate memories with a model: merge duplicates, resolve contradictions and retire stale notes. */
  dream: boolean
  /** Unused, low-importance memories are archived after this many days. */
  staleAfterDays: number
}
export const DEFAULT_MEMORY_PREFERENCES: MemoryPreferences = { enabled: true, dream: true, staleAfterDays: 90 }
export const MEMORY_KINDS = ['user', 'feedback', 'project', 'reference'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]
/** A durable note shared by every provider. projectId null means it applies everywhere. */
export interface Memory {
  id: string
  projectId: string | null
  kind: MemoryKind
  title: string
  content: string
  tags: string[]
  /** 1 (minor) to 4 (important) drive ranking and decay. 5 (essential) is set only by the user: never forgotten, always given to agents in full. */
  importance: number
  status: 'active' | 'archived'
  /** Why it was archived: stale, merged, contradicted, forgotten by an agent or by the user. */
  archivedReason: string | null
  /** Who created it. confirmed: the user wrote the current text, so it is never forgotten automatically and is quoted in agent instructions. */
  source: {
    actor: 'user' | 'agent' | 'dream'
    provider?: AgentProvider
    sessionId?: string
    taskId?: string
    confirmed?: boolean
    eventSeq?: number
    /** The earlier memory this one replaced; that note is archived as superseded and stays restorable. */
    supersedes?: string
    /** The other tool this note was imported from. */
    importedFrom?: MemoryImportTool
    /** The host this note was copied or synced from, by the name it had there. */
    copiedFrom?: string
  }
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
  useCount: number
  expiresAt: number | null
}
export interface MemoryInput {
  projectId: string | null
  kind: MemoryKind
  title: string
  content: string
  tags?: string[]
  importance?: number
  expiresAt?: number | null
}
/**
 * A note as another host keeps it, sent here to be kept under the same id: a copy the person chose, or a personal note
 * following them. The newer `updatedAt` wins.
 */
export type MemoryCopy = Pick<
  Memory,
  | 'id'
  | 'projectId'
  | 'kind'
  | 'title'
  | 'content'
  | 'tags'
  | 'importance'
  | 'status'
  | 'archivedReason'
  | 'createdAt'
  | 'updatedAt'
  | 'expiresAt'
> & { source: Pick<Memory['source'], 'actor' | 'provider' | 'confirmed' | 'importedFrom'> }
/** Where memories can be imported from; `file` is a file or folder the person names. */
export const MEMORY_IMPORT_TOOLS = [
  'hermes',
  'openclaw',
  'claude-code',
  'codex',
  'gemini',
  'opencode',
  'cursor',
  'windsurf',
  'claude-mem',
  'engram',
  'basic-memory',
  'file',
] as const
export type MemoryImportTool = (typeof MEMORY_IMPORT_TOOLS)[number]
/** A tool whose memories are on the host. */
export interface MemoryImportSource {
  tool: MemoryImportTool
  path: string
}
export interface MemoryImportNote {
  /** The tool's name for the project the note is about; null when it applies everywhere. */
  group: string | null
  /** The project here with that name, if there is exactly one. */
  projectId: string | null
  kind: MemoryKind
  title: string
  content: string
  tags: string[]
}
export interface MemoryImportPreview {
  notes: MemoryImportNote[]
  /** Notes Ramu already has, including archived ones. */
  existing: number
  /** Notes left out because they look like they hold a credential. */
  secrets: number
  /** Notes past the most one import lists; they are listed once these are saved. */
  more: number
}
/** A skill another tool keeps on the host, installed from `path` through the usual review. */
/** Agents whose own skills Ramu can bring over; `agents` is the shared `~/.agents/skills` folder several of them read. */
export const SKILL_IMPORT_TOOLS = [
  'hermes',
  'openclaw',
  'claude-code',
  'codex',
  'gemini',
  'opencode',
  'cursor',
  'agents',
] as const
export type SkillImportTool = (typeof SKILL_IMPORT_TOOLS)[number]
export interface ImportableSkill {
  tool: SkillImportTool
  name: string
  description: string
  path: string
}
export interface MemorySnapshot {
  memories: Memory[]
  dreamedAt: number | null
  dreaming: boolean
  error: string | null
  /** Folder holding the markdown files. */ dir?: string | null
}
