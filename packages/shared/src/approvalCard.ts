// What an approval card shows, the same on the desktop and the phone: a plain question, the item's own name, a few
// facts as chips, a short summary, and the full request behind Show details.
// The phone loads this file as it is, so it imports only types.
import type { AgentEvent, ApprovalFact } from './types'

type PermissionEvent = Extract<AgentEvent, { kind: 'permission-request' }>

export type ApprovalIcon =
  | 'thread'
  | 'command'
  | 'file'
  | 'tool'
  | 'browser'
  | 'computer'
  | 'device'
  | 'pull-request'
  | 'deploy'
  | 'project'
  | 'host'
  | 'access'

export type ApprovalSummary =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'file'; path: string; added?: number; removed?: number }

export interface ApprovalView {
  icon: ApprovalIcon
  /** An English translation key with its values. */
  question: { text: string; values?: Record<string, string> }
  subject: string | null
  facts: ApprovalFact[]
  summary: ApprovalSummary | null
  details: { kind: 'markdown' | 'code'; text: string } | null
  /** Beside a command or file: what it is for, or why it asks, in a line or two. */
  reason: string | null
  /** What was approved, in one line, for the card once it is answered. */
  label: string
}

/** Fact kinds whose text is an English translation key rather than a name. */
export const TRANSLATED_FACTS: ReadonlySet<ApprovalFact['kind']> = new Set(['checkout', 'access', 'check'])

/**
 * Whether a card offers Always in this thread: the same request, or a production deploy, needs no card again until the
 * thread ends. Never for sensitive data, a new project or a host to link, which each need the person every time.
 */
export const approvalInThread = (
  event: Pick<PermissionEvent, 'hostLink' | 'projectLocation' | 'productionDeploy' | 'approvalKey' | 'outward'>,
) =>
  !event.hostLink &&
  !event.projectLocation &&
  (!!event.productionDeploy || (!!event.approvalKey && !event.outward?.sensitive.length))

/** Where an approval runs, for a card shown away from its thread: the host's name and the agent's folder. */
export const approvalWhere = (host: string, cwd: string | undefined) => [host, cwd].filter(Boolean).join(' · ')

export const SUMMARY_MAX = 280
export const SUMMARY_LINES = 3
export const DETAILS_MAX = 20_000

export const COMMAND_TOOLS = new Set(['Bash', 'bash', 'shell', 'command', 'execute', 'run_command'])
export const FILE_TOOLS = new Set([
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  'edit',
  'write',
  'apply_patch',
  'patch',
])

/** Ramu's own asks, by the name they pass: the icon and the plain question each card asks. */
const OWN_ASKS: Record<string, { icon: ApprovalIcon; question: string }> = {
  'background command': { icon: 'command', question: 'Run a background command?' },
  'ramu integrated browser': { icon: 'browser', question: 'Let this thread use the browser?' },
  'computer use': { icon: 'computer', question: 'Let this thread control this computer?' },
  'test device': { icon: 'device', question: 'Let this thread use a test device?' },
  'routine check': { icon: 'command', question: 'Let this routine run checks without asking?' },
  'moving files to the trash': { icon: 'file', question: 'Move files to the trash?' },
  'opening a pull request': { icon: 'pull-request', question: 'Open a pull request?' },
  'continuing in a new worktree': { icon: 'thread', question: 'Continue in a new worktree?' },
}

/** "starting a thread in ramu" → "Start a thread in ramu": Ramu's asks name what they do with a verb ending in -ing. */
const VERBS: Record<string, string> = {
  adding: 'Add',
  archiving: 'Archive',
  changing: 'Change',
  closing: 'Close',
  continuing: 'Continue',
  creating: 'Create',
  deleting: 'Delete',
  deploying: 'Deploy',
  editing: 'Edit',
  generating: 'Generate',
  installing: 'Install',
  linking: 'Link',
  making: 'Make',
  merging: 'Merge',
  moving: 'Move',
  opening: 'Open',
  posting: 'Post',
  publishing: 'Publish',
  pushing: 'Push',
  removing: 'Remove',
  running: 'Run',
  sending: 'Send',
  sharing: 'Share',
  starting: 'Start',
  updating: 'Update',
  using: 'Use',
  writing: 'Write',
}

