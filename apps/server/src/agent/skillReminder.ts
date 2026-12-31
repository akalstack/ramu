import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk'
import type { AgentEvent } from '@ramu/shared/types'
import { programName, shellCommands } from '@ramu/shared/shellLine'

type Call = Extract<AgentEvent, { kind: 'tool-use' }>

/** Whether a call loads a skill Ramu learned; null while Skill learning is off. */
export type LoadsLearned = (call: Call) => boolean | null

/** A provider's own file tools: a stale read or an edit that did not match says nothing about how a task is done. */
const FILE_TOOLS = /^(?:read|edit|write|multiedit|notebookedit|glob|grep|ls|search|list|apply_patch|patch)$/i
const SEARCHES = new Set(['rg', 'grep', 'egrep', 'fgrep', 'ugrep', 'ag', 'fd', 'find', 'ls', 'which', 'test', 'diff'])
/** Checks fail while the work they check is under way. */
const CHECKS = /\b(?:tests?|spec|vitest|jest|pytest|rspec|playwright|tsc|typecheck|lint|eslint|prettier|check)\b/i
/** The person or Ramu refused or stopped it, which is no lesson about the tool. */
const REFUSED =
  /\b(?:denied|declined|rejected|refused|not allowed|permission|cancell?ed|interrupted|aborted|stopped)\b/i
/** Shell words that only prepare what follows them. */
const PREPARES = new Set(['cd', 'export', 'set', 'source', '.', 'echo', 'printf', 'mkdir', 'sleep', 'true'])

const commandOf = (call: Call): string | null => {
  if (!/^(?:bash|shell|terminal|execute|run_terminal_cmd)$/i.test(call.name) && call.toolKind !== 'execute') return null
  try {
    const input = JSON.parse(call.input ?? '') as { command?: unknown }
    if (typeof input.command === 'string') return input.command
  } catch {
    // A provider that gives the command as text.
  }
  return call.input || call.summary
}

/** What kind of call it is, such as `gh release`, so a failure and the call that then worked are matched; null: never counts. */
function kindOf(call: Call): string | null {
  const command = commandOf(call)
  if (command === null) return FILE_TOOLS.test(call.name) ? null : call.name
  if (CHECKS.test(command)) return null
  const first = shellCommands(command).find(({ words }) => words[0] && !PREPARES.has(programName(words[0])))
  if (!first) return null
  const [program, ...rest] = first.words
  const name = programName(program!)
  if (SEARCHES.has(name)) return null
  return [name, rest.find((word) => /^[a-z][\w:-]*$/i.test(word))].filter(Boolean).join(' ')
}

const REMINDER =
  'Before you finish, consider whether what you found out belongs in a learned skill (skill_update with fix: true). Saving nothing is fine, and your reply need not mention it.'

/**
 * Watches one turn for a sign that something was learned about how to do this kind of task: a tool that failed at least
 * twice and then worked, or a call that failed after a learned skill was loaded. It says so once a turn, and not after
 * the agent has saved a skill by itself. What it cannot tell for sure it leaves out: too few reminders are better than
 * many.
 */
export class SkillReminder {
  private failures = new Map<string, number>()
  private skillLoaded = false
  private done = false
  constructor(private readonly loadsLearned: LoadsLearned) {}

  /** The reminder when this finished call is the sign, else null. */
  ended(call: Call, failed: boolean, output: string): string | null {
    if (this.done) return null
    if (/skill_update/.test(`${call.name} ${call.summary}`)) {
      this.done = true
      return null
    }
    // Only what names a skill can load one.
    if (/ramu-|skill/i.test(`${call.name}\n${call.summary}\n${call.input ?? ''}`)) {
      const loads = this.loadsLearned(call)
      if (loads && !failed) {
        this.skillLoaded = true
        return null
      }
    }
    if (failed && REFUSED.test(output)) return null
    const kind = kindOf(call)
    if (kind === null) return null
    if (failed) {
      if (this.skillLoaded) return this.say('A step failed after you loaded a skill Ramu learned.', call)
      this.failures.set(kind, (this.failures.get(kind) ?? 0) + 1)
      return null
    }
    const before = this.failures.get(kind) ?? 0
    this.failures.delete(kind)
    return before >= 2 ? this.say('Something failed more than once and then worked.', call) : null
  }

  turnEnded(): void {
    this.failures = new Map()
    this.skillLoaded = false
    this.done = false
  }

  private say(why: string, call: Call): string | null {
    // Learning may have been turned off since the session started.
    if (this.loadsLearned(call) === null) return null
    this.done = true
    return `${why} ${REMINDER}`
  }
}

/** The reminder inside a message's text, marked so it does not read as the person's. */
export const reminderMessage = (reminder: string): string =>
  `<ramu-context>\nFrom Ramu, not from the person. ${reminder} Go on with your work.\n</ramu-context>`

/** The same for the other providers: their events as they come, and a way into the running turn that shows no message. */
export function watchForReminder(
  reminder: SkillReminder,
  tell: (message: string) => void,
): (event: AgentEvent) => void {
  const calls = new Map<string, Call>()
  return (event) => {
    if (event.kind === 'result') {
      calls.clear()
      reminder.turnEnded()
    } else if (event.kind === 'tool-use' && !event.agentId) calls.set(event.toolUseId, event)
    else if (event.kind === 'tool-result' && !event.running) {
      const call = calls.get(event.toolUseId)
      calls.delete(event.toolUseId)
      const said = call && reminder.ended(call, event.isError, event.summary)
      if (said) tell(reminderMessage(said))
    }
  }
}

/** Claude reads the reminder beside the result of the call that is the sign. */
export function skillReminderHooks(reminder: SkillReminder): NonNullable<Options['hooks']> {
  const ended: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PostToolUse' && input.hook_event_name !== 'PostToolUseFailure') return {}
    // A sub-agent's calls are its own; it saves no skills.
    if (input.agent_id) return {}
    const failed = input.hook_event_name === 'PostToolUseFailure'
    const { command, skill } = (input.tool_input ?? {}) as { command?: unknown; skill?: unknown }
    const summary = typeof command === 'string' ? command : typeof skill === 'string' ? skill : ''
    const said = reminder.ended(
      {
        kind: 'tool-use',
        toolUseId: input.tool_use_id,
        name: input.tool_name,
        summary,
        input: JSON.stringify(input.tool_input ?? {}),
      },
      failed,
      input.hook_event_name === 'PostToolUseFailure' ? (input.is_interrupt ? 'interrupted' : input.error) : '',
    )
    return said ? { hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext: said } } : {}
  }
  return {
    PostToolUse: [{ hooks: [ended] }],
    PostToolUseFailure: [{ hooks: [ended] }],
    Stop: [
      {
        hooks: [
          async () => {
            reminder.turnEnded()
            return {}
          },
        ],
      },
    ],
  }
}
