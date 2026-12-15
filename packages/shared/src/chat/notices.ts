import type { AgentProvider } from '../types/agent'

/**
 * A chat that finished, failed or is waiting on someone, a provider plan nearing its limit (`usage`, which opens
 * Usage), a routine's reminder (`reminder`), a new model a provider started offering (`model`, which opens Models
 * settings), a review waiting on the person (`review`, which opens `url`), or what a pinned artifact sent
 * with its notify capability (`artifact`, which opens the artifact). The host keeps these until a person acts on
 * them, on any device.
 */
export interface NeedsYouNotice {
  /**
   * `agent:<sessionId>`: one per chat, replaced as the chat moves on; `usage:…`, `review:…`,
   * `artifact:<artifactId>` or `model:<provider>:<model>` otherwise.
   */
  id: string
  /** Empty for a notice about no thread. */
  taskId: string
  sessionId: string
  kind: 'done' | 'input' | 'failed' | 'usage' | 'reminder' | 'review' | 'artifact' | 'model'
  /** The routine a `reminder` came from, for **Done** and **Snooze**. */
  routineId?: string
  title: string
  body: string
  at: number
  /** The pull request a `review` notice is about. */
  url?: string
  /** The pinned artifact an `artifact` notice came from. */
  artifactId?: string
  /** Legacy field kept optional for compatibility with older hosts. */
  repoId?: string
  /** The provider offering a `model` notice's model. */
  provider?: AgentProvider
  /** The model id of a `model` notice. */
  model?: string
}

/**
 * The one step that deals with a notice: `review` opens the pull request waiting on their review, `usage` opens Usage.
 */
export type NoticeAction = 'review' | 'usage'

export function noticeAction(notice: Pick<NeedsYouNotice, 'kind' | 'url' | 'repoId'>): NoticeAction | null {
  if (notice.kind === 'review') return notice.url ? 'review' : null
  return notice.kind === 'usage' ? 'usage' : null
}