/** At most `max` UTF-16 units, never cutting a character in two. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text
  let clipped = ''
  for (const char of text) {
    if (clipped.length + char.length > max) break
    clipped += char
  }
  return clipped
}

/** A request's gist in at most a few lines: its first paragraph of prose, headings left out. */
export function firstParagraph(text: string, max = SUMMARY_MAX): string {
  const paragraph =
    text
      .replace(/\r\n/g, '\n')
      .split(/\n\s*\n/)
      .map((part) =>
        part
          .split('\n')
          .filter((line) => !/^\s*#{1,6}\s/.test(line))
          .join('\n')
          .trim(),
      )
      .find(Boolean) ?? ''
  return clipLines(paragraph, max)
}

export function clipLines(text: string, max: number, lines = SUMMARY_LINES): string {
  const kept = text.split('\n').slice(0, lines).join('\n')
  const clipped = kept.length > max ? clip(kept, max).replace(/\s+\S*$/, '') : kept
  return clipped.length < text.trim().length ? `${clipped.trimEnd()}…` : clipped
}

/** What a permission request shows, from its brief when it has one and otherwise from its title and detail. */
export function approvalView(event: PermissionEvent): ApprovalView {
  const brief = event.brief ?? {}
  const asked = ownAsk(event)
  const command = brief.command ?? (COMMAND_TOOLS.has(event.toolName) ? event.approvalCommand : undefined)
  const isFile = !!brief.file || FILE_TOOLS.has(event.toolName)
  const mcp = /^mcp__(.+?)__(.+)$/.exec(event.toolName)
  const icon: ApprovalIcon = event.productionDeploy
    ? 'deploy'
    : event.projectLocation
      ? 'project'
      : event.hostLink
        ? 'host'
        : brief.question?.text.startsWith('Start ')
          ? 'thread'
          : command || COMMAND_TOOLS.has(event.toolName)
            ? 'command'
            : isFile
              ? 'file'
              : mcp
                ? 'tool'
                : (asked?.icon ?? 'access')
  const question =
    brief.question ??
    (event.asker
      ? { text: '{0} asks to use {1}', values: { '0': event.asker.name, '1': event.asker.server } }
      : null) ??
    (event.hostLink?.fromName
      ? {
          text: 'Let agents on {0} start threads on {1}?',
          values: { '0': event.hostLink.fromName, '1': event.hostLink.name },
        }
      : (asked?.question ?? { text: '{0}', values: { '0': event.title || `Allow ${event.toolName}?` } }))
  // The detail repeats a command or file the card already shows; what it says beyond that is the reason.
  const detail = event.detail?.trim() ?? ''
  const rest = [command, brief.file?.path].reduce<string>(
    (text, shown) => (shown && text.includes(shown) ? text.replace(shown, '').trim() : text),
    detail,
  )
  // The card shows a person's words and the call's values itself, as plain text.
  const summary: ApprovalSummary | null = event.asker
    ? null
    : command
      ? { kind: 'code', text: clipLines(command, 400) }
      : brief.file
        ? { kind: 'file', ...brief.file }
        : brief.summary
          ? { kind: 'text', text: brief.summary }
          : rest && !brief.details
            ? { kind: 'text', text: firstParagraph(rest) }
            : null
  const fullDetails = event.asker
    ? null
    : brief.details
      ? { kind: brief.detailsAs ?? 'markdown', text: brief.details }
      : command && command !== clipLines(command, 400)
        ? { kind: 'code' as const, text: command }
        : rest && summary?.kind === 'text' && summary.text !== rest
          ? { kind: 'markdown' as const, text: clip(rest, DETAILS_MAX) }
          : null
  // A command's or file's card also says why it asks, when the agent's detail said more than the command.
  const reason = command || brief.file ? (brief.summary ?? (rest ? firstParagraph(rest) : null)) : null
  return {
    icon,
    question,
    subject: brief.subject ?? event.asker?.tool ?? null,
    facts: brief.facts ?? [],
    summary,
    details: fullDetails,
    reason,
    label:
      brief.subject ??
      command?.split('\n')[0] ??
      brief.file?.path ??
      // Ramu's own asks are titled "Allow …?", which the question already says; a provider's title names the call.
      ((asked && summaryLine(summary)) || event.title),
  }
}

/** What a settled request was for, after a word such as "Allowed" that its "Allow …?" would repeat. */
export function settledApprovalSubject(
  { question, subject, label }: ApprovalView,
  say: (text: string, values?: Record<string, string>) => string,
): string {
  const named = (text: string) => text.replace(/^Allow (.+)\?$/s, '$1')
  return subject ? `${named(say(question.text, question.values)).replace(/\?$/, '')}: ${subject}` : named(label)
}

const summaryLine = (summary: ApprovalSummary | null) =>
  !summary ? '' : summary.kind === 'file' ? summary.path : clip(summary.text.split('\n')[0]!, 120)

/** Ramu's own asks carry their name in `toolName`: a known one gets its own question, an -ing one reads as a verb. */
function ownAsk(event: PermissionEvent): { icon: ApprovalIcon; question: ApprovalView['question'] } | null {
  if (!event.approvalOnceOnly || event.title !== `Allow ${event.toolName}?`) return null
  const name = event.toolName.trim()
  const known = OWN_ASKS[name.toLowerCase()]
  if (known) return { icon: known.icon, question: { text: known.question } }
  const [first, ...rest] = name.split(' ')
  const verb = VERBS[first!.toLowerCase()]
  if (!verb) return null
  const phrase = [verb, ...rest].join(' ')
  return {
    icon: /^Start\b.*\bthreads?\b/.test(phrase)
      ? 'thread'
      : /pull request/.test(phrase)
        ? 'pull-request'
        : /deploy/i.test(phrase)
          ? 'deploy'
          : 'access',
    question: { text: '{0}?', values: { '0': phrase } },
  }
}
