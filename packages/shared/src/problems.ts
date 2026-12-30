import { withoutEmails } from './providers/providers'
import { redactSecrets } from './secrets'

/**
 * The problem log: every moment a person had to work around Ramu (a stuck thread, a wrong limit, a crash), kept on the
 * host with what Ramu knew at the time, so an agent can read it and fix it the same day. Nothing here is uploaded.
 */
export const PROBLEM_CATEGORIES = [
  'stuck-thread',
  'wrong-limit',
  'unexpected-prompt',
  'disk',
  'lost-report',
  'crash',
  'slow',
  'other',
] as const
export type ProblemCategory = (typeof PROBLEM_CATEGORIES)[number]

/** English labels; clients show them through `t()`. */
export const PROBLEM_CATEGORY_LABEL: Record<ProblemCategory, string> = {
  'stuck-thread': 'Stuck thread',
  'wrong-limit': 'Wrong limit',
  'unexpected-prompt': 'Unexpected prompt',
  disk: 'Disk',
  'lost-report': 'Lost report',
  crash: 'Crash',
  slow: 'Slow',
  other: 'Other',
}

export type ProblemStatus = 'open' | 'fixed'
/** Who added the entry: the person, or one of the crash catchers. */
export type ProblemSource = 'person' | 'server' | 'renderer' | 'desktop' | 'phone'

/** The app that sends a report or a crash, so its version is kept beside the host's. */
export interface ProblemClient {
  kind: 'desktop' | 'phone'
  version: string
  build?: string
  platform?: string
}

export const PROBLEM_NOTE_MAX = 500
/** A screenshot's base64 PNG or JPEG, at most this many characters (about 6 MB of image). */
export const PROBLEM_SCREENSHOT_MAX = 8_000_000
export const PROBLEM_STACK_MAX = 20_000

/** At most this many messages of a phone's outbox go with a report. */
export const PROBLEM_OUTBOX_MAX = 50

/**
 * One message still on the reporting phone, without its words: enough to see from the host why it has not gone out
 * (its state, how often it went again, whether the thread already shows it).
 */
export interface ProblemOutboxEntry {
  id: string
  chatId: string
  kind: 'message' | 'chat'
  state: string
  mode: string
  held?: boolean
  once?: boolean
  resent?: number
  createdAt?: number
  failedAt?: number
  acceptedAt?: number
  error?: string
  /** Whether the thread on the phone already shows the message. */
  visible: boolean
}

/**
 * How long one screen of the phone took to open, in milliseconds from the tap. Numbers and the kind of screen only,
 * never a title.
 */
export interface ProblemOpening {
  screen: string
  at: number
  /** When it began to slide in, and when it stood still. */
  slide?: number
  settled?: number
  /** When a conversation's rows showed. */
  shown?: number
  /** The longest the app's code held everything up meanwhile. */
  held: number
  /** How many items the phone held of the conversation as it opened. */
  items?: number
}
/** The most openings a report takes. */
export const PROBLEM_OPENINGS_MAX = 40

export interface ProblemReportInput {
  note: string
  category: ProblemCategory
  threadId?: string
  /** Base64 image, without a data: prefix. */
  screenshot?: { data: string; type: 'image/png' | 'image/jpeg' }
  client: ProblemClient
  /** The reporting phone's outbox; a host that predates it ignores it. */
  outbox?: ProblemOutboxEntry[]
  /** How long its latest screens took to open; a host that predates it ignores it. */
  openings?: ProblemOpening[]
}

export interface ProblemCrashInput {
  source: Exclude<ProblemSource, 'person' | 'server'>
  message: string
  stack: string
  client: ProblemClient
}

/** Entries a host keeps; past it the oldest fixed ones go first, then the oldest open ones. */
export const PROBLEMS_KEPT = 300

