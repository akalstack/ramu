/**
 * Plain words for the operating system's errors (ENOENT, EACCES, ECONNREFUSED…) that reach a person through a host's
 * answer, so the desktop and the phone never show a raw system error as the headline. The host sends the code beside
 * its message where it can; older hosts and other transports only have the message, whose Node form starts with it.
 */

/** What went wrong, whatever the exact system words. */
export type SystemErrorKind =
  'missing' | 'denied' | 'folder' | 'exists' | 'busy' | 'full' | 'tooLarge' | 'binary' | 'offline' | 'unknown'

const CODE_KINDS: Readonly<Record<string, SystemErrorKind>> = {
  ENOENT: 'missing',
  // A parent in the path is a file now, so the path names nothing.
  ENOTDIR: 'missing',
  EACCES: 'denied',
  EPERM: 'denied',
  EROFS: 'denied',
  EISDIR: 'folder',
  EEXIST: 'exists',
  ENOTEMPTY: 'exists',
  EBUSY: 'busy',
  ETXTBSY: 'busy',
  ENOSPC: 'full',
  EDQUOT: 'full',
  EFBIG: 'tooLarge',
  ECONNREFUSED: 'offline',
  ECONNRESET: 'offline',
  ECONNABORTED: 'offline',
  ETIMEDOUT: 'offline',
  EHOSTUNREACH: 'offline',
  EHOSTDOWN: 'offline',
  ENETUNREACH: 'offline',
  ENETDOWN: 'offline',
  ENOTCONN: 'offline',
  EPIPE: 'offline',
  EAI_AGAIN: 'offline',
  ENOTFOUND: 'offline',
}

/** A system code as Node writes it: `ENOENT`, `EAI_AGAIN`. */
const CODE = /^E[A-Z][A-Z0-9_]{1,15}$/
/** The code a Node message starts with (`ENOENT: no such file…`) or names (`connect ECONNREFUSED 127.0.0.1:80`). */
const CODE_IN_MESSAGE = /(?:^|[\s(:])(E[A-Z][A-Z0-9_]{1,15})(?=[:\s,)]|$)/

const OFFLINE_WORDS =
  /did not answer in time|socket is not connected|connection (was )?(lost|closed|dropped)|not reachable|timed out|network request failed|Connection lost before the host answered/i

/** The message of a failure, without Electron's "Error invoking remote method" wrapper or an "Error: " prefix. */
export function systemErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof (error as { message?: unknown } | null)?.message === 'string'
          ? (error as { message: string }).message
          : ''
  return raw
    .replace(/^Error invoking remote method '[^']+': /, '')
    .replace(/^(Error|TypeError|SystemError):\s*/, '')
    .trim()
}

/** The system code a failure carries, from its `code` when the host sent one, else from its message; null for none. */
export function systemErrorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && CODE.test(code)) return code
  const message = systemErrorMessage(error)
  const found = CODE_IN_MESSAGE.exec(message)?.[1]
  if (found && CODE_KINDS[found]) return found
  // Any other code only where Node puts it, at the start, so a word such as "EOF" in a sentence is not taken for one.
  return /^(E[A-Z][A-Z0-9_]{1,15}): /.exec(message)?.[1] ?? null
}

/** The path a Node message names (`stat '/a/b.svg'`), or null. */
function systemErrorPath(error: unknown): string | null {
  const path = (error as { path?: unknown } | null)?.path
  if (typeof path === 'string' && path) return path
  return /, \w+ '([^']+)'(?: -> '[^']+')?$/.exec(systemErrorMessage(error))?.[1] ?? null
}

/** What kind of trouble a failure is: by its system code, else by the words hosts use for the same cases. */
export function systemErrorKind(error: unknown): SystemErrorKind {
  const reason = error as { ambiguous?: unknown; notSent?: unknown } | null
  if (reason?.ambiguous === true || reason?.notSent === true) return 'offline'
  const code = systemErrorCode(error)
  if (code && CODE_KINDS[code]) return CODE_KINDS[code]
  const message = systemErrorMessage(error)
  if (/\bbinary file\b/i.test(message)) return 'binary'
  // The third is a host from before large answers went in parts, for a file its own limit lets through.
  if (/too large to (?:open|send|read)\b|larger than [\d.]+ ?[KMG]B|must be smaller than/i.test(message))
    return 'tooLarge'
  if (/no such file|does not exist|no longer exists/i.test(message)) return 'missing'
  if (OFFLINE_WORDS.test(message)) return 'offline'
  return 'unknown'
}

/** The last part of a path, which is what a person recognises. */
const baseName = (path: string) =>
  path
    .replace(/[/\\]+$/, '')
    .split(/[/\\]/)
    .at(-1) || path

/** Plain copy in English (translated where it is drawn), its values, and the raw words for a Details disclosure. */
export interface PlainSystemError {
  text: string
  values: Record<string, string>
  detail: string
}

/**
 * Plain words for a failure that is a raw system error, or null when it is not one, such as a host's own sentence,
 * which already reads well. Only the file name appears, never the absolute path; the raw text is the detail.
 */
