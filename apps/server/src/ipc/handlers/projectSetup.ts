import { assertAdminister } from '../administer'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import type { ProjectSetup } from '@ramu/shared/mcp'
import { z } from 'zod'
import {
  discoverProjectSetup,
  MCP_IMPORTS_KEY,
  PROVIDER_MANAGED_KEY,
  type ProviderManaged,
  MCP_SHARING_KEY,
  projectSharingKey,
  SKILL_SHARING_KEY,
  type McpImports,
  type McpSharing,
  type SkillSharing,
} from '../../agent/projectSetup'
import { mcpConnectorUse } from '../../connectors/mcp/policy'
import {
  foundMcpServers,
  importableServer,
  mcpReplacements,
  projectRoots,
  stopSharing,
} from '../../connectors/mcp/declared'
import type { McpUse } from '@ramu/shared/mcpUse'
import { id } from '../schemas'
import type { HandlerContext, RegisterHandlers } from '../types'

const serverKey = z.string().regex(/^[0-9a-f]{16}$/)

const choose = (all: Record<string, boolean>, key: string, shared: boolean | null) => {
  const { [key]: _old, ...rest } = all
  return shared === null ? rest : { ...rest, [key]: shared }
}

function withProviderManaged(setup: ProjectSetup, seen: ProviderManaged): ProjectSetup {
  const declared = new Set(setup.mcp.map((server) => server.name))
  const providerManaged = AGENT_PROVIDERS.flatMap((provider) =>
    (seen[provider] ?? []).filter((name) => !declared.has(name)).map((name) => ({ provider, name })),
  )
  return providerManaged.length ? { ...setup, providerManaged } : setup
}

/**
 * The person's own setup and what applies in every project: no project folders are read, and each choice is the
 * all-projects one, with a count of the projects that chose differently.
 */
export function everywhereSetupOf({
  workspace,
  getMcpConnector,
}: Pick<HandlerContext, 'workspace' | 'getMcpConnector'>) {
  const managed = (getMcpConnector?.().list().connections ?? [])
    .filter(({ connection }) => connection.scope.hostWide)
    .map(({ connection }) => ({ id: connection.id, transport: connection.transport }))
  return withProviderManaged(
    discoverProjectSetup(
      null,
      [],
      managed,
      workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {}),
      undefined,
      undefined,
      workspace.getAppState<SkillSharing>(SKILL_SHARING_KEY, {}),
      getMcpConnector ? mcpReplacements(workspace, getMcpConnector()) : [],
    ),
    workspace.getAppState<ProviderManaged>(PROVIDER_MANAGED_KEY, {}),
  )
}

/** Discovery for one project from its folders and the MCP connector connections on this host. Nothing is executed. */
export function projectSetupOf(
  { workspace, getMcpConnector }: Pick<HandlerContext, 'workspace' | 'getMcpConnector'>,
  projectId: string,
) {
  const sharing = workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {})
  const skillSharing = workspace.getAppState<SkillSharing>(SKILL_SHARING_KEY, {})
  const project = workspace.listProjects().find((entry) => entry.id === projectId)
  if (!project) throw new Error('Unknown repository.')
  const roots = projectRoots(workspace, project)
  const managed = (getMcpConnector?.().list().connections ?? [])
    .filter(({ connection }) => connection.scope.hostWide || connection.scope.projectIds.includes(projectId))
    .map(({ connection }) => ({ id: connection.id, transport: connection.transport }))
  return {
    project,
    setup: withProviderManaged(
      discoverProjectSetup(
        projectId,
        roots,
        managed,
        sharing,
        undefined,
        undefined,
        skillSharing,
        getMcpConnector ? mcpReplacements(workspace, getMcpConnector()) : [],
      ),
      workspace.getAppState<ProviderManaged>(PROVIDER_MANAGED_KEY, {}),
    ),
  }
}

