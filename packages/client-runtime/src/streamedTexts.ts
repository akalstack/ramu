import type { TextAppend } from '@ramu/contracts'

/** More than the host remembers per connection, so a text the host sends a delta for is always still here. */
const KEPT = 256

const isAppend = (value: unknown): value is TextAppend =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as TextAppend).from === 'number' &&
  typeof (value as TextAppend).text === 'string' &&
  typeof (value as TextAppend).tail === 'string'

/**
 * The text of each streaming reply this connection was last sent, so an update that carries only what it added (see
 * `TextAppend`) is handed on whole: every listener still sees the full event, as without deltas.
 */
export class StreamedTexts {
  private readonly texts = new Map<string, string>()

  /** A new stream from the host: nothing sent on an earlier one is a base for the next delta. */
  clear(): void {
    this.texts.clear()
  }

  /**
   * The `agent:event` payload as the host meant it, or null when it adds to a text this connection does not have; the
   * caller then reads the thread again rather than show a reply with a piece missing.
   */
  expand(payload: unknown): unknown {
    if (!payload || typeof payload !== 'object') return payload
    const { sessionId, seq, event, append, ...rest } = payload as {
      sessionId?: unknown
      seq?: unknown
      event?: { kind?: unknown; text?: unknown }
      append?: unknown
    }
    if (typeof sessionId !== 'string' || typeof seq !== 'number' || !event || typeof event !== 'object') return payload
    if (event.kind !== 'text' && event.kind !== 'thinking') return payload
    const key = `${sessionId}\0${seq}`
    if (append === undefined) {
      if (typeof event.text === 'string') this.keep(key, event.text)
      return payload
    }
    const before = this.texts.get(key)
    if (!isAppend(append) || before === undefined || before.length !== append.from || !before.endsWith(append.tail))
      return null
    const text = before + append.text
    this.keep(key, text)
    return { ...rest, sessionId, seq, event: { ...event, text } }
  }

  private keep(key: string, text: string): void {
    this.texts.delete(key)
    this.texts.set(key, text)
    if (this.texts.size > KEPT) this.texts.delete(this.texts.keys().next().value!)
  }
}
