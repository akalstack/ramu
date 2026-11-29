// A tool's pictures (screenshots, mostly) are most of a long thread's size, and few are ever looked at. A client that
// asks for it gets each one as a reference and reads the picture when its row is opened.
import type { AgentEvent } from '../types'

/** Smaller pictures stay in their event: a reference and a call would cost about as much. */
const MIN_CHARS = 8_192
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

/** The event with each large picture as a reference; the same object when it has none. */
export function withoutToolPictures(sessionId: string, seq: number, event: AgentEvent): AgentEvent {
  if ((event.kind !== 'tool-result' && event.kind !== 'tool-use') || !event.content) return event
  const { toolUseId, content } = event
  const large = content.some((item) => item.type === 'image' && !item.uri && (item.data?.length ?? 0) >= MIN_CHARS)
  if (!large) return event
  return {
    ...event,
    content: content.map((item, index) => {
      if (item.type !== 'image' || item.uri || (item.data?.length ?? 0) < MIN_CHARS) return item
      const { data: _data, ...rest } = item
      return { ...rest, uri: toolPictureUri({ sessionId, seq, index, toolUseId }) }
    }),
  }
}

/** The picture a reference names, from the event it was left out of; null when that event is another one now. */
export function toolPictureOf(event: AgentEvent | undefined, picture: ToolPicture) {
  if (!event || (event.kind !== 'tool-result' && event.kind !== 'tool-use') || event.toolUseId !== picture.toolUseId)
    return null
  const item = event.content?.[picture.index]
  return item?.type === 'image' && item.data ? { mimeType: item.mimeType, data: item.data } : null
}
