import { matchesCommand } from './permissionApprovals'
import { randomUUID } from 'node:crypto'
import type { CanUseTool, Options, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path'
import { readFileSync, realpathSync } from 'node:fs'
import { isInside } from '../workspace/ramuFolder'
import { parseReads, readsOnly } from './autoCommandRules'
import type { AgentEvent, AgentQuestion, AgentSessionState, AgentSettings } from '@ramu/shared/types'
import { summarizeInput } from './toolSummaries'
import { toolApprovalBrief } from '@ramu/shared/approvalBrief'
import type { PendingRequest } from './types'
import type { ConnectorCalls } from './agentRunner'
import { mcpCallSkipsCard } from './toolApprovals'
import { claudeMcpCall, type OwnServers } from './ownServers'
import { redactKnownDeep } from './secretGuard'
import { capText } from './toolOutputCap'

/** What the permission callback needs from the service. */
export interface PermissionHost {
  settings: AgentSettings
  /** Requests waiting for the user's answer, keyed by request id. */
  pending: Map<string, PendingRequest>
  record(event: AgentEvent): void
  setState(state: AgentSessionState): void
  /** Ramu's own servers this session was given; without them no call is taken for one of Ramu's. */
  ownServers?: OwnServers
  /** A read-only helper: it may read, never write. */
  readOnly?: boolean
  /** The folder the session works in. */
  cwd?: string
  /** The roots of this host's projects, which the person already trusts as workspaces. */
  projectRoots?: () => string[]
  /** Whether a file is one of this thread's saved tool outputs, which Read and Grep open without a card. */
  savedOutput?: (path: string) => boolean
  /** The thread's scratchpad, where its file tools write without a card in every access mode. */
  scratchpad?: string
  /** Told of an MCP server call that Claude's reviewer left to the person in Auto. */
  escalate?: ConnectorCalls['escalate']
}

/**
 * Whether a command only reads, and every `cd` in it stays in the session's folder or one of this host's projects.
 * Claude's Auto reviewer asks about any `cd` before Git, since a folder's own Git configuration could run code; in a
 * project the person added to Ramu that is their own workspace, so a read there needs no card.
 */
export function readsInWorkspace(command: string, cwd: string, roots: readonly string[]): boolean {
  if (!readsOnly(command)) return false
  const segments = parseReads(command)
  if (!segments) return false
  const trusted = [cwd, ...roots]
  let at = cwd
  for (const words of segments) {
    if (words[0] !== 'cd') continue
    const target = words[1]
    if (!target || words.length > 2 || target.startsWith('~') || target === '-') return false
    at = resolve(at, target)
    const checkout = worktreeHome(at) ?? at
    if (!trusted.some((root) => isInside(root, at) || isInside(root, checkout))) return false
  }
  return true
}

/** The main checkout a linked Git worktree belongs to, read from its `.git` file, so a project's worktrees count as it. */
function worktreeHome(folder: string): string | undefined {
  for (let at = folder; ; at = dirname(at)) {
    try {
      const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(join(at, '.git'), 'utf8'))?.[1]
      const home = pointer && /^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(at, pointer.trim()))?.[1]
      return home ? realpathSync(home) : undefined
    } catch (error) {
      // A `.git` folder is a main checkout; anything else but a missing file means it is no worktree.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
    }
    if (dirname(at) === at) return undefined
  }
}

/**
 * Claude's tool output on its way to the model, in one hook: hooks run side by side on the original output and the
 * last rewrite wins, so redaction and the length cap must be the same rewrite. Every value Ramu knows is a secret
 * (saved API keys, `request_secret` answers) is redacted, and a Bash or PowerShell result past
 * the tool output budget keeps its head and tail, its whole text saved with `save` (a tool name and the text, returning
 * the file's path). It never asks; what runs is the access level's and Claude's own decision.
 */
