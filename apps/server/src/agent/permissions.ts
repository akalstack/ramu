import { matchesCommand } from './permissionApprovals'
import { randomUUID } from 'node:crypto'
import type { CanUseTool, HookCallback, Options, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { administratorCommand, productionDeploy } from './dangerousCommands'
import { dirname, join, resolve } from 'node:path'
import { readFileSync, realpathSync } from 'node:fs'
import { isInside, ramuFolder, realTarget } from '../workspace/ramuFolder'
import { parseCommand, readsOnly } from './autoCommandRules'
import type { AgentEvent, AgentQuestion, AgentSessionState, AgentSettings } from '@ramu/shared/types'
import { summarizeInput } from './toolSummaries'
import { toolApprovalBrief } from '@ramu/shared/approvalBrief'
import type { PendingRequest } from './types'
import { mcpCallSkipsCard } from './toolApprovals'
import { describeOutward } from '@ramu/shared/outwardActions'
import { containsKnownSecret, gitOutgoingReason, guardTool, redactKnownDeep } from './secretGuard'

/** What the permission callback needs from the service. */
export interface PermissionHost {
  settings: AgentSettings
  /** Requests waiting for the user's answer, keyed by request id. */
  pending: Map<string, PendingRequest>
  record(event: AgentEvent): void
  setState(state: AgentSessionState): void
  /** A read-only helper: it may read, never write. */
  readOnly?: boolean
  /** The folder the session works in, for Ramu's secret guard. */
  cwd?: string
  /** Tool use ids one of Ramu's policy hooks asked about; see `rememberPolicyAsks`. */
  policyAsks?: Set<string>
  /** The roots of this host's projects, which the person already trusts as workspaces. */
  projectRoots?: () => string[]
}

/**
 * Whether a command only reads, and every `cd` in it stays in the session's folder or one of this host's projects.
 * Claude's Auto reviewer asks about any `cd` before Git, since a folder's own Git configuration could run code; in a
 * project the person added to Ramu that is their own workspace, so a read there needs no card.
 */
export function readsInWorkspace(command: string, cwd: string, roots: readonly string[]): boolean {
  if (!readsOnly(command)) return false
  const segments = parseCommand(command.trim())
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
 * A production deploy asks whatever the access level allows. Bypass mode, Claude's own auto mode and a saved allow rule
 * never call `canUseTool` for such a command, so this hook turns the call into an ask, which then reaches it.
 */
export function alwaysAskHooks(): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const command = (input.tool_input as { command?: unknown } | undefined)?.command
            const reason = typeof command === 'string' ? productionDeploy(command) : null
            return reason
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'ask' as const,
                    permissionDecisionReason: reason,
                  },
                }
              : {}
          },
        ],
      },
    ],
  }
}

/**
 * Sending, posting, pushing, publishing or paying with a card number, a government ID number, a password, a token or a
 * private key in it asks the person at every access level, Full access and saved rules included: once it is out, it
 * cannot be taken back. Ramu's own tools and connector calls are checked where Ramu runs them.
 */
export function sensitiveOutwardHooks(): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse' || /^mcp__(ramu|shared_mcp)__/.test(input.tool_name)) return {}
            const toolInput = input.tool_input
            if (!toolInput || typeof toolInput !== 'object') return {}
            const action = describeOutward(input.tool_name, toolInput as Record<string, unknown>)
            return action?.sensitive.length
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'ask' as const,
                    permissionDecisionReason: `This sends sensitive data (${action.sensitive.map((found) => found.kind).join(', ')}) to ${action.destination}.`,
                  },
                }
              : {}
          },
        ],
      },
    ],
  }
}

/**
 * Ramu's guard against a prompt-injected agent taking the person's secrets, at every access level: reading a secret
 * file or the keychain, sending secrets or the environment out, reaching a host the project does not list, running a
 * script that changed since it was approved, committing or pushing sensitive data, or a fetch, search or connector call
 * that carries a saved secret asks first. Bypass mode and saved allow rules never call `canUseTool`, so the hook turns
 * the call into an ask. Tool output then has every value Ramu knows is a secret redacted before the model reads it.
 */