/** What agents get in a project, merged across providers and repositories, and which servers Ramu shares. */
export const registerProjectSetupHandlers: RegisterHandlers = (ctx) => {
  const { workspace, getMcpConnector } = ctx
  const sharing = () => workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {})
  const skillSharing = () => workspace.getAppState<SkillSharing>(SKILL_SHARING_KEY, {})
  const admin = () => {
    assertAdminister(ctx.host)
  }
  const manager = () => {
    if (!getMcpConnector) throw new Error('Update this host for MCP connector management')
    return getMcpConnector()
  }
  const setupOf = (projectId: string) => projectSetupOf(ctx, projectId)
  return {
    // No project: the person's own setup and the choices that apply in every project.
    'projects.setup': {
      args: z.tuple([id.nullable()]),
      run: (projectId: string | null) => (projectId ? setupOf(projectId).setup : everywhereSetupOf(ctx)),
    },
    /** Names, addresses without credentials, and where each was found. No value of a key is ever part of it. */
    'mcpConnectors.found': {
      args: z.tuple([]),
      run: () => foundMcpServers(workspace, manager()),
    },
    /**
     * Copies a declared server's non-secret definition into the servers Ramu manages. Values of its environment and
     * headers are never read out: the person enters them or signs in afterwards, and nothing connects until they turn it
     * on. A declared copy that Ramu was sharing stops being given out only at the first approval, so no agent loses the
     * server before the imported one works. The agent that declares it keeps its own copy.
     */
    'mcpConnectors.import': {
      args: z.union([
        z.tuple([serverKey, mcpConnectorUse]),
        z.tuple([id, serverKey]),
        z.tuple([serverKey, id, z.array(z.enum(AGENT_PROVIDERS)).min(1).max(5)]),
      ]),
      run: (first: string, second: string | McpUse, providers?: AgentProvider[]) => {
        admin()
        const service = manager()
        let key = first
        let use: McpUse
        if (typeof second === 'string') {
          // Older apps import for one project, for the agents they name or the ones that have it.
          const projectId = providers ? second : first
          if (!providers) key = second
          const declared = setupOf(projectId).setup.mcp.find((entry) => entry.key === key)
          if (!declared) throw new Error('This server is no longer in your agents’ settings.')
          use = { providers: providers ?? [...declared.providers], scope: { projectIds: [projectId], hostWide: false } }
        } else {
          use = second
          const known = new Set(workspace.listProjects().map((project) => project.id))
          if (use.scope.projectIds.some((projectId) => !known.has(projectId))) throw new Error('Unknown repository.')
        }
        const server = importableServer(workspace, service, key)
        const connection = service.save({
          name: server.name,
          serviceAccountId: 'default',
          enabled: true,
          transport: server.transport,
          ...use,
        })
        workspace.setAppState(MCP_IMPORTS_KEY, {
          ...workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {}),
          [connection.id]: { key, wasShared: false, applied: false, needs: server.needs },
        })
        ctx.host.send('mcp:changed', {})
        return connection
      },
    },
    /** Ends what was shared before importing existed. Nothing in the person's own files changes. */
    'mcpConnectors.stopSharing': {
      args: z.tuple([serverKey]),
      run: (key: string) => {
        admin()
        workspace.setAppState(MCP_SHARING_KEY, stopSharing(sharing(), workspace, manager(), key))
        ctx.host.send('mcp:changed', {})
      },
    },
    'mcpConnectors.dismissNeed': {
      args: z.tuple([id, z.string().min(1).max(200)]),
      run: (connectionId: string, name: string) => {
        admin()
        const imports = workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
        const entry = imports[connectionId]
        if (!entry) return
        workspace.setAppState(MCP_IMPORTS_KEY, {
          ...imports,
          [connectionId]: { ...entry, needs: (entry.needs ?? []).filter((need) => need !== name) },
        })
        ctx.host.send('mcp:changed', {})
      },
    },
    /** Sharing passes a server's own credentials to other providers' sessions, so only the host decides it. */
    'mcpConnectors.share': {
      args: z.tuple([serverKey, z.boolean().nullable(), id.optional()]),
      run: (key: string, shared: boolean | null, projectId?: string) => {
        admin()
        workspace.setAppState(
          MCP_SHARING_KEY,
          choose(sharing(), projectId ? projectSharingKey(projectId, key) : key, shared),
        )
        ctx.host.send('mcp:changed', {})
      },
    },
    /** Copies a skill from a person's own provider folder into the export of every provider and account. */
    'skills.share': {
      args: z.tuple([
        z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .max(64),
        z.boolean().nullable(),
        id.optional(),
      ]),
      run: (name: string, shared: boolean | null, projectId?: string) => {
        admin()
        workspace.setAppState(
          SKILL_SHARING_KEY,
          choose(skillSharing(), projectId ? projectSharingKey(projectId, name) : name, shared),
        )
        ctx.host.send('memory:changed', {})
        ctx.host.send('mcp:changed', {})
      },
    },
  }
}