export interface ProblemSummary {
  id: string
  /** When it was first reported. */
  at: number
  /** When it last happened: a repeated crash moves this, not `at`. */
  lastAt: number
  category: ProblemCategory
  note: string
  status: ProblemStatus
  source: ProblemSource
  /** How many times it happened; a crash with the same stack counts here instead of adding an entry. */
  count: number
  threadId?: string
  threadTitle?: string
  screenshot: boolean
  fixedAt?: number
  /** A commit hash or a link to the change that fixed it. */
  fixedIn?: string
  /** A crash's stack hash, which a repeat is matched by. */
  stackHash?: string
}

export interface ProblemVersions {
  server: string
  serverBuild: string
  client?: ProblemClient
  platform: string
  arch: string
}

/** What Ramu knew when the problem was reported. Every string in it has passed `redactDiagnostics`. */
export interface ProblemDiagnostics {
  collectedAt: number
  versions: ProblemVersions
  /** The end of the service's log, oldest first. */
  log: string[]
  /** Errors the service printed lately, oldest first. */
  errors: { at: number; text: string }[]
  stack?: string
  /** Each section is what its reader returned, or `{ error }` when it failed: one broken reader never loses the rest. */
  resources?: unknown
  disk?: unknown
  thread?: unknown
  runningThreads?: unknown
  queuedCommands?: unknown
  /** The messages still waiting on the reporting phone, without their words. */
  outbox?: ProblemOutboxEntry[]
  /** How long the reporting phone's latest screens took to open. */
  openings?: ProblemOpening[]
}

export interface Problem extends ProblemSummary {
  diagnostics: ProblemDiagnostics
}

/**
 * Redacts secrets and emails in every string of a JSON-like value, keys included: agents read it, and a service log can
 * name a provider login.
 */
export function redactDiagnostics<T>(value: T): T {
  const clean = (text: string) => withoutEmails(redactSecrets(text))
  const walk = (item: unknown, depth: number): unknown => {
    if (typeof item === 'string') return clean(item)
    if (!item || typeof item !== 'object' || depth > 30) return item
    if (Array.isArray(item)) return item.map((entry) => walk(entry, depth + 1))
    return Object.fromEntries(Object.entries(item).map(([key, entry]) => [clean(key), walk(entry, depth + 1)]))
  }
  return walk(value, 0) as T
}

/**
 * The part of a stack that names where it failed, the same across runs: line and column numbers, query strings and the
 * folder a build was installed in are left out, so one bug in two builds or two installs counts as one.
 */
export function normalizeStack(stack: string): string {
  return stack
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at ') || /@/.test(line))
    .slice(0, 8)
    .map((line) =>
      line
        .replace(/\?[^\s):]*/g, '')
        .replace(/:\d+(?::\d+)?/g, '')
        .replace(/(?:file:\/\/|https?:\/\/[^/\s]+)?(?:\/[^\s/():]+)*\/([^\s/():]+)/g, '$1')
        // A bundler's content hash in a chunk's name changes with every build.
        .replace(/-[A-Za-z0-9_]{8,}(\.[cm]?js)/g, '$1'),
    )
    .join('\n')
}

