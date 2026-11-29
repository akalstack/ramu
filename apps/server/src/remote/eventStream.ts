import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import type { PushEvents } from '@ramu/shared/api'
import type { EventSink } from './socket'

const eventMessage = (channel: string, payload: unknown) => `data: ${JSON.stringify({ channel, payload })}\n\n`

/**
 * An event as clients are sent it, written out once for all of them, and once more without a tool's large pictures
 * and long output when it has any, for the clients that read those only when their row is opened.
 */
export function eventMessages(channel: string, payload: unknown): { message: string; later?: string } {
  const message = eventMessage(channel, payload)
  if (channel !== 'agent:event') return { message }
  const { sessionId, event, seq, ...rest } = payload as PushEvents['agent:event']
  // Without its place in the thread there is nothing to ask for later.
  if (seq === undefined) return { message }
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
): boolean {
  if (sink.destroyed || sink.writableEnded) return false
  try {
    if (later !== undefined && sink.writeLater) sink.writeLater(chunk, later)
    else sink.write(chunk)
    return !sink.destroyed && !sink.writableEnded
  } catch {
    sink.destroy()
    return false
  }
}