export function toolOutputHooks(save?: (label: string, text: string) => string): NonNullable<Options['hooks']> {
  return {
    PostToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PostToolUse') return {}
            const redacted = redactKnownDeep(input.tool_response)
            const output = save && SHELL_TOOLS.has(input.tool_name) ? capShellOutput(redacted, save) : redacted
            return output === input.tool_response
              ? {}
              : { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, updatedToolOutput: output } }
          },
        ],
      },
    ],
  }
}

const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

/** A shell result (`{ stdout, stderr, … }`) with each long stream cut to the budget, or the same value when none is. */
function capShellOutput(response: unknown, save: (label: string, text: string) => string): unknown {
  if (!response || typeof response !== 'object' || Array.isArray(response)) return response
  const result = response as Record<string, unknown>
  let changed: Record<string, unknown> | undefined
  for (const stream of ['stdout', 'stderr'] as const) {
    const text = result[stream]
    if (typeof text !== 'string') continue
    const capped = capText(text, (full) => save(stream, full))
    if (capped !== null) (changed ??= { ...result })[stream] = capped
  }
  return changed ?? response
}

/** Several hook sets as one: each event keeps every set's matchers. */
export function claudeHooks(...sets: (Options['hooks'] | undefined)[]): Options['hooks'] {
  const merged: NonNullable<Options['hooks']> = {}
  for (const set of sets)
    for (const [event, matchers] of Object.entries(set ?? {}) as [keyof NonNullable<Options['hooks']>, never[]][])
      merged[event] = [...(merged[event] ?? []), ...matchers]
  return Object.keys(merged).length ? merged : undefined
}

/**
 * Whether an absolute path is in the scratchpad once links are followed, judged by its deepest existing folder, so a
 * link placed there cannot carry a write somewhere else.
 */
export function inScratchpad(scratchpad: string, path: string): boolean {
  if (!isAbsolute(path) || !isInside(scratchpad, normalize(path))) return false
  try {
    const root = realpathSync(scratchpad)
    let probe = normalize(path)
    for (;;) {
      try {
        return isInside(root, join(realpathSync(probe), relative(probe, normalize(path))))
      } catch {
        if (dirname(probe) === probe) return false
        probe = dirname(probe)
      }
    }
  } catch {
    return false
  }
}

/** Claude's file tools that may write in the scratchpad without a card. */
const SCRATCHPAD_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Read'])

/** Claude tools a read-only session may not use, even with full access, because each can change files. */
export const READ_ONLY_DENIED = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']

/** Claude tools a helper may not use: it does its one piece of work itself rather than start agents of its own. */
export const HELPER_DENIED = ['Agent', 'Task']

const READ_ONLY_COMMAND =
  'You are a read-only reviewer: commands may only read (ls, cat, grep, rg, find, git status, diff, log, show…), chained with `;`, `&&` or `|`. This one could change something or run a program, so it did not run: loops, `$(…)`, variables, writing redirects, `env`, `awk` and other interpreters are all refused. Run the plain reading command instead, or name the command in your findings for the lead to run.'

/**
 * A read-only session keeps Bash for commands that only read, decided before the call in every permission mode: a
 * read runs without asking, anything else is refused with the reason.
 */
export function readOnlyBashHooks(): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const command = (input.tool_input as { command?: unknown } | undefined)?.command
            const reads = typeof command === 'string' && readsOnly(command)
            return {
              hookSpecificOutput: {
                hookEventName: 'PreToolUse' as const,
                permissionDecision: reads ? ('allow' as const) : ('deny' as const),
                ...(reads ? {} : { permissionDecisionReason: READ_ONLY_COMMAND }),
              },
            }
          },
        ],
      },
    ],
  }
}