/** A short hash of the error's name, message head and normalized stack: the same crash hashes the same everywhere. */
export function stackHash(message: string, stack: string): string {
  const head = message
    .split('\n')[0]!
    .replace(/\d+/g, 'N')
    .replace(/(['"`]).*?\1/g, '$1…$1')
    .slice(0, 200)
  const text = `${head}\n${normalizeStack(stack)}`
  // FNV-1a, twice with different seeds for 64 bits: no crypto module on the phone, and collisions only merge counts.
  const fnv = (seed: number) => {
    let hash = seed
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(16).padStart(8, '0')
  }
  return fnv(0x811c9dc5) + fnv(0x01000193)
}

/** Newest first by when it last happened, open ones ahead of fixed ones on the same moment. */
export function sortProblems<T extends Pick<ProblemSummary, 'lastAt' | 'status'>>(problems: readonly T[]): T[] {
  return [...problems].sort((a, b) => b.lastAt - a.lastAt || (a.status === 'open' ? -1 : 1))
}

const json = (value: unknown, limit = 6000) => {
  const text = JSON.stringify(value, null, 2) ?? 'null'
  return text.length > limit ? `${text.slice(0, limit)}\n… (cut; problem_read has the rest)` : text
}

/** The markdown brief "Copy for an agent" gives: what happened, where, and the evidence, ready to paste into a thread. */
export function problemBrief(problem: Problem): string {
  const d = problem.diagnostics
  const when = new Date(problem.at).toISOString()
  const lines = [
    `# Ramu problem: ${PROBLEM_CATEGORY_LABEL[problem.category]}`,
    '',
    `> ${problem.note.replace(/\n/g, '\n> ')}`,
    '',
    `- Reported: ${when}${problem.count > 1 ? ` (happened ${problem.count} times, last ${new Date(problem.lastAt).toISOString()})` : ''}`,
    `- Source: ${problem.source}`,
    `- Status: ${problem.status}${problem.fixedIn ? ` (fixed in ${problem.fixedIn})` : ''}`,
    `- Problem id: ${problem.id} (read it in full with the problem_read tool)`,
    ...(problem.threadId ? [`- Thread: ${problem.threadTitle ?? ''} (${problem.threadId})`] : []),
    `- Versions: server ${d.versions.server} (${d.versions.serverBuild}), ${d.versions.platform}/${d.versions.arch}${
      d.versions.client
        ? `, ${d.versions.client.kind} ${d.versions.client.version}${d.versions.client.build ? ` build ${d.versions.client.build}` : ''}`
        : ''
    }`,
    '',
    'Find the cause in the Ramu repository and fix it. Add a test that fails without the fix.',
  ]
  const section = (title: string, body: string, lang = '') =>
    lines.push('', `## ${title}`, '', '```' + lang, body, '```')
  if (d.stack) section('Stack', d.stack)
  if (d.thread !== undefined) section('Thread', json(d.thread), 'json')
  if (d.errors.length)
    section('Recent errors', d.errors.map((e) => `${new Date(e.at).toISOString()} ${e.text}`).join('\n'))
  if (d.resources !== undefined) section('Resources', json(d.resources), 'json')
  if (d.queuedCommands !== undefined) section('Queued commands', json(d.queuedCommands, 2000), 'json')
  if (d.disk !== undefined) section('Disk', json(d.disk, 3000), 'json')
  if (d.runningThreads !== undefined) section('Running threads', json(d.runningThreads, 3000), 'json')
  if (d.outbox?.length) section('Phone outbox', json(d.outbox, 3000), 'json')
  if (d.openings?.length) section('Phone screen openings (ms from the tap)', json(d.openings, 4000), 'json')
  if (d.log.length) section('Service log (last 80 lines)', d.log.slice(-80).join('\n'))
  return lines.join('\n')
}

/** What the person asked to take off a problem log. */
export type ProblemClearing = { what: 'one' | 'fixed' | 'all'; ids: string[] }

/** The question before clearing: how many entries go, and from which host. */
export function problemClearingText(
  clearing: ProblemClearing,
  host: string,
  say: (text: string, values?: Record<string, string | number>) => string,
): { title: string; detail: string; confirm: string } {
  const detail = say('Their notes, diagnostics and screenshots are deleted. This can’t be undone.')
  const count = clearing.ids.length
  if (clearing.what === 'one')
    return {
      title: say('Remove this problem from {0}?', { 0: host }),
      detail: say('Its note, diagnostics and screenshot are deleted. This can’t be undone.'),
      confirm: say('Remove'),
    }
  if (clearing.what === 'fixed')
    return {
      title:
        count === 1
          ? say('Clear 1 fixed problem on {0}?', { 0: host })
          : say('Clear {0} fixed problems on {1}?', { 0: count, 1: host }),
      detail,
      confirm: say('Clear fixed'),
    }
  return {
    title:
      count === 1
        ? say('Clear 1 problem on {0}?', { 0: host })
        : say('Clear all {0} problems on {1}?', { 0: count, 1: host }),
    detail,
    confirm: say('Clear all'),
  }
}
