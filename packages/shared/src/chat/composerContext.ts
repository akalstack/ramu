import type { FileContext } from '../types'

type FileRef = Pick<FileContext, 'repoId' | 'path'>

/** The files the person added to a message, each once, with any unsaved edits. Open tabs are never attached. */
export function buildComposerContext(
  files: FileRef[],
  readBuffer: (file: FileRef) => string | undefined,
): FileContext[] {
  const unique = new Map(files.map((file) => [`${file.repoId}\0${file.path}`, file]))
  return [...unique.values()].slice(0, 30).map((file) => ({
    ...file,
    source: 'mention',
    // The host takes no more than this and sends an excerpt anyway, so a huge unsaved buffer cannot fail the send.
    content: readBuffer(file)?.slice(0, 1_000_000),
  }))
}

/**
 * A message saved by an earlier version can carry the open tabs it attached by itself; sending it again leaves them
 * out, so a host that cannot take one of them still takes the message.
 */
export const withoutTabContext = (context: FileContext[] = []): FileContext[] =>
  context.filter((file) => file.source !== 'tab')
