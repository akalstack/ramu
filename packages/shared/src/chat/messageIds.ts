/** A transcript event, or a row drawn from one, with the ids it carries. */
interface Named {
  kind: string
  agentId?: string
  messageId?: string
  mergedIds?: readonly string[]
}

/** A random UUID, never a credential. Native runtimes do not all expose `crypto.randomUUID`. */
export const newMessageId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (part) => {
    const n = Math.floor(Math.random() * 16)
    return (part === 'x' ? n : (n & 3) | 8).toString(16)
  })

/** The ids a transcript entry stands for: its own message's, and those of the messages taken with it. */
export function messageIds(entry: Named): string[] | undefined {
  if (entry.kind !== 'user' || !entry.messageId) return undefined
  return [entry.messageId, ...(entry.mergedIds ?? [])]
}
