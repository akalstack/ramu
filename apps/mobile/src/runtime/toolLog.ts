import { toolOutputText, type ToolLogPart } from '@ramu/shared/chat/toolLog'

/** The whole of an output, its pieces left on the host read from there. Null when any of them cannot be. */
export async function readToolLog(
  parts: readonly ToolLogPart[],
  read: (reference: string) => Promise<string | null>,
): Promise<string | null> {
  try {
    const texts = await Promise.all(parts.map((part) => (part.more ? read(part.more) : part.text)))
    return texts.every((text) => text !== null) ? toolOutputText(texts.map((text) => ({ text }))) : null
  } catch {
    return null
  }
}
