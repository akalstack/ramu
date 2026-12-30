import { administerBlockField, assertAdminister } from '../administer'
import { z } from 'zod'
import { savedToolChoice, type McpConnectorToolChoice } from '@ramu/shared/mcp'
import type { AgentProvider } from '@ramu/shared/types'
import type {
  McpApprovalsBefore,
  McpConnectorConnection,
  McpConnectorGrant,
  McpConnectorProviderAccount,
  McpConnectorSelection,
  McpScope,
  McpServerChoice,
} from '@ramu/shared/mcp'
import {
  mcpConnectorAccount,
  mcpConnectorApproval,
  mcpConnectorDefinition,
  mcpConnectorScope,
  mcpConnectorSelection,
  mcpConnectorUse,
} from '../../connectors/mcp/policy'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import {
  MCP_IMPORTS_KEY,
  MCP_SHARING_KEY,
  PROVIDER_MANAGED_KEY,
  type McpImports,
  type ProviderManaged,
} from '../../agent/projectSetup'
import { chosenUse, missingNeeds } from '../../connectors/mcp/declared'
import { forLogin, type McpUse } from '@ramu/shared/mcpUse'
import { pendingChoices, takeChoices } from '../../toolSync'
import type { RegisterHandlers } from '../types'
import { chatPlaces } from '../../connectors/channels/chatPlaces'

