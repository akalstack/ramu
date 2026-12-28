export type MessageActionKind =
  'copy' | 'select-text' | 'quote' | 'aside' | 'quote-new' | 'start-thread' | 'fork' | 'edit' | 'undo'

export interface MessageActionEntry {
  kind: MessageActionKind
  label: string
  /** Dismiss the sheet before running when the action navigates or opens another sheet or alert. */
  afterDismiss?: boolean
}

export interface MessageActionContext {
  readOnly?: boolean
  offline?: boolean
  hasSession?: boolean
  inChat?: boolean
  canFork?: boolean
  canStartThread?: boolean
  /** The app opens the message as plain text to select from; the desktop selects in the message itself. */
  canSelectText?: boolean
}

export interface MessageActionTarget {
  text: string
  from: 'user' | 'assistant'
  seq?: number
  via?: string
}

/**
 * Actions available for a transcript message, in the order both apps list them:
 * host-dependent actions are hidden when the host is offline, there is no session yet, or the
 * viewer has read-only access; sequence-dependent actions are hidden on old or streaming transcripts.
 */
export function messageActionEntries(
  target: MessageActionTarget,
  context: MessageActionContext | null | undefined,
): MessageActionEntry[] {
  if (!target.text.trim()) return []
  const entries: MessageActionEntry[] = [{ kind: 'copy', label: 'Copy' }]
  if (!context) return entries
  if (context.canSelectText) entries.push({ kind: 'select-text', label: 'Select text', afterDismiss: true })

  const canMutateHost = !context.readOnly && !context.offline && !!context.hasSession
  if (!context.readOnly) {
    entries.push({ kind: 'quote', label: 'Quote in your message' })
    if (canMutateHost) {
      entries.push({ kind: 'aside', label: 'Ask a side question about this message', afterDismiss: true })
    }
  }

  entries.push({
    kind: 'quote-new',
    label: context.inChat ? 'Quote in new project' : 'Quote in new thread',
    afterDismiss: true,
  })

  if (target.from === 'assistant' && canMutateHost && target.seq !== undefined) {
    if (context.canStartThread) {
      entries.push({ kind: 'start-thread', label: 'Start a thread from this', afterDismiss: true })
    } else if (context.canFork) {
      entries.push({ kind: 'fork', label: 'Fork from here', afterDismiss: true })
    }
  }

  if (target.from === 'user' && canMutateHost && target.seq !== undefined) {
    if (!target.via) {
      entries.push({ kind: 'edit', label: 'Change message', afterDismiss: true })
    }
    entries.push({ kind: 'undo', label: 'Undo file changes from here', afterDismiss: true })
  }

  return entries
}

/** Whether the More (⋯) button has any actions beyond Copy to show in the sheet. */
export function hasMoreMessageActions(
  target: MessageActionTarget,
  context: MessageActionContext | null | undefined,
): boolean {
  return messageActionEntries(target, context).some((entry) => entry.kind !== 'copy')
}
