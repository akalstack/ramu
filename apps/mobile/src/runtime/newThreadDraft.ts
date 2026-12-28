import { prefillPrompt } from '@ramu/shared/promptLink'
import type { Attachment } from '@ramu/shared/types'
import { newComposerKey } from './composerDrafts'
import { encodeRouteChoice, routingSelectionKey, routingSnapshot, type PendingRouteChoice } from './routingDraft'

interface Drafts {
  drafts: Record<string, string>
  setDraft(key: string, text: string): void
}

const filesOf = (saved: string | undefined): Attachment[] => {
  try {
    const files: unknown = JSON.parse(saved ?? '[]')
    return Array.isArray(files) ? files : []
  } catch {
    return []
  }
}

/**
 * Puts a message back in New thread on `host`, under anything already waiting there, with Choose for me picked and the
 * repositories it may be for. `whole` is the message with what goes along unseen, sent once one is chosen.
 */
export function draftForNewThread(
  { drafts, setDraft }: Drafts,
  host: string,
  message: {
    typed: string
    whole: string
    attachments: readonly Attachment[]
    candidates: PendingRouteChoice['candidates']
  },
): void {
  const key = newComposerKey(host, null)
  const waiting = drafts[key]?.trim() ? drafts[key] : ''
  const text = waiting ? prefillPrompt(waiting, message.typed) : message.typed
  const files = [...filesOf(drafts[`${key}:attachments`]), ...message.attachments]
  const saved = { [key]: text, [`${key}:attachments`]: JSON.stringify(files) }
  for (const [name, value] of Object.entries(saved)) setDraft(name, value)
  setDraft(routingSelectionKey(host), JSON.stringify({ version: 1, auto: true, projectId: null }))
  setDraft(
    `${key}:routing-choice`,
    encodeRouteChoice({
      draft: routingSnapshot({ ...drafts, ...saved }, key),
      // What waited there joins the message, so what was sent no longer says it all.
      text: waiting ? text : message.whole,
      attachments: files.map((file) => file.id),
      context: [],
      candidates: message.candidates,
    }),
  )
}
