import { expect, it } from 'vitest'
import type { InstalledConnector } from '@ramu/shared/builtInConnectors'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ManagedSkill, Memory } from '@ramu/shared/types'
import { toolTabCounts } from '../src/connectors/toolCounts'

const connector = (name: string) => ({ name }) as unknown as InstalledConnector
const server = (split?: object) =>
  ({ connection: { split } }) as unknown as McpConnectorManagement['connections'][number]
const skill = (shape: Partial<ManagedSkill>) => shape as ManagedSkill

it('counts each tab as its own list does', () => {
  expect(
    toolTabCounts({
      connectors: [connector('jira'), connector('google')],
      // An identity's split copy is part of its server, not a server of its own.
      mcp: { connections: [server(), server({ base: 'a', identityId: 'b' }), server()] },
      skills: [
        skill({ installation: { source: 'owner/repo' } as ManagedSkill['installation'] }),
        skill({ changedBy: 'user' }),
        skill({ changedBy: 'learning', status: 'active' }),
        // A learned skill turned off is not in use.
        skill({ changedBy: 'learning', status: 'archived' }),
      ],
      memory: { memories: [{ status: 'active' }, { status: 'archived' }] as Memory[] },
    }),
  ).toEqual({ connectors: 2, mcp: 2, skills: 3, memory: 1 })
})

it('leaves out a tab whose list has not loaded', () => {
  expect(toolTabCounts({ mcp: { connections: [] } })).toEqual({ mcp: 0 })
})
