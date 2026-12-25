// A thread that waits to start has no conversation yet, so its unsent message is kept by the thread, and moves to the
// conversation's own message box once its agent starts.
import type { Attachment } from '@ramu/shared/types'
import { clearDraft, draftStore, loadJsonDraft } from './drafts'
import { isAttachmentList } from './pendingAttachments'

export const parkedDraftKey = {
  text: (taskId: string) => `parked:${taskId}`,
  files: (taskId: string) => `files:parked:${taskId}`,
}

/** What was left unsent while the thread waited, removed from where it was kept. */
export function takeParkedDraft(taskId: string, host: string): { text: string; files: Attachment[] } {
  const isText = (value: unknown): value is string => typeof value === 'string'
  const text = loadJsonDraft(parkedDraftKey.text(taskId), host, isText, '')
  const files = loadJsonDraft(parkedDraftKey.files(taskId), host, isAttachmentList, [])
  clearDraft(parkedDraftKey.text(taskId), draftStore(host))
  clearDraft(parkedDraftKey.files(taskId), draftStore(host))
  return { text, files }
}
