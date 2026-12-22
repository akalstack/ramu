export interface ChangeFile {
  id: string
  repoId: string
  repoName: string
  path: string
  status: 'added' | 'modified' | 'deleted'
  binary: boolean
  oldContent: string
  newContent: string
  oldHash?: string
  newHash?: string
  oldMode?: number
  /** Bytes on each side of a binary file, whose review shows sizes rather than line counts. */
  oldSize?: number
  newSize?: number
  addedLines?: number
  removedLines?: number
  /** Threads (by task id) that also changed this file during the turn, in the checkout they shared. */
  sharedWith?: string[]
  /** The person also saved this file in Ramu's editor during the turn, so undo leaves it to them. */
  editedByYou?: true
}
/** Files that changed in a shared checkout during a turn but were written by another thread (`taskId`), or by no one Ramu could tell (`null`). */
export interface ChangeElsewhere {
  taskId: string | null
  /** Saved by the person in Ramu's editor. */
  byYou?: true
  files: ChangeFile[]
}
/** Branch context for a saved run; the diff itself remains a before/after snapshot. */
export interface ReviewBranchState {
  repoId: string
  repoName: string
  currentBranch: string | null
  targetBranch: string | null
  recordedBranch: string | null
  /** The commit the checkout was at when the run ended, while the repository still has it. */
  recordedCommit?: string
}
/** Live state is separate from the immutable run snapshot. */
export interface ReviewFileState {
  fileId: string
  state: 'unchanged' | 'changed' | 'moved' | 'missing' | 'deleted' | 'unavailable'
  currentPath?: string
  checkoutChanged?: boolean
  recordedBranch?: string
  currentBranch?: string
  reason?: string
  newerReview?: { id: string; taskId: string; fileId: string }
  outdatedCommentIds?: string[]
}
export interface ReviewReply {
  id: string
  author?: 'human' | 'ai'
  text: string
  createdAt: number
  state: 'draft' | 'sent'
}
export interface ReviewComment {
  id: string
  fileId: string
  side: 'old' | 'new'
  line: number
  endLine: number
  readyToSend?: boolean
  sentAt?: number
  resolutionSuggestion?: { text: string; createdAt: number }
  scope?: 'file' | 'line'
  kind?: 'comment' | 'note' | 'question' | 'finding'
  replies?: ReviewReply[]
  text: string
  author: 'human' | 'ai'
  severity?: 'high' | 'medium' | 'low'
  state: 'draft' | 'sent' | 'resolved'
  createdAt: number
}
export interface ChangeReview {
  id: string
  taskId: string
  sessionId: string | null
  createdAt: number
  state: 'recording' | 'ready' | 'failed'
  error: string | null
  files: ChangeFile[]
  comments: ReviewComment[]
  aiState: 'idle' | 'running' | 'completed' | 'failed'
  aiSummary: string | null
  startSeq?: number
  endSeq?: number
  reviewedAt?: number | null
  undoneAt?: number | null
  undoFileIds?: string[]
  /** Changes in the shared checkout during this turn that this thread did not write; never undone or committed with it. */
  elsewhere?: ChangeElsewhere[]
  /**
   * When the host stopped keeping the files' contents (see `REVIEW_CONTENTS_KEPT_MS` on the server). The files list,
   * line counts, comments and summary stay; diffs, undo and AI review are no longer possible.
   */
  contentsRemovedAt?: number
}
export interface UndoFile {
  fileId: string
  path: string
  repoName: string
  status: 'ready' | 'conflict' | 'unchanged' | 'unavailable'
  reason: string
  currentContent: string
  resultContent: string
  remove: boolean
}
export interface UndoPreview {
  token: string
  reviewId: string
  expiresAt: number
  files: UndoFile[]
}
/** What changed in the list of reviews since the revision a client last read. */
export interface ReviewListChanges {
  /** Send it with the next read to get only what changed after this one. */
  revision: string
  /** `reviews` is the whole list, such as on the first read or after the service restarted. */
  full: boolean
  /** New and changed reviews, newest first, without file contents. */
  reviews: ChangeReview[]
  /** Reviews that are no longer listed. */
  removed: string[]
}
