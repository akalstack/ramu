import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ManagedSkill } from '@ramu/shared/types'
import type { ToolSettingsSection } from './openToolSettings'

/** A skill Ramu wrote from a finished thread, as opposed to one the person wrote or installed. */
export const learnedByRamu = (skill: ManagedSkill) =>
  !skill.installation && !(skill.changedBy === 'user' && !skill.sourceSessionId)

/**
 * How many each tab of Connectors and skills holds, as its own list counts them: built-in connectors signed in,
 * MCP servers added (an identity's split copy is part of its server), plugins installed, and skills in use (a learned
 * skill that was turned off or archived is not). A tab whose list has not loaded has no count.
 */
export function toolTabCounts(lists: {
  plugins?: readonly InstalledPlugin[]
  mcp?: Pick<McpConnectorManagement, 'connections'>
  skills?: readonly ManagedSkill[]
}): Partial<Record<ToolSettingsSection, number>> {
  const { plugins, mcp, skills } = lists
  return {
    ...(plugins
      ? {
          connectors: plugins.filter((entry) => entry.source.kind === 'built-in').length,
          plugins: plugins.filter((entry) => entry.source.kind !== 'built-in').length,
        }
      : {}),
    ...(mcp ? { mcp: mcp.connections.filter((entry) => !entry.connection.split).length } : {}),
    ...(skills ? { skills: skills.filter((skill) => !learnedByRamu(skill) || skill.status === 'active').length } : {}),
  }
}
