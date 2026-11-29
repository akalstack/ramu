import { putBackUnsent } from '@ramu/shared/outbox'
import { fileContextKey } from '@ramu/shared/chat/fileContext'
import type { Attachment, FileContext } from '@ramu/shared/types'

/** What one send took from a message box. */
export interface UnsentDraft {
  text: string
  attachments: Attachment[]
  context: FileContext[]
  mentions: { file: { repoId: string; path: string }; insertion: string; token?: string }[]
}

function merged<T>(first: T[], then: T[], keyOf: (value: T) => string): T[] {
  const keys = new Set(first.map(keyOf))
  return [...first, ...then.filter((value) => !keys.has(keyOf(value)))]
}

/** A failed send back in its box, above whatever was written there since. */
export const withUnsent = (now: UnsentDraft, unsent: UnsentDraft): UnsentDraft => ({
  text: putBackUnsent(now.text, unsent.text),
  attachments: merged(unsent.attachments, now.attachments, (file) => file.id),
  context: merged(unsent.context, now.context, fileContextKey),
  mentions: merged(unsent.mentions, now.mentions, (mention) => mention.token ?? mention.insertion),
})

/** Message boxes on screen by draft key, so a failed send finds its own after its screen was left and opened again. */
const boxes = new Map<string, (unsent: UnsentDraft) => void>()

export function registerBox(key: string, takeBack: (unsent: UnsentDraft) => void): () => void {
  boxes.set(key, takeBack)
  return () => {
    if (boxes.get(key) === takeBack) boxes.delete(key)
  }
}

function read<T>(saved: string | undefined): T[] {
  try {
    const value: unknown = JSON.parse(saved ?? '[]')
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

/** Returns a failed send to the box on screen for its draft, or else to that saved draft. */
export function returnUnsent(
  key: string,
  unsent: UnsentDraft,
  drafts: () => Readonly<Record<string, string>>,
  setDraft: (key: string, text: string) => void,
): void {
  const box = boxes.get(key)
  if (box) return box(unsent)
  const saved = drafts()
  const next = withUnsent(
    {
      text: saved[key] ?? '',
      attachments: read(saved[`${key}:attachments`]),
      context: read(saved[`${key}:context`]),
      mentions: read(saved[`${key}:mentions`]),
    },
    unsent,
  )
  setDraft(key, next.text)
  for (const part of ['attachments', 'context', 'mentions'] as const)
    if (next[part].length) setDraft(`${key}:${part}`, JSON.stringify(next[part]))
}
