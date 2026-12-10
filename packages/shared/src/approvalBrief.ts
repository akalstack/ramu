// The cards' content from what the asker knows: a new thread's facts, or a tool call's own input.
import type { AgentProvider, AgentSettings, ApprovalBrief, ApprovalFact } from './types'
import { ACCESS_LABELS } from './accessLabels'
import { clipText } from './text'
import {
  clipLines,
  COMMAND_TOOLS,
  DETAILS_MAX,
  FILE_TOOLS,
  firstParagraph,
  SUMMARY_LINES,
  SUMMARY_MAX,
} from './approvalCard'

const lineCount = (text: unknown) => (typeof text === 'string' && text ? text.split('\n').length : 0)

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/** A new thread's name when the agent gave none: its prompt's first line. */
export function threadTitleOf(prompt: string): string {
  const line =
    prompt
      .trim()
      .split('\n')[0]!
      .replace(/^#+\s*/, '')
      .trim() || 'New thread'
  return line.length > 60 ? `${clipText(line, 59).trimEnd()}…` : line
}

export interface ThreadStartLike {
  prompt: string
  title?: string
  /** The project's name as the person knows it. */
  project?: string
  checkout?: 'default' | 'current' | 'worktree'
  branch?: string
  bringChanges?: boolean
  readOnly?: boolean
  goal?: string
  checkWith?: 'test' | 'build'
}

/**
 * The card for threads an agent asks to start: one thread's title, project, checkout, model, access and goal, or the
 * list when there are several. `model` is the name to show, with its effort.
 */
export function threadStartBrief(
  threads: ThreadStartLike[],
  options: {
    model?: string
    effort?: string | null
    provider?: AgentProvider
    access?: AgentSettings['access']
    host?: string
  } = {},
): ApprovalBrief {
  const shared: ApprovalFact[] = [
    ...(options.host ? [{ kind: 'host' as const, text: options.host }] : []),
    ...(options.model
      ? [
          {
            kind: 'model' as const,
            text: [options.model, options.effort].filter(Boolean).join(' · '),
            ...(options.provider ? { provider: options.provider } : {}),
          },
        ]
      : []),
    ...(options.access ? [{ kind: 'access' as const, text: ACCESS_LABELS[options.access] }] : []),
  ]
  const projects = [...new Set(threads.map((entry) => entry.project).filter(Boolean))] as string[]
  const where = options.host ?? (projects.length === 1 ? projects[0] : undefined)
  if (threads.length === 1) {
    const entry = threads[0]!
    const goal = str(entry.goal)
    return {
      question: where
        ? { text: options.host ? 'Start a thread on {0}?' : 'Start a thread in {0}?', values: { '0': where } }
        : { text: 'Start a thread?' },
      subject: str(entry.title)?.trim() ?? threadTitleOf(entry.prompt),
      facts: [
        ...(entry.project ? [{ kind: 'project' as const, text: entry.project }] : []),
        ...checkoutFacts(entry),
        ...shared,
        ...(entry.checkWith
          ? [{ kind: 'check' as const, text: entry.checkWith === 'test' ? 'Checks with tests' : 'Checks with build' }]
          : []),
      ],
      summary: goal ? clipLines(goal, SUMMARY_MAX) : firstParagraph(entry.prompt),
      details: clipText(entry.prompt, DETAILS_MAX),
      detailsAs: 'markdown',
    }
  }
  return {
    question: where
      ? {
          text: options.host ? 'Start {0} threads on {1}?' : 'Start {0} threads in {1}?',
          values: { '0': String(threads.length), '1': where },
        }
      : { text: 'Start {0} threads?', values: { '0': String(threads.length) } },
    facts: [...(projects.length > 1 ? projects.map((text) => ({ kind: 'project' as const, text })) : []), ...shared],
    summary: threads
      .map((entry) => `- **${str(entry.title)?.trim() ?? threadTitleOf(entry.prompt)}**`)
      .slice(0, SUMMARY_LINES)
      .join('\n')
      .concat(threads.length > SUMMARY_LINES ? '\n- …' : ''),
    details: clipText(
      threads
        .map(
          (entry) =>
            `### ${str(entry.title)?.trim() ?? threadTitleOf(entry.prompt)}\n\n${[
              entry.project && `Project: ${entry.project}`,
              entry.goal && `Goal: ${entry.goal}`,
            ]
              .filter(Boolean)
              .join(' · ')}\n\n${entry.prompt}`,
        )
        .join('\n\n'),
      DETAILS_MAX,
    ),
    detailsAs: 'markdown',
  }
}

function checkoutFacts(entry: ThreadStartLike): ApprovalFact[] {
  if (entry.readOnly) return [{ kind: 'checkout', text: 'Read-only' }]
  const facts: ApprovalFact[] = []
  if (entry.checkout === 'worktree' || entry.bringChanges) facts.push({ kind: 'checkout', text: 'Separate worktree' })
  else if (entry.checkout === 'current') facts.push({ kind: 'checkout', text: 'This checkout' })
  if (entry.branch) facts.push({ kind: 'branch', text: entry.branch })
  if (entry.bringChanges) facts.push({ kind: 'checkout', text: 'With uncommitted changes' })
  return facts
}

/** The card for a tool call an agent asks to make, from the tool's own input. */
export function toolApprovalBrief(toolName: string, input: Record<string, unknown>): ApprovalBrief | undefined {
  if (COMMAND_TOOLS.has(toolName) && str(input.command)) {
    const command = input.command as string
    return {
      command,
      ...(str(input.description) ? { summary: clipLines(input.description as string, SUMMARY_MAX) } : {}),
    }
  }
  const path = str(input.file_path) ?? str(input.notebook_path) ?? str(input.path)
  if (FILE_TOOLS.has(toolName) && path) {
    const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input]
    const added =
      toolName === 'Write' || toolName === 'write'
        ? lineCount(input.content)
        : edits.reduce((sum, edit) => sum + lineCount(edit.new_string ?? edit.new_source), 0)
    const removed = edits.reduce((sum, edit) => sum + lineCount(edit.old_string), 0)
    const shown =
      typeof input.content === 'string'
        ? input.content
        : edits
            .map((edit) =>
              [
                ...(typeof edit.old_string === 'string' ? edit.old_string.split('\n').map((line) => `- ${line}`) : []),
                ...(typeof (edit.new_string ?? edit.new_source) === 'string'
                  ? String(edit.new_string ?? edit.new_source)
                      .split('\n')
                      .map((line) => `+ ${line}`)
                  : []),
              ].join('\n'),
            )
            .filter(Boolean)
            .join('\n…\n')
    return {
      file: { path, ...(added ? { added } : {}), ...(removed ? { removed } : {}) },
      ...(shown ? { details: clipText(shown, DETAILS_MAX), detailsAs: 'code' as const } : {}),
    }
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName)
  if (mcp) {
    const [, server, tool] = mcp as unknown as [string, string, string]
    if (server === 'ramu' && tool === 'thread_start' && Array.isArray(input.threads) && input.threads.length)
      return threadStartBrief(input.threads as ThreadStartLike[], {
        ...(str(input.model) ? { model: input.model as string } : {}),
        ...(str(input.effort) ? { effort: input.effort as string } : {}),
        ...(input.access === 'edits' || input.access === 'auto' || input.access === 'full'
          ? { access: input.access }
          : {}),
        ...(str(input.host) ? { host: input.host as string } : {}),
      })
    return {
      question: { text: 'Use {0} from {1}?', values: { '0': tool, '1': server } },
      facts: [{ kind: 'server', text: server }],
      ...argumentsBrief(input),
    }
  }
  return Object.keys(input).length ? argumentsBrief(input) : undefined
}

/** A tool's arguments: its first few short values as the summary, and all of them as JSON. */
function argumentsBrief(input: Record<string, unknown>): Pick<ApprovalBrief, 'summary' | 'details' | 'detailsAs'> {
  const scalars = Object.entries(input)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value) && String(value).trim())
    .slice(0, SUMMARY_LINES)
    .map(([key, value]) => `**${key}:** ${clipText(String(value).replace(/\s+/g, ' '), 90)}`)
  return {
    ...(scalars.length ? { summary: scalars.join('  \n') } : {}),
    details: clipText(JSON.stringify(input, null, 2), DETAILS_MAX),
    detailsAs: 'code',
  }
}
