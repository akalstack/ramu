// The same tools on several hosts: a skill or a MCP connector travels as its setup (where it comes from,
// which tools are on and which ask) and each host installs it from there after its own review. Keys, sign-ins, OAuth
// clients, local paths and workspace state never travel.
import { z } from 'zod'
import { forLogin, type McpLoginChoice } from './mcpUse'
import { AGENT_PROVIDERS, providerAccountRows, providerEnabled } from './providers/providers'
import { skillFilesKey, skillFilesSchema } from './skillBundle'
import type { AgentProvider, AppPreferences } from './types'

export const TOOL_KINDS = ['skill', 'mcp'] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

const name = z.string().min(1).max(200)
const toolChoice = z.enum(['ask', 'allow', 'off'])
/** Tool choices by tool name: what the source host turned on, and whether each asks before it runs. */
const toolChoices = z.record(z.string().max(200), toolChoice).refine((value) => Object.keys(value).length <= 500)
const providers = z.array(z.enum(AGENT_PROVIDERS)).max(AGENT_PROVIDERS.length)
/**
 * The project a tool belongs to, by its repository's remote: it goes only to hosts with a project on the same remote,
 * and installs there for that project. Absent for a tool every project has.
 */
const project = z
  .object({ remote: z.string().min(1).max(500), name: z.string().max(200) })
  .nullable()
  .optional()

const portableSkill = z.object({
  kind: z.literal('skill'),
  name: z.string().min(1).max(64),
  description: z.string().max(4000),
  /** Where an installed skill comes from (a skills.sh name, repository or address); null for one written by hand. */
  source: z.string().max(2000).nullable(),
  /** A written skill's instructions; an installed one is fetched from its source again. */
  content: z.string().max(24_000).nullable(),
  /** A written skill's supporting files, null when it has none; absent from a Ramu that does not send them. */
  files: skillFilesSchema.nullable().optional(),
  project,
})

const portableMcp = z.object({
  kind: z.literal('mcp'),
  name,
  transport: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('http'),
      url: z
        .string()
        .regex(/^https?:\/\//i)
        .max(2000),
      /** Header names the server needs a secret for; their values stay on the host they were entered on. */
      headers: z.array(z.string().max(128)).max(20),
      allowPrivateNetwork: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('stdio'),
      command: z.string().min(1).max(500),
      args: z.array(z.string().max(2000)).max(50),
      /** The working folder under the home folder, as `~` or `~/…`; it resolves in the receiving host's home. */
      cwd: z
        .string()
        .regex(/^~(?:\/[^\0]*)?$/)
        .max(1000)
        .refine((folder) => !folder.split('/').includes('..'), 'Choose a folder inside the home folder'),
      /** Environment variable names the server needs a secret for. */
      env: z.array(z.string().max(128)).max(20),
    }),
  ]),
  providers,
  tools: toolChoices,
  /** A project's `stdio` server runs in that project's folder on the receiving host. */
  project,
})

export const portableToolSchema = z.discriminatedUnion('kind', [portableSkill, portableMcp])
export type PortableTool = z.infer<typeof portableToolSchema>
export type PortableSkill = z.infer<typeof portableSkill>
export type PortableMcpServer = z.infer<typeof portableMcp>

/**
 * A plugin an older Ramu sent or kept. Ramu installs no plugins, so it is read only to let the rest of its list parse,
 * and then left out.
 */
const olderPlugin = z.object({ kind: z.literal('plugin') })
const sentTool = z.union([portableToolSchema, olderPlugin])
const isTool = (tool: z.infer<typeof sentTool>): tool is PortableTool => tool.kind !== 'plugin'

/** Tools as another host or an exported file sends them, with an older Ramu's plugins left out. */
export const sentToolsSchema = z
  .array(sentTool)
  .max(300)
  .transform((tools) => tools.filter(isTool))

/** Entries that each carry a tool, with an older Ramu's plugins left out. */
const keepTools = <E extends { tool: z.infer<typeof sentTool> }>(entries: E[]) =>
  entries.flatMap((entry) => (isTool(entry.tool) ? [{ ...entry, tool: entry.tool }] : []))

