import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { inScratchpad } from './permissions'
import { memorySize } from '@ramu/shared/resources'
import type { Scratchpads } from '../workspace/scratchpad'

/**
 * scratchpad_list: where the thread's scratchpad is, what it holds and how much room is left, so an agent can find a
 * script or log it wrote earlier and clear room before the cap. Reading and writing the files is the agent's own tools'.
 */
export function registerScratchpadTools(server: McpServer, scratchpads: Scratchpads, taskId: string): void {
  server.registerTool(
    'scratchpad_list',
    {
      description:
        "This thread's scratchpad: its folder (outside the repository, for helper scripts, logs, downloads and drafts), its files newest first with size and modified time, and how full it is against its cap. Read and write the files there with your own tools; you may write there in every access mode.",
      inputSchema: {},
    },
    async () => {
      try {
        const path = scratchpads.ensure(taskId)
        const listing = await scratchpads.list(taskId)
        const text = JSON.stringify({
          path,
          files: listing.files.map((file) => ({
            path: file.path,
            size: memorySize(file.bytes),
            modified: new Date(file.modifiedAt).toISOString(),
          })),
          count: listing.count,
          used: memorySize(listing.bytes),
          cap: listing.capBytes ? memorySize(listing.capBytes) : 'none',
          ...(listing.full ? { full: await scratchpads.fullMessage(taskId) } : {}),
        })
        return { content: [{ type: 'text' as const, text }] }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: (error as Error).message }] }
      }
    },
  )
}

/** How long a measured size stands before the next tool call measures again. */
const CAP_CHECK_MS = 15_000

/**
 * The scratchpad's cap for Claude: a file tool writing there once it is full is refused with what to do, and the first
 * call that leaves it full tells the agent once, until it has room again. Other providers learn it from scratchpad_list.
 */
export function scratchpadCapHooks(
  scratchpad: string,
  fullMessage: () => Promise<string | null>,
  now: () => number = Date.now,
): NonNullable<Options['hooks']> {
  let checked: { at: number; message: string | null } | null = null
  let told = false
  const current = async () => {
    if (!checked || now() - checked.at >= CAP_CHECK_MS) checked = { at: now(), message: await fullMessage() }
    return checked.message
  }
  const targetOf = (toolInput: unknown) => {
    const { file_path: file, notebook_path: notebook } = (toolInput ?? {}) as {
      file_path?: unknown
      notebook_path?: unknown
    }
    const path = file ?? notebook
    return typeof path === 'string' ? path : null
  }
  return {
    PreToolUse: [
      {
        matcher: 'Write|Edit|MultiEdit|NotebookEdit',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const path = targetOf(input.tool_input)
            if (!path || !inScratchpad(scratchpad, path)) return {}
            const message = await current()
            return message
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'deny' as const,
                    permissionDecisionReason: message,
                  },
                }
              : {}
          },
        ],
      },
    ],
    PostToolUse: [
      {
        matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PostToolUse') return {}
            // What just ran may have filled it: measure again rather than trust the last check.
            const path = targetOf(input.tool_input)
            if (input.tool_name === 'Bash' || (path && inScratchpad(scratchpad, path))) checked = null
            const message = await current()
            if (!message) {
              told = false
              return {}
            }
            if (told) return {}
            told = true
            return { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: message } }
          },
        ],
      },
    ],
  }
}
