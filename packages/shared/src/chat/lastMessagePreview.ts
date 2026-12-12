import type { AgentEvent } from '../types'
import { redactSecrets } from '../secrets'
import { replyPreview } from './replyPreview'
import { visibleMessage } from './visibleMessage'

/** How much of the latest message a chat's row is sent: one line, even on a wide window. */
export const LAST_MESSAGE_PREVIEW_CHARS = 140

/**
 * The latest message in a chat, as its row in the Chats section shows it under the title. The host builds it with the
 * thread list, so a row never reads the transcript for it.
 */
export interface LastMessagePreview {
  /** Who wrote it: the agent, the person, or someone else in a chat app's conversation. */
  by: 'agent' | 'person' | 'sender'
  /** One plain line with no Markdown, citations or credentials, at most `LAST_MESSAGE_PREVIEW_CHARS`; empty when only attachments came. */
  text: string
  /** The name of the person who wrote it in a chat app's group, when the app gave one. */
  sender?: string
  /** What came without words: a picture or another file. */
  attachment?: 'image' | 'file'
}

/** The kinds of events a preview can come from, for a reader that fetches only those. */
export const PREVIEW_EVENT_KINDS = ['text', 'content', 'user'] as const

const attachmentKind = (mimeTypes: readonly string[]): 'image' | 'file' | undefined =>
  mimeTypes.length ? (mimeTypes.every((type) => type.startsWith('image/')) ? 'image' : 'file') : undefined

const plain = (text: string) => replyPreview(redactSecrets(text), LAST_MESSAGE_PREVIEW_CHARS)

/**
 * The preview of one transcript event, or null when it is not a message of the conversation: a helper agent's, a report
 * or note from another thread or from Ramu, or a reply with nothing readable left once code and marks are taken out.
 */
export function lastMessagePreview(event: AgentEvent): LastMessagePreview | null {
  if ('agentId' in event && event.agentId) return null
  if (event.kind === 'text') {
    const text = plain(event.text)
    return text ? { by: 'agent', text } : null
  }
  if (event.kind === 'content') {
    const words = event.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(' ')
    const attachment = attachmentKind(
      event.content.flatMap((part) =>
        part.type === 'image' ? [part.mimeType] : part.type === 'resource' ? [part.mimeType ?? ''] : [],
      ),
    )
    const text = plain(words)
    return text || attachment ? { by: 'agent', text, ...(attachment ? { attachment } : {}) } : null
  }
  if (event.kind !== 'user') return null
  const from = event.from
  if (from && from.kind !== 'channel-message') return null
  const attachment = attachmentKind((event.attachments ?? []).map((file) => file.mimeType))
  const text = plain(from ? from.detail : visibleMessage(event.text))
  if (!text && !attachment) return null
  const extra = attachment ? { attachment } : {}
  if (!from || from.owner) return { by: 'person', text, ...extra }
  return { by: 'sender', text, ...(from.conversation && from.sender ? { sender: from.sender } : {}), ...extra }
}

/** The newest message among `events`, which are newest first. */
export function newestPreview(events: Iterable<AgentEvent>): LastMessagePreview | null {
  for (const event of events) {
    const preview = lastMessagePreview(event)
    if (preview) return preview
  }
  return null
}
