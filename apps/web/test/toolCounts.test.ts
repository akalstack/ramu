import { expect, it } from 'vitest'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ManagedSkill } from '@ramu/shared/types'
import { toolTabCounts } from '../src/connectors/toolCounts'

const plugin = (kind: string) => ({ source: { kind } }) as unknown as InstalledPlugin
const server = (split?: object) =>
  ({ connection: { split } }) as unknown as McpConnectorManagement['connections'][number]
const skill = (shape: Partial<ManagedSkill>) => shape as ManagedSkill

it('counts each tab as its own list does', () => {
  expect(
    toolTabCounts({
      plugins: [plugin('built-in'), plugin('git'), plugin('git')],
      // An identity's split copy is part of its server, not a server of its own.
      mcp: { connections: [server(), server({ base: 'a', identityId: 'b' }), server()] },
      skills: [
        skill({ installation: { source: 'owner/repo' } as ManagedSkill['installation'] }),
        skill({ changedBy: 'user' }),
        skill({ changedBy: 'learning', status: 'active' }),
        // A learned skill turned off is not in use.
        skill({ changedBy: 'learning', status: 'archived' }),
      ],
    }),
  ).toEqual({ connectors: 1, plugins: 2, mcp: 2, skills: 3 })
})

it('leaves out a tab whose list has not loaded', () => {
  expect(toolTabCounts({ mcp: { connections: [] } })).toEqual({ mcp: 0 })
})
