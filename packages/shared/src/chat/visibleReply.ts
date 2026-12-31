import { embeddedFilesAsLinks } from '@ramu/shared/chat/fileEmbeds'
import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'

/** The line an agent ends a chat app reply with when someone introduced themselves, which Ramu alone reads. */
export const INTRODUCED = /^[ \t]*INTRODUCED[ \t]+(\d{1,3})[ \t]*:[ \t]*(\{.*\})[ \t]*$/gim
/** One still arriving at the end of a streaming reply. */
const PARTIAL_INTRODUCED = /(?:^|\n)[ \t]*INTRODUCED[ \t]+\d{1,3}[ \t]*:[^\n]*$/i

/**
 * A reply as the person reads it, without the marks an agent leaves in it for Ramu (cited notes and introductions), and
 * with a file it sends to a chat app as a link to it.
 */
export function visibleReply(text: string): string {
  const reply = embeddedFilesAsLinks(stripMemoryMarks(text))
  if (!/INTRODUCED/i.test(reply)) return reply
  const read = reply.replace(INTRODUCED, '').replace(PARTIAL_INTRODUCED, '')
  return read === reply ? reply : read.replace(/\n{3,}/g, '\n\n').trimEnd()
}
