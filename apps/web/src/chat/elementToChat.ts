import { addElementAttachment, isElementAttachmentList, type ElementAttachment } from '@ramu/shared/chat/elementContext'
import { loadJsonDraft, saveJsonDraft } from '../composer/drafts'

/** The browser asks a chat's message box to carry a picked element with the next message. */
export const ELEMENT_CONTEXT_EVENT = 'ramu:element-context'

export interface ElementContextDetail {
  host: string
  session: string
  attachment: ElementAttachment
  /** Set by the chat that took it; nobody taking it means the chat is not on screen. */
  taken?: boolean
}

/** Where a chat keeps picked elements waiting to be sent, beside its message text. */
export const elementDraftKey = (sessionId: string) => `element:${sessionId}`

/**
 * Adds a picked element to a chat's message box. A chat on screen takes it straight away; otherwise it waits in that
 * chat's saved draft and shows once the chat opens. Returns whether a chat on screen took it.
 */
export function sendElementToChat(host: string, session: string, attachment: ElementAttachment): boolean {
  const detail: ElementContextDetail = { host, session, attachment }
  window.dispatchEvent(new CustomEvent<ElementContextDetail>(ELEMENT_CONTEXT_EVENT, { detail }))
  if (detail.taken) return true
  const key = elementDraftKey(session)
  const current = loadJsonDraft(key, host, isElementAttachmentList, [])
  saveJsonDraft(key, host, addElementAttachment(current, attachment), (items) => items.length === 0)
  return false
}
