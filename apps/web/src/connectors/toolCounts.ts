import type { InstalledConnector } from '@ramu/shared/builtInConnectors'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ManagedSkill } from '@ramu/shared/types'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { ToolSettingsSection } from './openToolSettings'
import { learnedByRamu } from '@ramu/shared/skillControls'

export { learnedByRamu }

/**
 * How many each section of Customize holds, as its own list counts them: plugins installed (in Browse), connectors signed in,
 * MCP servers added (an identity's split copy is part of its server), and skills in use (a learned
 * skill that was turned off or archived is not). A tab whose list has not loaded has no count.
 */
export function toolTabCounts(lists: {
  connectors?: readonly InstalledConnector[]
  mcp?: Pick<McpConnectorManagement, 'connections'>
  skills?: readonly ManagedSkill[]
  plugins?: readonly InstalledPlugin[]
}): Partial<Record<ToolSettingsSection, number>> {
  const { connectors, mcp, skills, plugins } = lists
  return {
    ...(plugins ? { browse: plugins.length } : {}),
    ...(connectors ? { connectors: connectors.length } : {}),
    ...(mcp ? { mcp: mcp.connections.filter((entry) => !entry.connection.split).length } : {}),
    ...(skills ? { skills: skills.filter((skill) => !learnedByRamu(skill) || skill.status === 'active').length } : {}),
  }
}
