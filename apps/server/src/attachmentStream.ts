import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AttachmentStore } from './attachments'
import { sendFile } from './fileRange'

/** Where a player fetches a streamed attachment: `/attachments/stream/<token>`. */
export const ATTACHMENT_STREAM_PATH = '/attachments/stream/'

/**
 * Serves a video or audio attachment to a player, or any attachment to be saved, by its token, with byte ranges so the player can seek. Answers
 * only this path; returns false for any other request so the server goes on to its usual handling.
 */
export function serveAttachmentStream(
  req: IncomingMessage,
  res: ServerResponse,
  store: Pick<AttachmentStore, 'streamed'>,
): boolean {
  const path = (req.url ?? '').split('?')[0] ?? ''
  if (!path.startsWith(ATTACHMENT_STREAM_PATH) || (req.method !== 'GET' && req.method !== 'HEAD')) return false
  const file = store.streamed(path.slice(ATTACHMENT_STREAM_PATH.length))
  if (!file) {
    res.writeHead(404, { 'Cache-Control': 'no-store' }).end()
    return true
  }
  sendFile(req, res, { ...file, cache: 'private, max-age=1800' })
  return true
}