const id = z.string().min(1).max(200)
/** JSON with keys sorted, so two definitions compare by content whatever order their fields were written in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  )
/** Safe status is readable by paired clients. All initial administration stays on the execution host. */
export const registerMcpConnectorHandlers: RegisterHandlers = (ctx) => {
  /**
   * The first approval of an imported server is when it takes the place of the shared copy (see `mcpReplacements`):
   * before that nobody could use it, so dropping the old one would only remove access.
   */
  const importApplied = (connectionId: string) => {
    const workspace = ctx.workspace
    const imports = workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
    const entry = imports[connectionId]
    if (!entry || entry.applied) return
    workspace.setAppState(MCP_IMPORTS_KEY, {
      ...imports,
      // What was shared stays written down, so removing the import gives back exactly that.
      [connectionId]: { ...entry, wasShared: false, applied: true },
    })
  }
  /** Which chat apps a server may name: only ones still linked here. */
  const assertLinked = (scope: McpScope) => {
    const linked = chatPlaces(ctx.channels)
    if (linked && scope.channels?.some((use) => !linked.includes(use.id)))
      throw new Error('That chat app is no longer linked on this host.')
  }
  /** The service's name of the built-in connector that added a connection, if one did. */
  const connectorOf = (connectionId: string) =>
    ctx.connectors?.list().find((connector) => connector.mcpConnections.some(({ id }) => id === connectionId))?.label ??
    null
  const service = () => {
    if (!ctx.getMcpConnector) throw new Error('Update this host for MCP connector management')
    return ctx.getMcpConnector()
  }
  const admin = () => {
    assertAdminister(ctx.host)
    return service()
  }
  return {
    'mcpConnectors.status': {
      args: z.tuple([]),
      run: () => {
        const seen = ctx.workspace.getAppState<ProviderManaged>(PROVIDER_MANAGED_KEY, {})
        const providerManaged = AGENT_PROVIDERS.flatMap((provider) =>
          (seen[provider] ?? []).map((name) => ({ provider, name })),
        )
        const owners = new Map(
          (ctx.connectors?.list() ?? []).flatMap((connector) =>
            connector.mcpConnections.map(({ id }) => [id, { id: connector.id, name: connector.name }] as const),
          ),
        )
        const list = service().list()
        const imports = ctx.workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
        return {
          ...list,
          loginChoice: true,
          accessModes: true,
          connections: list.connections.map((entry) => {
            const connector = owners.get(entry.connection.id)
            const needs = missingNeeds(entry.connection, imports[entry.connection.id]?.needs)
            return { ...entry, ...(connector ? { connector } : {}), ...(needs.length ? { needs } : {}) }
          }),
          ...(providerManaged.length ? { providerManaged } : {}),
          canAdminister: ctx.host.canAdministerIntegrations?.() === true,
          ...administerBlockField(ctx.host),
        }
      },
    },
    'mcpConnectors.save': {
      args: z.tuple([mcpConnectorDefinition, id.optional()]),
      run: (input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, connectionId?: string) => {
        const manager = admin()
        const connector = connectionId ? connectorOf(connectionId) : null
        if (connector) {
          // A connector's server can be turned off and on here; what it runs and where comes from the connector.
          const current = manager.policy.snapshot().connections.find((entry) => entry.id === connectionId)
          const { id: _id, hostId: _host, revision: _revision, ...kept } = current ?? ({} as McpConnectorConnection)
          if (!current || canonical({ ...kept, enabled: input.enabled }) !== canonical(input))
            throw new Error(`This server comes from the ${connector} connector. Change it in Customize → Connectors.`)
        }
        return manager.save(input, connectionId)
      },
    },
    /** Where a server is used, apart from what it runs: its tool choices stay, so nothing needs turning on again. */
    'mcpConnectors.setScope': {
      args: z.tuple([id, mcpConnectorScope]),
      run: (connectionId: string, scope: McpScope) => {
        const manager = admin()
        const connector = connectorOf(connectionId)
        // A connector decides its server's projects; which chat apps use it, and who there, stays the person's choice.
        const current = manager.policy.snapshot().connections.find((entry) => entry.id === connectionId)
        if (
          connector &&
          current &&
          canonical([current.scope.hostWide, current.scope.projectIds]) !==
            canonical([scope.hostWide, scope.projectIds])
        )
          throw new Error(`This server comes from the ${connector} connector. Change it in Customize → Connectors.`)
        assertLinked(scope)
        return manager.setScope(connectionId, scope)
      },
    },
    /** Agents, their logins and the place together. A login it is widened to still has to be given its tools. */
    'mcpConnectors.setUse': {
      args: z.tuple([id, mcpConnectorUse]),
      run: (connectionId: string, use: McpUse) => {
        const manager = admin()
        const connector = connectorOf(connectionId)
        const current = manager.policy.snapshot().connections.find((entry) => entry.id === connectionId)
        const fixed = ({ providers, scope }: McpUse) =>
          canonical([[...providers].sort(), scope.hostWide, [...scope.projectIds].sort()])
        if (connector && current && fixed(current) !== fixed(use))
          throw new Error(`This server comes from the ${connector} connector. Change it in Customize → Connectors.`)
        assertLinked(use.scope)
        const saved = manager.setUse(connectionId, use)
        chosenUse(ctx.workspace, connectionId)
        return saved
      },
    },
    'mcpConnectors.account': {
      args: z.tuple([mcpConnectorAccount]),
      run: (account: McpConnectorProviderAccount) => admin().saveAccount(account),
    },
    'mcpConnectors.removeAccount': {
      args: z.tuple([mcpConnectorAccount.shape.provider, id]),
      run: (provider: McpConnectorProviderAccount['provider'], accountId: string) =>
        admin().removeAccount(provider, accountId),
    },
    'mcpConnectors.check': {
      args: z.tuple([id, mcpConnectorSelection]),
      run: (connectionId: string, selection: McpConnectorSelection) => admin().check(connectionId, selection),
    },
    'mcpConnectors.turnOn': {
      args: z.tuple([
        id,
        z
          .array(z.object({ provider: mcpConnectorAccount.shape.provider, accountId: id }))
          .min(1)
          .max(40),
        z.record(z.string().max(200), z.enum(['ask', 'allow', 'off'])).optional(),
        z.enum(['default', 'off']).optional(),
      ]),
      run: async (
        connectionId: string,
        asked: { provider: AgentProvider; accountId: string }[],
        choices: Record<string, McpConnectorToolChoice> = {},
        others: 'default' | 'off' = 'default',
      ) => {
        const manager = admin()
        const connection = manager.policy.snapshot().connections.find((entry) => entry.id === connectionId)
        if (!connection) throw new Error('That MCP server is no longer here.')
        // Apps that do not know the login choice name every login; only the chosen ones are given the server.
        const logins = asked.filter((login) => forLogin(connection, login.provider, login.accountId))
        if (!logins.length) throw new Error('This server is not for that login')
        // A server copied from another host is turned on with the tools that host has on, the rest off.
        const asThere = Object.keys(choices).length ? null : pendingChoices(ctx.workspace, connectionId)
        if (asThere) {
          choices = asThere
          others = 'off'
        }
        // Each login is known to MCP connector before it is given access, as one added by hand would be.
        const known = manager.policy.snapshot().accounts
        for (const login of logins)
          if (!known.some((entry) => entry.provider === login.provider && entry.accountId === login.accountId))
            manager.saveAccount({ ...login, shareApprovals: false })
        // One check reads the server's tools; its catalog is the same whichever login asks.
        const inspection = await manager.check(connectionId, {
          ...logins[0]!,
          projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
        })
        // Turned on again, each login keeps what was chosen for it, and a tool turned off stays off.
        const next = logins.map((login) => {
          const earlier = manager.policy
            .snapshot()
            .grants.filter(
              (entry) =>
                entry.connectionId === connectionId &&
                entry.provider === login.provider &&
                entry.accountIds.includes(login.accountId),
            )
          const wasOff = earlier.every((entry) => entry.off) ? earlier.flatMap((entry) => entry.off!) : undefined
          const chosen = inspection.tools.map(({ name }) => ({
            name,
            choice: choices[name] ?? (others === 'off' ? 'off' : savedToolChoice(name, earlier, wasOff)),
          }))
          const tools = chosen.flatMap(({ name, choice }) =>
            choice === 'off'
              ? []
              : [
                  {
                    name,
                    action: 'write' as const,
                    approval: choice === 'allow' ? ('connection' as const) : ('always' as const),
                  },
                ],
          )
          if (!tools.length) throw new Error('Leave at least one tool on, or turn the server off instead.')
          return {
            login,
            earlier,
            tools,
            off: chosen.filter((tool) => tool.choice === 'off').map((tool) => tool.name),
          }
        })
        for (const { login, earlier, tools, off } of next) {
          // An older, stricter grant would otherwise win.
          for (const entry of earlier)
            if (manager.policy.snapshot().grants.some((grant) => grant.id === entry.id)) manager.policy.revoke(entry.id)
          manager.approve({
            connectionId,
            revision: inspection.revision,
            catalogRevision: inspection.catalogRevision,
            provider: login.provider,
            accountId: login.accountId,
            scope: connection.scope,
            tools,
            off,
          })
        }
        importApplied(connectionId)
        takeChoices(ctx.workspace, connectionId)
        // Their names say what was turned on. The descriptions can be hundreds of kB, which `check` gives to whoever
        // chooses tools.
        return { ...inspection, tools: inspection.tools.map(({ name }) => ({ name, inputSchema: {} })) }
      },
    },
    /** Every tool that is on, of these servers or of all, by the access mode or always allowed; tools turned off stay off. */
    'mcpConnectors.setApprovals': {
      args: z.tuple([z.array(id).min(1).max(1000).nullable(), z.enum(['ask', 'allow'])]),
      run: (connectionIds: string[] | null, choice: McpServerChoice) => admin().setApprovals(connectionIds, choice),
    },
    'mcpConnectors.restoreApprovals': {
      args: z.tuple([
        z.array(z.strictObject({ grantId: id, allowed: z.array(z.string().max(200)).max(2000) })).max(10_000),
      ]),
      run: (before: McpApprovalsBefore) => admin().restoreApprovals(before),
    },
    'mcpConnectors.recheckAccount': {
      args: z.tuple([mcpConnectorAccount.shape.provider, id, id.nullable()]),
      run: (provider: McpConnectorProviderAccount['provider'], accountId: string, projectId: string | null) =>
        admin().recheckAccount(provider, accountId, projectId),
    },
    'mcpConnectors.approve': {
      args: z.tuple([mcpConnectorApproval]),
      run: (input: Omit<McpConnectorGrant, 'id' | 'accountIds' | 'shared'> & { accountId: string }) => {
        const grant = admin().approve(input)
        importApplied(input.connectionId)
        return grant
      },
    },
    'mcpConnectors.output': { args: z.tuple([id]), run: (connectionId: string) => admin().output(connectionId) },
    'mcpConnectors.signIn': { args: z.tuple([id]), run: (connectionId: string) => admin().signIn(connectionId) },
    'mcpConnectors.completeSignIn': {
      args: z.tuple([id, z.string().min(1).max(4000)]),
      run: (connectionId: string, address: string) => admin().completeSignIn(connectionId, address),
    },
    'mcpConnectors.cancelSignIn': {
      args: z.tuple([id]),
      run: (connectionId: string) => admin().cancelSignIn(connectionId),
    },
    'mcpConnectors.setCredential': {
      args: z.tuple([id, z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/), z.string().min(1).max(65536)]),
      run: (connectionId: string, name: string, value: string) => admin().setCredential(connectionId, name, value),
    },
    'mcpConnectors.removeCredential': {
      args: z.tuple([id, z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/)]),
      run: (connectionId: string, name: string) => admin().removeCredential(connectionId, name),
    },
    /** Write-only: the value is stored in the host's credential store and never returned or listed. */
    'mcpConnectors.setSecret': {
      args: z.tuple([id, z.enum(['header', 'env']), z.string().min(1).max(128), z.string().min(1).max(65536)]),
      run: (connectionId: string, kind: 'header' | 'env', name: string, value: string) =>
        admin().setSecret(connectionId, kind, name, value),
    },
    'mcpConnectors.removeSecret': {
      args: z.tuple([id, z.enum(['header', 'env']), z.string().min(1).max(128)]),
      run: (connectionId: string, kind: 'header' | 'env', name: string) =>
        admin().removeSecret(connectionId, kind, name),
    },
    'mcpConnectors.disconnect': { args: z.tuple([id]), run: (id: string) => admin().disconnect(id) },
    /** An account for one identity on this server: Linear once, a work sign-in for Work and a personal one for Personal. */
    'mcpConnectors.splitForIdentity': {
      args: z.tuple([id, id]),
      run: (connectionId: string, identityId: string) => {
        const manager = admin()
        if (!ctx.identities?.settings().identities.some((identity) => identity.id === identityId))
          throw new Error('That identity is not on this host.')
        return manager.splitFor(connectionId, identityId)
      },
    },
    'mcpConnectors.remove': {
      args: z.tuple([id]),
      run: async (id: string) => {
        const connector = connectorOf(id)
        if (connector)
          throw new Error(`This server comes from the ${connector} connector. Remove it in Customize → Connectors.`)
        await admin().remove(id)
        // An imported server stops replacing the declared copy: give back the sharing it displaced.
        const workspace = ctx.workspace
        const imports = workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
        const entry = imports[id]
        if (!entry) return
        const { [id]: _removed, ...rest } = imports
        workspace.setAppState(MCP_IMPORTS_KEY, rest)
        if (entry.applied && entry.wasShared)
          workspace.setAppState(MCP_SHARING_KEY, {
            ...workspace.getAppState<Record<string, boolean>>(MCP_SHARING_KEY, {}),
            [entry.key]: true,
          })
      },
    },
    'mcpConnectors.checkCredentialStore': {
      args: z.tuple([]),
      run: () => admin().verifyCredentialStore(),
    },
  }
}