const skippedTool = z.object({
  kind: z.enum(['plugin', ...TOOL_KINDS]),
  name,
  reason: z.enum(['folder', 'project', 'files']),
})
/** A tool that stays on its host, with why, so a review can say so instead of leaving it out silently. */
export type SkippedTool = Omit<z.infer<typeof skippedTool>, 'kind'> & { kind: ToolKind }
/** Skipped tools as a file lists them, with an older Ramu's plugins left out. */
export const skippedToolsSchema = z
  .array(skippedTool)
  .max(300)
  .transform((tools) => tools.filter((tool): tool is SkippedTool => tool.kind !== 'plugin'))

export const toolKey = (tool: Pick<PortableTool, 'kind' | 'name'>) => `${tool.kind}:${tool.name}`

/**
 * Which hosts a tool is kept on, by the host it was installed on: this host only, chosen hosts, or every host. A chosen
 * host's name is kept with its id, so a host that was wiped and got a new id is recognised again by its name.
 */
export const toolAvailabilitySchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({
    hosts: z.array(z.string().min(1).max(200)).max(50),
    names: z
      .record(z.string().max(200), z.string().max(200))
      .refine((value) => Object.keys(value).length <= 50)
      .optional(),
  }),
])
export type ToolAvailability = z.infer<typeof toolAvailabilitySchema>

/**
 * How a tool from another host compares with this host: not here, here at another commit or source, the same, or here
 * only once something on this host is fixed (a server command this host does not have).
 */
export type ToolState = 'new' | 'update' | 'same' | 'connect-here'

/** What a host has, by what it means on any host, to compare a tool from another host with. */
export interface ToolsHere {
  /** Skills for every project (`projectId` null) and each project's own. */
  skills: {
    name: string
    source: string | null
    content: string
    /** Its supporting files as `skillFilesKey` writes them; absent when it has none. */
    files?: string
    projectId: string | null
  }[]
  /** This host's project on a remote, by `remoteKey`, or null when it has none. */
  projectFor: (remote: string) => string | null
  mcp: { name: string; address: string }[]
  /** Whether a server's command can run here: on the PATH, or an existing absolute path. */
  hasCommand: (command: string) => boolean
}

export function toolState(tool: PortableTool, here: ToolsHere): ToolState {
  if (tool.kind === 'skill') {
    const projectId = tool.project ? here.projectFor(tool.project.remote) : null
    const installed = here.skills.find((skill) => skill.name === tool.name && skill.projectId === projectId)
    if (!installed) return 'new'
    if (tool.source !== null) return installed.source === tool.source ? 'same' : 'update'
    const sameFiles = tool.files === undefined || (installed.files ?? skillFilesKey(null)) === skillFilesKey(tool.files)
    return sameFiles && installed.content.trim() === (tool.content ?? '').trim() ? 'same' : 'update'
  }
  const address = connectionAddress(tool.transport)
  if (here.mcp.some((server) => server.address === address)) return 'same'
  if (tool.transport.type === 'stdio' && !here.hasCommand(tool.transport.command)) return 'connect-here'
  return here.mcp.some((server) => server.name === tool.name) ? 'update' : 'new'
}

/** A server's address as MCP connector compares it, for a connection already on this host. */
export const connectionAddress = (
  transport: { type: 'http'; url: string } | { type: 'stdio'; command: string; args: string[] },
) =>
  transport.type === 'http'
    ? transport.url.split('?')[0]!.replace(/\/$/, '')
    : [transport.command, ...transport.args].join(' ')

/** A tool another host sent here, waiting for someone to review it on this host. */
export interface WaitingTool {
  key: string
  tool: PortableTool
  /** The host it came from, by name. */
  from: string
  receivedAt: number
  /** `remove`: its other host removed it and asks this one to remove it too. */
  state: Exclude<ToolState, 'same'> | 'remove'
  remove?: boolean
  /** The project here a project's tool installs for: the one on the same remote. */
  projectId?: string
}

export const waitingToolsSchema = z
  .array(
    z.object({
      key: z.string().max(400),
      tool: sentTool,
      from: z.string().max(200),
      receivedAt: z.number().int(),
      remove: z.boolean().optional(),
    }),
  )
  .max(300)
  .transform(keepTools)

/** Tools this host removed and asked its other hosts to remove too, kept while those hosts catch up. */
export const removedToolsSchema = z
  .array(z.object({ tool: sentTool, at: z.number().int() }))
  .max(300)
  .transform(keepTools)

