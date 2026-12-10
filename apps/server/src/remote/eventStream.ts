import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import type { PushEvents } from '@ramu/shared/api'
import type { TextAppend } from '@ramu/contracts'
import type { EventSink } from './socket'

/**
 * A reply's text event, which streams as the same row sent again with more text: `key` names the row, `to` is its text's
 * length now, and `delta` the event as only what was added since the text of length `from`, for a connection that has
 * that text (see `EventSink.writeStreamed`).
 */
export interface StreamedText {
  key: string
  to: number
  from?: number
  delta?: string
}

/** Rows whose text the clients were last sent, newest last; a reply streams into one row, so a few hundred is plenty. */
const SENT_TEXTS = 256
const sentTexts = new Map<string, string>()
/** Characters before the added text a delta repeats, so a client holding some other text of that length notices. */
const TAIL = 8

const eventMessage = (channel: string, payload: unknown) => `data: ${JSON.stringify({ channel, payload })}\n\n`

/**
 * An event as clients are sent it, written out once for all of them, and once more without a tool's large pictures
 * and long output when it has any, for the clients that read those only when their row is opened.
 */
export function eventMessages(
  channel: string,
  payload: unknown,
): { message: string; later?: string; streamed?: StreamedText } {
  const message = eventMessage(channel, payload)
  if (channel !== 'agent:event') return { message }
  const { sessionId, event, seq, ...rest } = payload as PushEvents['agent:event']
  // Without its place in the thread there is nothing to ask for later.
  if (seq === undefined) return { message }
  if ((event.kind === 'text' || event.kind === 'thinking') && typeof event.text === 'string') {
    const key = `${sessionId}\0${seq}`
    const before = sentTexts.get(key)
    sentTexts.delete(key)
    sentTexts.set(key, event.text)
    if (sentTexts.size > SENT_TEXTS) sentTexts.delete(sentTexts.keys().next().value!)
    if (before === undefined || before.length >= event.text.length || !event.text.startsWith(before))
      return { message, streamed: { key, to: event.text.length } }
    const append: TextAppend = { from: before.length, text: event.text.slice(before.length), tail: before.slice(-TAIL) }
    return {
      message,
      streamed: {
        key,
        to: event.text.length,
        from: before.length,
        delta: eventMessage(channel, { ...rest, sessionId, seq, event: { ...event, text: '' }, append }),
      },
    }
  }
  const without = withoutToolPictures(sessionId, seq, event)
  return without === event
    ? { message }
    : { message, later: eventMessage(channel, { sessionId, event: without, seq, ...rest }) }
}

/** Backpressure is not a failed send, but an ended transport must never receive another event. */
export function writeEvent(
  sink: EventSink & { readonly writableEnded?: boolean },
  chunk: string,
  later?: string,
  streamed?: StreamedText,
): boolean {
  if (sink.destroyed || sink.writableEnded) return false
  try {
    if (streamed && sink.writeStreamed) sink.writeStreamed(chunk, streamed)
    else if (later !== undefined && sink.writeLater) sink.writeLater(chunk, later)
    else sink.write(chunk)
    return !sink.destroyed && !sink.writableEnded
  } catch {
    sink.destroy()
    return false
  }
}
