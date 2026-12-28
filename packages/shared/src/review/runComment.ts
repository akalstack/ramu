import { withHiddenContext } from '../chat/visibleMessage'
import type { ChangeFile } from '../types/review'

/** Paths named in the note; a run can touch thousands, and the agent can read the rest from the checkout. */
const NAMED_FILES = 100

/**
 * A comment about a whole run, as the agent gets it: the person's words, and beside them which run they mean, so they are
 * not read as being about one file or line.
 */
export function runCommentMessage(note: string, files: readonly Pick<ChangeFile, 'repoName' | 'path' | 'status'>[]) {
  const named = files
    .slice(0, NAMED_FILES)
    .map((file) => `${file.status}: ${JSON.stringify(`${file.repoName}/${file.path}`)}`)
  const rest = files.length - named.length
  const context = [
    'This is a general comment on the changes recorded in one earlier run of this thread, not on one file or line. The files may have changed since: read them again before you change anything.',
    `That run changed ${files.length} ${files.length === 1 ? 'file' : 'files'}:`,
    ...named,
    ...(rest > 0 ? [`and ${rest} more`] : []),
  ].join('\n')
  return withHiddenContext(note, context)
}

/** What a host that takes only line comments answers when words come without any. */
export const NEEDS_LINE_COMMENTS = 'Select unsent comments first'