export function secretGuardHooks(cwd: string): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse' || /^mcp__(ramu|shared_mcp)__/.test(input.tool_name)) return {}
            const toolInput = (input.tool_input ?? {}) as Record<string, unknown>
            const reasons = [...(guardTool(input.tool_name, toolInput, cwd)?.reasons ?? [])]
            if (input.tool_name === 'Bash' && typeof toolInput.command === 'string') {
              const git = await gitOutgoingReason(toolInput.command, cwd)
              if (git) reasons.push(git)
            } else if (describeOutward(input.tool_name, toolInput) && containsKnownSecret(JSON.stringify(toolInput)))
              reasons.push('It sends a saved secret')
            return reasons.length
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'ask' as const,
                    permissionDecisionReason: `${reasons.join('. ')}.`,
                  },
                }
              : {}
          },
        ],
      },
    ],
    PostToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PostToolUse') return {}
            const redacted = redactKnownDeep(input.tool_response)
            return redacted === input.tool_response
              ? {}
              : { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, updatedToolOutput: redacted } }
          },
        ],
      },
    ],
  }
}

/**
 * Ramu's chat and threads with no project run `sudo` and `doas` only after the person sees the exact command, at every
 * access level, Full access included: such a command can change the whole computer, not just the files of a chore.
 */
export function administratorAskHooks(): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const command = (input.tool_input as { command?: unknown } | undefined)?.command
            const reason = typeof command === 'string' ? administratorCommand(command) : null
            return reason
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'ask' as const,
                    permissionDecisionReason: reason,
                  },
                }
              : {}
          },
        ],
      },
    ],
  }
}

const PROJECT_FOLDER_REFUSAL =
  'This file is in a project folder, which Ramu’s chat only reads. Start a thread in that project with thread_start to change it, so the change gets its own diff and undo.'

/**
 * Why Ramu's chat may not change `path`, or null: project and repository folders are read-only to it, the Ramu folder
 * never is (even when a project happens to contain it). Paths are compared with symbolic links resolved.
 */
export function projectFolderRefusal(path: unknown, cwd: string, roots: string[], ramu = ramuFolder()): string | null {
  if (typeof path !== 'string' || !path) return null
  const target = realTarget(resolve(cwd, path))
  if (isInside(realTarget(ramu), target)) return null
  return roots.some((root) => isInside(root, target)) ? PROJECT_FOLDER_REFUSAL : null
}

/** Claude's file-writing tools refuse project folders in Ramu's chat, in every access mode. */
export function projectFolderHooks(cwd: string, roots: () => string[]): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Edit|Write|MultiEdit|NotebookEdit',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const toolInput = (input.tool_input ?? {}) as { file_path?: unknown; notebook_path?: unknown }
            const reason = projectFolderRefusal(toolInput.file_path ?? toolInput.notebook_path, cwd, roots())
            return reason
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'deny' as const,
                    permissionDecisionReason: reason,
                  },
                }
              : {}
          },
        ],
      },
    ],
  }
}

/**
 * Ramu's policy hooks, with every call one of them turns into an ask remembered by its tool use id. Full access then
 * shows a card only for those calls, never for Claude's own checks such as a path outside the working directories.
 */
export function rememberPolicyAsks(
  asked: Set<string>,
  ...sets: (Options['hooks'] | undefined)[]
): NonNullable<Options['hooks']>[] {
  return sets.flatMap((set) =>
    set
      ? [
          {
            ...set,
            ...(set.PreToolUse
              ? {
                  PreToolUse: set.PreToolUse.map((matcher) => ({
                    ...matcher,
                    hooks: matcher.hooks.map((hook): HookCallback => async (input, toolUseID, options) => {
                      const output = await hook(input, toolUseID, options)
                      const specific = 'hookSpecificOutput' in output ? output.hookSpecificOutput : undefined
                      const id = toolUseID ?? (input as { tool_use_id?: string }).tool_use_id
                      if (id && specific?.hookEventName === 'PreToolUse' && specific.permissionDecision === 'ask')
                        asked.add(id)
                      return output
                    }),
                  })),
                }
              : {}),
          },
        ]
      : [],
  )
}