export interface ToolSyncStatus {
  /** This host's id in tool choices, the same whichever device asks. */
  hostId: string
  hostName: string
  /** Tools other hosts sent, waiting for a review here; ones this host already has the same are left out. */
  waiting: WaitingTool[]
  /** The hosts each of this host's tools is kept on, by `toolKey`; absent is this host only. */
  availability: Record<string, ToolAvailability>
  /** Every tool on this host that can travel, by `toolKey`, for sending to another host. */
  portable: Record<string, PortableTool>
  /** Tools removed here that other hosts are asked to remove too, by `toolKey`. */
  removed: Record<string, PortableTool>
  /** Tool choices of servers copied from another host and not turned on here yet, by connection id. */
  asThere: Record<string, Record<string, 'ask' | 'allow' | 'off'>>
  /** This host's tools that stay here, with why. */
  skipped: SkippedTool[]
  /** The remotes of this host's projects, by `remoteKey`, for tools that follow a project. */
  remotes: string[]
  /** Changes kept here for hosts that are away; absent on a host too old to keep any. */
  pending?: import('./awayChanges').AwayChange[]
  /** Changes asked of this host while it was away, for a person to confirm; absent on a host too old to take any. */
  asked?: import('./awayChanges').AskedChange[]
  /** The durable ids of the hosts this one is linked to, which it reaches without an app open. */
  links?: string[]
}

/** Whether a tool kept on these hosts should be on `hostId`. */
export const availableOn = (availability: ToolAvailability | undefined, hostId: string) =>
  !!availability && ('all' in availability || availability.hosts.includes(hostId))

/** A host as tool delivery sees it: its own id and its name. */
export interface ToolHost {
  hostId: string
  hostName: string
  /** The remotes of this host's projects, by `remoteKey`, for tools that follow a project. */
  remotes: string[]
}

type NamedHost = Pick<ToolHost, 'hostId' | 'hostName'>

/** The id a chosen host had before it was wiped: a chosen host's recorded name is this host's, under another id. */
export function formerHostId(availability: ToolAvailability | undefined, host: NamedHost) {
  if (!availability || 'all' in availability || availability.hosts.includes(host.hostId)) return null
  const names = availability.names ?? {}
  return availability.hosts.find((id) => names[id] === host.hostName) ?? null
}

/** The same choice with a wiped host's old id replaced by its new one, or null when nothing changes. */
export function rehosted(availability: ToolAvailability | undefined, host: NamedHost): ToolAvailability | null {
  const old = formerHostId(availability, host)
  if (!old || !availability || 'all' in availability) return null
  const { [old]: _old, ...names } = availability.names ?? {}
  return {
    hosts: availability.hosts.map((id) => (id === old ? host.hostId : id)),
    names: { ...names, [host.hostId]: host.hostName },
  }
}

/**
 * Whether a tool kept on these hosts belongs on `host`: every host on **All your hosts**, or a host chosen by name, where
 * a wiped host is still the host it was. A project's tool reaches only hosts with a project on its remote.
 */
export function keptOn(tool: PortableTool, availability: ToolAvailability | undefined, host: ToolHost) {
  if (!availability) return false
  // A project's tool is only of use where that project is.
  if (tool.project && !host.remotes.includes(tool.project.remote)) return false
  if ('all' in availability) return true
  return availability.hosts.includes(host.hostId) || formerHostId(availability, host) !== null
}

/**
 * What one host offers another without a desktop app in between: the tools it keeps on other hosts, with which ones,
 * and the ones it removed. The receiving host keeps only what is meant for it, for review there.
 */
export const toolOfferSchema = z.object({
  from: z.string().min(1).max(200),
  tools: z
    .array(z.object({ tool: sentTool, availability: toolAvailabilitySchema }))
    .max(300)
    .transform(keepTools),
  removed: sentToolsSchema,
  /** Changes asked for the receiving host while it was away; an older host leaves them out of its answer. */
  changes: z.unknown().optional(),
})
export type ToolOffer = z.infer<typeof toolOfferSchema>

/** Every login a server is for, of each agent it is offered to: who a server is turned on for in one step. */
export const mcpLogins = (
  preferences: Pick<AppPreferences, 'providerBinaries'>,
  connection: { providers: AgentProvider[]; logins?: McpLoginChoice },
) =>
  connection.providers
    .filter((provider) => providerEnabled(preferences.providerBinaries, provider))
    .flatMap((provider) =>
      providerAccountRows(preferences.providerBinaries, provider)
        .filter((accountId) => forLogin(connection, provider, accountId))
        .map((accountId) => ({ provider, accountId })),
    )
