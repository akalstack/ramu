import { assertAdminister } from '../administer'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { awayChangeSchema, awayChangesSchema, type AwayChange } from '@ramu/shared/awayChanges'
import {
  sentToolsSchema,
  toolAvailabilitySchema,
  toolKey,
  toolState,
  type PortableTool,
  type ToolAvailability,
} from '@ramu/shared/toolSync'
import {
  dismissTool,
  portableTools,
  receiveTools,
  setToolAvailability,
  toolSyncStatus,
  toolsHere,
  toolsUsedIn,
  rememberChoices,
  removeEverywhere,
  waitingTools,
} from '../../toolSync'
import { answerChange, askedChanges, dropChanges, holdChange, pendingChanges, receiveChanges } from '../../awayChanges'
import type { RegisterHandlers } from '../types'

const key = z.string().min(1).max(400)
const id = z.string().min(1).max(100)
const tools = sentToolsSchema

/**
 * The same tools on several hosts. Another host's tools only wait here; installing one is the same review Customize
 * runs, on this host. Sending needs the settings permission, as any settings change from a paired device does.
 */
export const registerToolSyncHandlers: RegisterHandlers = (ctx) => {
  const changed = () => ctx.host.send('toolSync:changed', null)
  return {
    'toolSync.status': {
      args: z.tuple([]),
      run: () => {
        const status = toolSyncStatus(ctx)
        return {
          ...status,
          pending: pendingChanges(ctx.workspace),
          asked: askedChanges(ctx, status.portable),
          links: ctx.linkedHosts?.() ?? [],
        }
      },
    },
    'toolSync.hold': {
      args: z.tuple([awayChangeSchema]),
      run: (change: AwayChange) => {
        holdChange(ctx.workspace, change)
        changed()
      },
    },
    'toolSync.unhold': {
      args: z.tuple([z.array(id).max(300)]),
      run: (ids: string[]) => {
        if (dropChanges(ctx.workspace, ids)) changed()
      },
    },
    'toolSync.ask': {
      args: z.tuple([awayChangesSchema]),
      run: (changes: AwayChange[]) => {
        const taken = receiveChanges(ctx, changes)
        changed()
        return taken
      },
    },
    'toolSync.answered': {
      args: z.tuple([id]),
      run: (answered: string) => {
        answerChange(ctx.workspace, answered)
        changed()
      },
    },
    'toolSync.receive': {
      args: z.tuple([tools, z.string().min(1).max(200), z.boolean().optional()]),
      run: (incoming: PortableTool[], from: string, remove?: boolean) => {
        const waiting = receiveTools(ctx, incoming, from, remove === true)
        if (waiting) changed()
        return { waiting }
      },
    },
    'toolSync.dismiss': {
      args: z.tuple([key]),
      run: (dismissed: string) => {
        dismissTool(ctx.workspace, dismissed)
        changed()
      },
    },
    /** Before a tool is removed here: ask this host's other hosts to remove it too, now and when they connect. */
    'toolSync.removeEverywhere': {
      args: z.tuple([key]),
      run: (removing: string) => {
        if (removeEverywhere(ctx, removing)) changed()
      },
    },
    'toolSync.setAvailability': {
      args: z.tuple([key, toolAvailabilitySchema.nullable()]),
      run: (chosen: string, availability: ToolAvailability | null) => {
        setToolAvailability(ctx.workspace, chosen, availability)
        changed()
      },
    },
    /**
     * Adds a server another host sent, as it is there but with no secret: a header or variable it needs is entered
     * here next. A command this host does not have leaves it off until someone fixes it.
     */
    'toolSync.addServer': {
      args: z.tuple([key]),
      run: (chosen: string) => {
        assertAdminister(ctx.host)
        if (!ctx.getMcpConnector) throw new Error('Update this host for MCP connector management')
        const entry = waitingTools(ctx).find((waiting) => waiting.key === chosen)
        if (!entry || entry.tool.kind !== 'mcp') throw new Error('That server is no longer waiting here.')
        const { tool } = entry
        const transport = tool.transport
        const manager = ctx.getMcpConnector()
        // A project's server is that project's here too, and runs in its folder.
        const project = entry.projectId
          ? ctx.workspace.listProjects().find((item) => item.id === entry.projectId)
          : null
        if (entry.projectId && !project?.root) throw new Error('That repository has no folder on this host.')
        // A server of the same name here is the one to change, not a second copy beside it; a connector's stays its own.
        const fromConnectors = new Set(
          (ctx.connectors?.list() ?? []).flatMap((connector) => connector.mcpConnections.map((server) => server.id)),
        )
        const same = manager
          .list()
          .connections.map((item) => item.connection)
          .find(
            (connection) =>
              connection.name === tool.name &&
              !connection.split &&
              !fromConnectors.has(connection.id) &&
              (project ? connection.scope.projectIds.includes(project.id) : connection.scope.hostWide),
          )
        // Secrets this host already holds for that server stay, for the names the server still needs.
        const held: Record<string, string> = !same
          ? {}
          : same.transport.type === 'http'
            ? same.transport.headerSecretRefs
            : same.transport.envSecretRefs
        const kept = (names: string[]) =>
          Object.fromEntries(Object.entries(held).filter(([name]) => names.includes(name)))
        const saved = manager.save(
          {
            name: tool.name,
            serviceAccountId: same?.serviceAccountId ?? 'public',
            enabled: entry.state !== 'connect-here',
            scope: project ? { hostWide: false, projectIds: [project.id] } : { hostWide: true, projectIds: [] },
            providers: tool.providers,
            transport:
              transport.type === 'http'
                ? {
                    type: 'http',
                    url: transport.url,
                    headerSecretRefs: kept(transport.headers),
                    ...(transport.allowPrivateNetwork ? { allowPrivateNetwork: true } : {}),
                  }
                : {
                    type: 'stdio',
                    command: transport.command,
                    args: transport.args,
                    cwd: project?.root
                      ? project.root
                      : transport.cwd === '~'
                        ? homedir()
                        : join(homedir(), transport.cwd.slice(2)),
                    envSecretRefs: kept(transport.env),
                  },
          },
          same?.id,
        )
        if (Object.keys(tool.tools).length) rememberChoices(ctx.workspace, saved.id, tool.tools)
        changed()
        return {
          connection: saved,
          choices: tool.tools,
          secrets: (transport.type === 'http' ? transport.headers : transport.env).filter((name) => !(name in held)),
          connectHere: entry.state === 'connect-here',
        }
      },
    },
    /** How tools from another host compare with this one, for **Continue on ‹host›** before the thread moves. */
    'toolSync.compare': {
      args: z.tuple([tools]),
      run: (incoming: PortableTool[]) => {
        const here = toolsHere(ctx)
        return incoming.map((tool) => ({ key: toolKey(tool), state: toolState(tool, here) }))
      },
    },
    /**
     * The skills and MCP servers a thread here used, its helpers included, as setup another host can install: the
     * servers it called and the skills its agent opened.
     */
    'toolSync.usedBy': {
      args: z.tuple([z.string().min(1).max(200)]),
      run: async (taskId: string) => {
        const mcp = ctx.getMcpConnector?.()
        const sessions = ctx.agents.all().filter((session) => session.taskId === taskId)
        const called = new Set(sessions.flatMap((session) => mcp?.connectionsUsedBy(session.id) ?? []))
        const reads = await Promise.all(
          sessions.map((session) => ctx.agents.readAside({ kind: 'events', sessionId: session.id })),
        )
        const skills = toolsUsedIn(
          reads.flatMap(({ read }) => read.events.map((row) => row.event)),
          ctx.learning?.skills() ?? [],
        )
        const servers = new Set(
          (mcp?.list().connections ?? [])
            .filter((entry) => called.has(entry.connection.id))
            .map((entry) => entry.connection.name),
        )
        return portableTools(ctx).tools.filter((tool) =>
          tool.kind === 'skill' ? skills.has(tool.name) : servers.has(tool.name),
        )
      },
    },
  }
}