/** Several hook sets as one: each event keeps every set's matchers. */
export function claudeHooks(...sets: (Options['hooks'] | undefined)[]): Options['hooks'] {
  const merged: NonNullable<Options['hooks']> = {}
  for (const set of sets)
    for (const [event, matchers] of Object.entries(set ?? {}) as [keyof NonNullable<Options['hooks']>, never[]][])
      merged[event] = [...(merged[event] ?? []), ...matchers]
  return Object.keys(merged).length ? merged : undefined
}

/** Claude tools a read-only session may not use, even with full access, because each can change files. */
export const READ_ONLY_DENIED = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']

const READ_ONLY_COMMAND =
  'You are a read-only reviewer: commands may only read (ls, cat, grep, find, git status, diff, log, show…). This one could change something or run a program, so it did not run. Read the files instead, or name the command in your findings for the lead to run.'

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
  readOnly,
  cwd,
  policyAsks,
  projectRoots,
}: PermissionHost): CanUseTool {
  return (
    toolName,
    toolInput,
    { signal, title, decisionReason, suggestions, suppressAlwaysAllowRule, blockedPath, toolUseID },
  ) =>
    new Promise<PermissionResult>((resolve) => {
      if (readOnly && READ_ONLY_DENIED.includes(toolName))
        return resolve({ behavior: 'deny', message: 'You are a read-only reviewer. Read files and report findings.' })
      // A read-only reviewer never gets to secrets: the guard's asks are the lead's to make, with the person.
      const guarded = readOnly && cwd ? guardTool(toolName, toolInput, cwd) : null
      if (guarded)
        return resolve({
          behavior: 'deny',
          message: `${guarded.reasons.join('. ')}. A read-only reviewer does not read or send secrets; name it in your findings instead.`,
        })
      if (readOnly && toolName === 'Bash')
        return resolve(
          typeof toolInput.command === 'string' && readsOnly(toolInput.command)
            ? { behavior: 'allow', updatedInput: toolInput }
            : { behavior: 'deny', message: READ_ONLY_COMMAND },
        )
      // The same rule every provider follows: Auto and Full trust Ramu's own server, a tool that asks the person itself
      // needs no second card, and MCP connector calls are asked for by their gateway. See toolApprovals.ts.
      const ramuName = /^mcp__ramu__(.+)$/.exec(toolName)?.[1]
      const server = ramuName ? 'ramu' : /^mcp__shared_mcp__/.test(toolName) ? 'shared_mcp' : 'other'
      if (mcpCallSkipsCard(settings.access, server, ramuName ?? toolName, toolInput))
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      // Full access runs as bypassPermissions, where Claude still calls this for its own checks (a path outside the
      // working directories, a settings ask rule). Full access means no prompts, so only the asks Ramu's policy hooks
      // made reach the person; a question or a plan still goes to them as usual.
      if (
        settings.access === 'auto' &&
        toolName === 'Bash' &&
        cwd &&
        typeof toolInput.command === 'string' &&
        readsInWorkspace(toolInput.command, cwd, projectRoots?.() ?? [])
      )
        return resolve({ behavior: 'allow', updatedInput: toolInput })
      const fullAccessAsk = settings.access === 'full' && toolName !== 'AskUserQuestion' && toolName !== 'ExitPlanMode'
      if (fullAccessAsk && !policyAsks?.delete(toolUseID))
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
          toolName,
          title: title ?? `Allow ${toolName}?`,
          detail: [fullAccessAsk ? '' : decisionReason, summarizeInput(toolInput)].filter(Boolean).join('\n'),
          approvalOnceOnly: suppressAlwaysAllowRule || fullAccessAsk,
          ...withBrief(toolApprovalBrief(toolName, toolInput)),
          ...(fullAccessAsk ? { approvalFullAccess: { ...(decisionReason ? { reason: decisionReason } : {}) } } : {}),
          approvalPatterns:
            !fullAccessAsk && toolName === 'Bash' && !blockedPath && typeof toolInput.command === 'string'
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
