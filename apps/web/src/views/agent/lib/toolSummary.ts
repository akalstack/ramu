import { isViewImageTool, toolImageName } from './toolImage'
import { t as translate } from '../../../i18n'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { fileToolLine } from '@ramu/shared/chat/fileTools'
import { summarizeTools, toolFallbackLine } from '@ramu/shared/chat/toolSummary'
import { describeRamuTool, normalizeToolUse, ramuTool } from '@ramu/shared/chat/ramuTools'
import { toolIsRunning } from '@ramu/shared/chat/toolStatus'
import { type ToolResult, type ToolUse } from '../types'

/**
 * The headline for a tool the provider gave no title: tool search says what it looked for, and a tool whose summary is just its
 * JSON input shows its name instead. Null leaves the caller's usual "verb + summary" line.
 */
export function toolFallbackTitle(tool: ToolUse, running: boolean): string | null {
  return tool.title?.trim() ? null : toolFallbackLine(tool, running, translate)
}

/** A one-line summary of tool calls, like "Ran pnpm test, Read 3 files"; the phone builds the same line. */
export function describeTools(tools: ToolUse[], results: Map<string, ToolResult>, active: boolean, cwd = ''): string {
  return summarizeTools(
    tools.map((rawTool) => {
      const tool = normalizeToolUse(rawTool)
      const result = results.get(tool.toolUseId)
      const call = ramuTool(tool)
      const row = call ? describeRamuTool(call, result?.summary) : null
      const file = call ? null : fileToolLine(tool, result)
      const summary =
        cwd && !tool.summary.trim().startsWith('{') ? tool.summary.split(`${cwd}/`).join('') : tool.summary
      const subject = file?.name ?? summary
      return {
        subject,
        name: tool.name,
        running: toolIsRunning(result, active),
        ...(call && row
          ? { ramu: { key: call.name, done: row.done, running: row.running, subject: row.subject } }
          : {}),
        ...(isViewImageTool(tool.name) ? { image: { name: toolImageName(tool) } } : {}),
        kind: toolKind(tool),
        ...(file?.verb === 'Wrote' ? { write: true } : {}),
        ...(tool.input ? { input: tool.input } : {}),
        ...(tool.title ? { title: tool.title } : {}),
      }
    }),
    translate,
  )
}