/** Claude's `canUseTool` hook: auto-allows Ramu's own tools, otherwise asks the user. */
export function createCanUseTool({
  settings,
  pending,
  record,
  setState,
  ownServers,
  readOnly,
  cwd,
  projectRoots,
  savedOutput,
  scratchpad,
  escalate,
}: PermissionHost): CanUseTool {
  return (
    toolName,
    toolInput,
    { signal, title, decisionReason, suggestions, suppressAlwaysAllowRule, blockedPath, toolUseID, mcpServer },
  ) =>
    new Promise<PermissionResult>((resolve) => {
      if (readOnly && READ_ONLY_DENIED.includes(toolName))
        return resolve({ behavior: 'deny', message: 'You are a read-only reviewer. Read files and report findings.' })
      if (readOnly && toolName === 'Bash')
        return resolve(
          typeof toolInput.command === 'string' && readsOnly(toolInput.command)
            ? { behavior: 'allow', updatedInput: toolInput }
            : { behavior: 'deny', message: READ_ONLY_COMMAND },
        )
      // The same rule every provider follows: Auto and Full trust Ramu's own server, a tool that asks the person itself
      // needs no second card, and MCP connector calls are asked for by their gateway. See toolApprovals.ts.
      const { server, tool } = claudeMcpCall(toolName, ownServers, mcpServer)
      if (mcpCallSkipsCard(settings.access, server, tool, toolInput)) {
        // In Auto, Claude asks here only for what its classifier does not allow.
        if (server === 'shared_mcp' && settings.access === 'auto') escalate?.(tool, toolInput)
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      }
      // A command that only reads inside the workspace needs no card in any mode, as on every other provider.
      if (
        toolName === 'Bash' &&
        cwd &&
        typeof toolInput.command === 'string' &&
        readsInWorkspace(toolInput.command, cwd, projectRoots?.() ?? [])
      )
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      // The scratchpad is the thread's own: writing there never needs the person, whatever the access mode.
      const writePath = SCRATCHPAD_TOOLS.has(toolName) ? (toolInput.file_path ?? toolInput.notebook_path) : undefined
      if (scratchpad && typeof writePath === 'string' && inScratchpad(scratchpad, writePath))
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      // A cut tool result names the file with the rest of it; reading that file is part of reading the result.
      const readPath = toolName === 'Read' ? toolInput.file_path : toolName === 'Grep' ? toolInput.path : undefined
      if (typeof readPath === 'string' && savedOutput?.(readPath))
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      // Full access runs as bypassPermissions, where Claude still calls this for its own checks (a path outside the
      // working directories, a settings ask rule). Full access means no prompts; a question or a plan still goes to the
      // person as usual.
      if (settings.access === 'full' && toolName !== 'AskUserQuestion' && toolName !== 'ExitPlanMode')
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      const requestId = randomUUID()
      pending.set(requestId, {
        kind: toolName === 'AskUserQuestion' ? 'question' : 'permission',
        input: toolInput,
        resolve,
      })
      // A withdrawn call closes its card as expired, so it never offers buttons nobody can answer.
      signal.addEventListener('abort', () => {
        if (pending.delete(requestId) && toolName !== 'AskUserQuestion')
          record({ kind: 'request-resolved', requestId, outcome: 'expired' })
      })
      if (toolName === 'AskUserQuestion') {
        record({ kind: 'question', requestId, questions: (toolInput.questions ?? []) as AgentQuestion[] })
      } else {
        record({
          kind: 'permission-request',
          requestId,
          ...(toolUseID ? { toolUseId: toolUseID } : {}),
          toolName,
          title: title ?? `Allow ${toolName}?`,
          detail: [decisionReason, summarizeInput(toolInput)].filter(Boolean).join('\n'),
          approvalOnceOnly: suppressAlwaysAllowRule,
          ...withBrief(toolApprovalBrief(toolName, toolInput)),
          approvalPatterns:
            toolName === 'Bash' && !blockedPath && typeof toolInput.command === 'string'
              ? [
                  ...new Set(
                    (suggestions ?? []).flatMap((update) =>
                      update.type === 'addRules' && update.behavior === 'allow'
                        ? update.rules.flatMap((rule) =>
                            rule.toolName === 'Bash' &&
                            rule.ruleContent &&
                            matchesCommand(rule.ruleContent, toolInput.command as string)
                              ? [rule.ruleContent]
                              : [],
                          )
                        : [],
                    ),
                  ),
                ]
              : undefined,
        })
      }
      setState('needs-input')
    })
}

const withBrief = (brief: ReturnType<typeof toolApprovalBrief>) => (brief ? { brief } : {})
