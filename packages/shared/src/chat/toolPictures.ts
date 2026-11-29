// What tools returned, screenshots and long output, is most of a long thread's size, and little of it is ever looked
// at. A client that asks for it gets a reference in its place and reads the whole when its row is opened.
import type { AgentContent, AgentEvent } from '../types'
import { lineCount } from '@ramu/shared/chat/toolLog'

/** Smaller pictures stay in their event: a reference and a call would cost about as much. */
const MIN_CHARS = 8_192
/** Longer output keeps only its start. */
const MAX_TEXT = 2_000
const TEXT_START = 1_000
/** Clients read values out of JSON (what a preview found, for one), and the start of it would not parse. */
const JSON_TEXT = /^\s*[[{]/
const PREFIX = 'ramu-picture/'

/** One picture a tool returned. The call's own id keeps a reference from naming another event after a rewind. */
export interface ToolPicture {
  sessionId: string
  seq: number
  index: number
  toolUseId: string
}

const toolPictureUri = ({ sessionId, seq, index, toolUseId }: ToolPicture) =>
  PREFIX + [sessionId, String(seq), String(index), toolUseId].map(encodeURIComponent).join('/')

export const isToolPicture = (uri: string) => uri.startsWith(PREFIX)

export function parseToolPicture(uri: string): ToolPicture | null {
  if (!isToolPicture(uri)) return null
  const [sessionId, seq, index, toolUseId, ...rest] = uri.slice(PREFIX.length).split('/')
  if (!sessionId || !toolUseId || rest.length || !/^\d+$/.test(seq ?? '') || !/^\d+$/.test(index ?? '')) return null
  try {
    return {
      sessionId: decodeURIComponent(sessionId),
      seq: Number(seq),
      index: Number(index),
      toolUseId: decodeURIComponent(toolUseId),
    }
  } catch {
    return null
  }
}

/** The event with its large pictures and long output left out; the same object when it has none. */
export function withoutToolPictures(sessionId: string, seq: number, event: AgentEvent): AgentEvent {
  if ((event.kind !== 'tool-result' && event.kind !== 'tool-use') || !event.content) return event
  const { toolUseId, content } = event
  const result = event.kind === 'tool-result'
  const large = (item: AgentContent) =>
    item.type === 'image'
      ? !item.uri && (item.data?.length ?? 0) >= MIN_CHARS
      : result && item.type === 'text' && !item.more && item.text.length > MAX_TEXT && !JSON_TEXT.test(item.text)
  if (!content.some(large)) return event
  return {
    ...event,
    content: content.map((item, index) => {
      if (!large(item)) return item
      const reference = toolPictureUri({ sessionId, seq, index, toolUseId })
      if (item.type === 'text')
        return {
          ...item,
          text: item.text.slice(0, TEXT_START),
          more: reference,
          lines: lineCount(item.text),
        }
      if (item.type !== 'image') return item
      const { data: _data, ...rest } = item
      return { ...rest, uri: reference }
    }),
  }
}

const itemOf = (event: AgentEvent | undefined, { toolUseId, index }: ToolPicture) =>
  event && (event.kind === 'tool-result' || event.kind === 'tool-use') && event.toolUseId === toolUseId
    ? event.content?.[index]
    : undefined

/** The whole output a reference names; null when its event is another one now. */
export function toolTextOf(event: AgentEvent | undefined, reference: ToolPicture): string | null {
  const item = itemOf(event, reference)
  return item?.type === 'text' ? item.text : null
}

/** The picture a reference names, from the event it was left out of; null when that event is another one now. */
export function toolPictureOf(event: AgentEvent | undefined, picture: ToolPicture) {
  const item = itemOf(event, picture)
  return item?.type === 'image' && item.data ? { mimeType: item.mimeType, data: item.data } : null
}