export function plainSystemError(error: unknown): PlainSystemError | null {
  const detail = systemErrorMessage(error)
  const code = systemErrorCode(error)
  if (!code) return null
  const path = systemErrorPath(error)
  const name = path ? baseName(path) : ''
  const named = (withName: string, without: string): PlainSystemError =>
    name ? { text: withName, values: { '0': name }, detail } : { text: without, values: {}, detail }
  switch (CODE_KINDS[code] ?? 'unknown') {
    case 'missing':
      return named(
        '“{0}” no longer exists. It may have been moved or deleted.',
        'That file or folder no longer exists.',
      )
    case 'denied':
      return named(
        'Ramu doesn’t have permission to use “{0}” on the host.',
        'Ramu doesn’t have permission to do that on the host.',
      )
    case 'folder':
      return named('“{0}” is a folder, not a file.', 'That is a folder, not a file.')
    case 'exists':
      return named('“{0}” already exists.', 'That file or folder already exists.')
    case 'busy':
      return named(
        '“{0}” is in use by another program. Try again in a moment.',
        'A file is in use by another program. Try again in a moment.',
      )
    case 'full':
      return { text: 'The host’s disk is full. Free some space, then try again.', values: {}, detail }
    case 'tooLarge':
      return named('“{0}” is too large.', 'That file is too large.')
    case 'offline':
      return { text: 'Can’t reach the host. Check that it’s online, then try again.', values: {}, detail }
    default:
      return { text: 'Something went wrong on the host.', values: {}, detail }
  }
}

/** Why a file tab cannot show its file. */
export type FileProblemKind = 'missing' | 'denied' | 'folder' | 'tooLarge' | 'binary' | 'offline' | 'unknown'

/** A file viewer's headline and one line under it, in English and translated where drawn. `{0}` is the host's name. */
const FILE_PROBLEM_COPY: Readonly<Record<FileProblemKind, { title: string; body: string }>> = {
  missing: {
    title: 'This file was deleted',
    body: 'It was moved or deleted. It opens again here if it comes back.',
  },
  denied: {
    title: 'Ramu can’t read this file',
    body: 'The host doesn’t give Ramu permission to open it. Change its permissions there, then retry.',
  },
  folder: { title: 'This is a folder', body: 'Folders open in the file tree.' },
  tooLarge: { title: 'This file can’t be shown here', body: 'It’s too large to open in Ramu.' },
  binary: { title: 'This file can’t be shown here', body: 'Ramu has no viewer for this kind of file.' },
  offline: { title: 'Can’t reach {0}', body: 'Check that it’s online, then retry.' },
  unknown: { title: 'This file couldn’t be opened', body: 'Try again, or see the details.' },
}

/** What a file tab offers for its problem: open the deletion in Changes, restore it, show a folder, retry or close. */
export type FileProblemAction = 'viewChange' | 'restore' | 'reveal' | 'retry' | 'close'

/** The plain state a file tab shows instead of a raw error. */
export interface FileProblemView {
  kind: FileProblemKind
  /** English, translated where drawn, with `values`. */
  title: string
  body: string
  values: Record<string, string>
  actions: FileProblemAction[]
  /** The host's own words for a Details disclosure, or null when they would only repeat the path. */
  detail: string | null
}

/**
 * Turns a failed file read into the state its tab shows. `change` is the file's Git status entry, when Git knows it: a
 * file deleted from the working tree can be viewed in Changes and, while the index still has it, restored.
 */
export function fileProblemView(
  error: unknown,
  context: { hostName: string; change?: { staged: string | null; unstaged: string | null } | null },
): FileProblemView {
  const { kind, detail } = fileProblem(error)
  const copy = FILE_PROBLEM_COPY[kind]
  const change = context.change
  const actions: FileProblemAction[] =
    kind === 'missing'
      ? [
          ...(change?.unstaged === 'deleted' || change?.staged === 'deleted' ? (['viewChange'] as const) : []),
          ...(change?.unstaged === 'deleted' ? (['restore'] as const) : []),
          'close',
        ]
      : kind === 'folder'
        ? ['reveal', 'close']
        : kind === 'offline'
          ? ['retry']
          : // Nothing is wrong with the file: its page offers another app or a download instead.
            kind === 'tooLarge' || kind === 'binary'
            ? []
            : canPass(error)
              ? ['retry', 'close']
              : ['close']
  return {
    kind,
    title: copy.title,
    body: kind === 'unknown' && !actions.includes('retry') ? 'See the details for why.' : copy.body,
    values: kind === 'offline' ? { '0': context.hostName } : {},
    actions,
    detail: (kind === 'unknown' || kind === 'denied') && detail ? detail : null,
  }
}

/** Whether reading the file again can go better: a system error or a busy file passes, a host's plain refusal does not. */
const canPass = (error: unknown) =>
  systemErrorCode(error) !== null || /try again|retry|timed? ?out|still being written/i.test(systemErrorMessage(error))

/** Why a file could not be read, and the raw words for Details when they say more than the headline. */
function fileProblem(error: unknown): { kind: FileProblemKind; detail: string } {
  const kind = systemErrorKind(error)
  const detail = systemErrorMessage(error)
  return {
    kind:
      kind === 'missing' ||
      kind === 'denied' ||
      kind === 'folder' ||
      kind === 'tooLarge' ||
      kind === 'binary' ||
      kind === 'offline'
        ? kind
        : 'unknown',
    detail,
  }
}
