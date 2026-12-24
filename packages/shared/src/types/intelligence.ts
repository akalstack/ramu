import type { AgentProvider, ReasoningEffort } from './agent'
import type { WorkModelChoice } from '../providers/workModel'

/**
 * How a skill runs as a helper when a brief or message names it with `@name`. Each field left out follows the asking
 * thread: `model` is a model handle as `agent_models` lists it, `readOnly` keeps the helper from changing anything.
 */
export interface SkillHelper {
  model?: string
  effort?: ReasoningEffort
  readOnly?: boolean
}

export interface IntelligencePreferences {
  toolSearch: boolean
  crossThreadRecall: boolean
  learning: 'off' | 'review' | 'auto'
  /** Writes learning reviews, memory cleanup, branch names and suggestions; null is the default model. */
  maintenanceModel: WorkModelChoice
  /**
   * The model for Ramu's work outside any thread: memory cleanup, tool reviews and theme drafts. Null
   * follows Background model when it names a model, else the default model.
   */
  upkeepModel: WorkModelChoice
  dailyReviews: number
  archiveSkillDays: number
}
export const DEFAULT_INTELLIGENCE_PREFERENCES: IntelligencePreferences = {
  toolSearch: true,
  crossThreadRecall: true,
  // Every proposal is checked for credentials before it is saved, and the person's own notes outrank learned ones, so
  // learning saves on its own rather than stacking reviews for the person to apply.
  learning: 'auto',
  maintenanceModel: null,
  upkeepModel: null,
  dailyReviews: 5,
  archiveSkillDays: 90,
}
/** Its `SkillHelper` fields stay out of the SKILL.md Ramu exports, since providers read their own `model` key. */
export interface ManagedSkill extends SkillHelper {
  /** Present only for approved external installs. Supporting files are base64, never executed by Ramu. */
  installation?: {
    source: string
    skill: string
    cliVersion: string
    markdown: string
    files: Record<string, string>
    /** Paths of `files` that keep an executable bit wherever the skill is copied. */
    executable?: string[]
  }
  /**
   * Supporting files and original frontmatter of a skill that is not installed: written with it, or retained by an
   * independently editable copy. Changed only after explicit review.
   */
  bundle?: { markdown: string; files: Record<string, string>; executable?: string[] }
  /** The exact managed source revision this editable copy last incorporated. */
  copiedFrom?: { id: string; revision: number }
  id: string
  projectId: string | null
  name: string
  description: string
  content: string
  status: 'active' | 'disabled' | 'archived'
  /** Providers whose exports carry it. Absent means every provider. */
  providers?: AgentProvider[]
  /** The linked chat apps whose threads use it, and only them. Absent means it is used where `projectId` says. */
  channels?: string[]
  pinned: boolean
  revision: number
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
  useCount: number
  sourceSessionId: string
  sourceSeq: number
  /** Who made this revision. */
  changedBy: 'learning' | 'cleanup' | 'user' | 'review'
  /** Why a review chat made this revision. */
  changeNote?: string
}

/** A skill listed in the public directory at skills.sh, installed from its GitHub repository by name. */
export interface DirectorySkill {
  /** `owner/repo/skill`. */
  id: string
  /** The GitHub `owner/repo` it installs from. */
  source: string
  /** The skill's name inside that repository. */
  skill: string
  name: string
  installs: number
}

export interface SkillInstallPreview {
  id: string
  source: string
  projectId: string | null
  name: string
  description: string
  markdown: string
  files: { path: string; bytes: number; script: boolean }[]
  updatingId?: string
  changes: { added: string[]; changed: string[]; removed: string[] }
  /** Files an AI cleanup rewrote or dropped from what the source gave, so the review shows what is no longer the source's. */
  cleaned?: { summary: string; changed: string[]; removed: string[] }
}
export interface LearningJob {
  sessionTitle?: string
  memoryVersions?: Record<string, number>
  skillVersions?: Record<string, number>
  id: string
  sessionId: string
  projectId: string | null
  /** The event it learned from; zero or less once that event is gone, so it has no place in the conversation. */
  seq: number
  /**
   * `pending` waits for the person. In Save automatically a review is applied straight away, new skills included, and
   * `changes` records what it saved so Undo can take it back.
   */
  status: 'queued' | 'running' | 'pending' | 'applied' | 'dismissed' | 'failed' | 'undone'
  createdAt: number
  error: string | null
  proposal: string | null
  /** Automatic retries already spent on a failed review. */
  attempts?: number
  /** What applying saved, so Undo can take exactly that back. */
  changes?: LearningChanges
  /**
   * Set when an agent fixed a learned skill while following it (skill_update with fix), rather than a review of a finished turn.
   * `seq` is then the event it was made at, and the turn's own review still covers the whole turn.
   */
  inUse?: true
}
export interface LearningChanges {
  /** `updatedAt` is the note's version right after the save; Undo leaves a note changed since then alone. */
  memories: { id: string; title: string; action: 'added' | 'updated'; updatedAt: number }[]
  /** `before` is null for a skill the review created. */
  skills: { id: string; name: string; before: number | null; after: number }[]
}
export interface LearningSnapshot {
  skills: ManagedSkill[]
  jobs: LearningJob[]
  running: boolean
}
export interface SessionCheckpoint {
  sessionId: string
  seq: number
  summary: string
  updatedAt: number
}

export interface SkillCopyUpdate {
  id: string
  revision: number
  sourceRevision: number
  sourceName: string
  description: { before: string; local: string; source: string; proposed: string; conflict: boolean }
  content: { before: string; local: string; source: string; proposed: string; conflict: boolean }
  files: { path: string; change: 'added' | 'changed' | 'removed'; conflict: boolean }[]
  /** Bounded UTF-8 excerpts are included only when the whole file fits; binary/large files show byte counts. */
  fileVersions: Record<string, Record<'before' | 'local' | 'source', { bytes: number; text?: string } | null>>
}
