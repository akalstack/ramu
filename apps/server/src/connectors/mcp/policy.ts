import { createHash, randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  mcpAddressProblem,
  scopeReaches,
  type McpApprovalsBefore,
  type McpConnectorConnection,
  type McpConnectorGrant,
  type McpConnectorPolicyState,
  type McpConnectorProviderAccount,
  type McpConnectorAccess,
  type McpScope,
  type McpServerChoice,
  type McpToolChanges,
  type ThreadChatApp,
  type ToolPlace,
} from '@ramu/shared/mcp'
import { guardsHome, type PersonServer, type PersonToolChoice } from '@ramu/shared/personTools'
import { needsPerson } from './asks'
import { forLogin, leftWithoutLogin, tidyLogins, type McpLoginChoice, type McpUse } from '@ramu/shared/mcpUse'

const id = z.string().min(1).max(200)
const provider = z.enum(['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'])
// `channels` is optional so policy saved before chat apps had their own servers loads and reads as it did.
const scope = z.strictObject({
  projectIds: z.array(id).max(1000),
  hostWide: z.boolean(),
  channels: z
    .array(z.strictObject({ id, others: z.boolean() }))
    .max(100)
    .refine((uses) => new Set(uses.map((use) => use.id)).size === uses.length, 'List each chat app once')
    .optional(),
})
// `logins` is optional so policy saved before the login choice existed reads as every login, as it worked.
const logins = z.partialRecord(provider, z.array(id).max(100))
const providers = z.array(provider).min(1).max(5)
const secretRefs = z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/), id)
const definition = z.strictObject({
  name: z.string().trim().min(1).max(200),
  serviceAccountId: id,
  enabled: z.boolean(),
  scope,
  providers,
  logins: logins.optional(),
  split: z.strictObject({ base: id, identityId: id }).optional(),
  transport: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('http'),
      url: z
        .string()
        .max(4000)
        // Secrets belong in the secret store, not in an address, including query parameters.
        .superRefine((value, ctx) => {
          const message = mcpAddressProblem(value)
          if (message) ctx.addIssue({ code: 'custom', message })
        }),
      headerSecretRefs: secretRefs,
      allowPrivateNetwork: z.boolean().optional(),
      /** A client ID the service issued to Ramu in advance, for servers that offer no dynamic registration. */
      oauthClientId: z.string().trim().min(1).max(500).optional(),
    }),
    z.strictObject({
      type: z.literal('stdio'),
      command: z.string().max(4000).refine(isAbsolute, 'Choose an absolute executable path'),
      args: z.array(z.string().max(4000)).max(100),
      cwd: z.string().max(4000).refine(isAbsolute, 'Choose an absolute working directory'),
      envSecretRefs: secretRefs,
    }),
  ]),
})
const account = z.strictObject({ provider, accountId: id, shareApprovals: z.boolean() })
const toolPermission = z.strictObject({
  name: id,
  action: z.enum(['read', 'write']),
  approval: z.enum(['always', 'connection']),
})
const grant = z.strictObject({
  id,
  connectionId: id,
  revision: id,
  catalogRevision: id,
  provider,
  accountIds: z.array(id).max(1000),
  shared: z.boolean(),
  scope,
  tools: z.array(toolPermission).max(2000),
  // Optional so approvals from before it was kept load and read as they did.
  off: z.array(id).max(2000).optional(),
})
const stateSchema = z.strictObject({
  connections: z.array(definition.extend({ id, hostId: id, revision: id })).max(1000),
  accounts: z.array(account).max(1000),
  grants: z.array(grant).max(10000),
})
/** One tool as the person last accepted it: a digest of all it says about itself, and the marks that can ask for them. */
const toolPin = z.strictObject({
  hash: z.string().length(64),
  destructive: z.literal(true).optional(),
  readOnly: z.literal(true).optional(),
  person: z.literal(true).optional(),
})
type ToolPins = Record<string, z.infer<typeof toolPin>>
const reviewsSchema = z.strictObject({
  version: z.literal(1),
  /** By connection: every tool its approvals were made with, on or off. */
  tools: z.record(id, z.record(z.string(), toolPin)),
  /** Connections whose address or command changed, so their approvals ended. */
  again: z.array(id).max(1000),
})
type McpToolReviews = z.infer<typeof reviewsSchema>
export const mcpConnectorDefinition = definition
export const mcpConnectorScope = scope
export const mcpConnectorUse = z.strictObject({ providers, logins: logins.optional(), scope })
export const mcpConnectorAccount = account
export const mcpConnectorSelection = z.strictObject({ provider, accountId: id, projectId: id.nullable() })
export const mcpConnectorApproval = grant.omit({ id: true, accountIds: true, shared: true }).extend({ accountId: id })

/** Constructed by the execution server, never from MCP arguments or an upstream annotation. */
export interface ExternalMcpSession {
  hostId: string
  provider: McpConnectorProviderAccount['provider']
  accountId: string
  projectId: string | null
  role: 'interactive' | 'restricted' | 'background'
  /** The chat app the thread answers and who writes to it, from the host's own record of the thread. */
  chatApp?: ThreadChatApp
  /** An explicit role policy may permit a particular background session. */
  externalToolsAllowed: boolean
  /** undefined inherits project policy; [] denies all connections. */
  connectionIds?: string[]
}

export interface McpConnectorPolicyStorage {
  load(): unknown
  /** Must durably replace the whole record atomically; failure leaves live policy unchanged. */
  save(state: McpConnectorPolicyState): void
  /**
   * The tools as they were accepted, kept apart from the policy so a version of Ramu that predates them still reads it.
   * Without them, only a catalog that is exactly the approved one counts as unchanged.
   */
  loadReviews?(): unknown
  saveReviews?(reviews: McpToolReviews): void
}

export const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

/** Descriptive upstream hints never authorize calls. Hash actual schemas/capabilities, not display names. */
export const mcpConnectorCatalogRevision = (catalog: unknown): string =>
  createHash('sha256').update(canonical(catalog)).digest('hex')

const pinOf = (tool: Tool): ToolPins[string] => ({
  hash: mcpConnectorCatalogRevision({
    name: tool.name,
    description: tool.description ?? null,
    inputSchema: tool.inputSchema,
    annotations: tool.annotations ?? null,
    person: needsPerson(tool),
  }),
  ...(tool.annotations?.destructiveHint === true ? { destructive: true as const } : {}),
  ...(tool.annotations?.readOnlyHint === true ? { readOnly: true as const } : {}),
  ...(needsPerson(tool) ? { person: true as const } : {}),
})
const pinned = (pins: ToolPins | undefined, name: string) =>
  pins && Object.hasOwn(pins, name) ? pins[name] : undefined

/** Whether both definitions reach the same thing: a key, a sign-in or how it is reached does not make another server. */
const sameTarget = (
  a: Pick<McpConnectorConnection, 'transport' | 'serviceAccountId'>,
  b: Pick<McpConnectorConnection, 'transport' | 'serviceAccountId'>,
) => {
  const target = ({ transport }: Pick<McpConnectorConnection, 'transport'>) =>
    transport.type === 'http' ? [transport.url] : [transport.command, transport.args, transport.cwd]
  return (
    a.serviceAccountId === b.serviceAccountId &&
    a.transport.type === b.transport.type &&
    canonical(target(a)) === canonical(target(b))
  )
}

let identityAllows: (connectionId: string, projectId: string | null) => boolean = () => true

/** A server put in one identity reaches only that identity's projects; one for every identity reaches all. */
export function setConnectionIdentityScope(allow: typeof identityAllows) {
  identityAllows = allow
}

let serversOf: (chatApp: ThreadChatApp) => readonly PersonServer[] = () => []

/** Where the servers of people who can ask are kept; read again at every list and call, so a change counts at once. */
export function setPersonServers(read: typeof serversOf) {
  serversOf = read
}

/** The server as the owner lets the thread's sender use it; undefined when they may not. */
export const personServer = (chatApp: ThreadChatApp, connectionId: string) =>
  chatApp.owner ? undefined : serversOf(chatApp).find((server) => server.id === connectionId)

/** Whether an identity's own server is one a thread without a project may use, as every chat app thread is. */
export const outsideProjects = (connectionId: string) => identityAllows(connectionId, null)

const ofPerson = (place: ToolPlace) => !!place.chatApp && !place.chatApp.owner

/** Whether a connection reaches a thread: its own scope or the sender's own servers, and the identity it was put in. */
export const connectionApplies = (connection: Pick<McpConnectorConnection, 'id' | 'scope'>, place: ToolPlace) =>
  (ofPerson(place) ? !!personServer(place.chatApp!, connection.id) : scopeReaches(connection.scope, place)) &&
  identityAllows(connection.id, place.projectId)

/** A grant only says where the owner's threads may use it; a person's servers are chosen for them, and checked first. */
const applies = (value: McpScope, place: ToolPlace) => ofPerson(place) || scopeReaches(value, place)
const subset = (narrow: McpScope, wide: McpScope) =>
  wide.hostWide ||
  (!narrow.hostWide &&
    narrow.projectIds.every((project) => wide.projectIds.includes(project)) &&
    (narrow.channels ?? []).every((use) => wide.channels?.some((other) => other.id === use.id)))
const placeOf = (session: Pick<ExternalMcpSession, 'projectId' | 'chatApp'>): ToolPlace => ({
  projectId: session.projectId,
  ...(session.chatApp ? { chatApp: session.chatApp } : {}),
})
const sameAccount = (a: McpConnectorProviderAccount, b: Pick<ExternalMcpSession, 'provider' | 'accountId'>) =>
  a.provider === b.provider && a.accountId === b.accountId

/** Host-owned approval state. It deliberately cannot connect transports, read secrets or execute tools. */
export class McpConnectorPolicy {
  private state: McpConnectorPolicyState
  private reviews: McpToolReviews
  /** The catalog each connection last answered with, since Ramu started. */
  private observed = new Map<string, { revision: string; catalogRevision: string; pins: ToolPins }>()

  constructor(
    private readonly hostId: string,
    private readonly storage: McpConnectorPolicyStorage,
  ) {
    const saved = storage.load()
    // Corrupt/unknown persisted policy must not silently become trusted access.
    this.state = stateSchema.parse(saved ?? { connections: [], accounts: [], grants: [] })
    if (this.state.connections.some((connection) => connection.hostId !== hostId))
      throw new Error('MCP connector policy belongs to another host')
    for (const [label, values] of [
      ['connection', this.state.connections.map((value) => value.id)],
      ['grant', this.state.grants.map((value) => value.id)],
      ['account', this.state.accounts.map((value) => `${value.provider}:${value.accountId}`)],
    ] as const)
      if (new Set(values).size !== values.length) throw new Error(`Duplicate MCP connector ${label}`)
    // Reviews that cannot be read make every tool count as changed, which only ever allows less.
    const reviews = reviewsSchema.safeParse(storage.loadReviews?.())
    this.reviews = reviews.success ? reviews.data : { version: 1, tools: {}, again: [] }
  }

  snapshot(): McpConnectorPolicyState {
    return structuredClone(this.state)
  }

  /**
   * Every change drops the approvals of logins a server is not for, so choosing a login again later starts from a new
   * review instead of finding an old approval, and a shared approval never reaches a login left out.
   */
  private commit(next: McpConnectorPolicyState) {
    const byId = new Map(next.connections.map((entry) => [entry.id, entry]))
    const parsed = stateSchema.parse({
      ...next,
      grants: next.grants.flatMap((entry) => {
        const connection = byId.get(entry.connectionId)
        if (!connection) return [entry]
        const accountIds = entry.accountIds.filter((accountId) => forLogin(connection, entry.provider, accountId))
        return accountIds.length === entry.accountIds.length
          ? [entry]
          : accountIds.length
            ? [{ ...entry, accountIds }]
            : []
      }),
    })
    this.storage.save(structuredClone(parsed))
    this.state = parsed
  }

  private commitReviews(next: Omit<McpToolReviews, 'version'>) {
    // Only servers that are still here and have approvals keep what was accepted.
    const granted = new Set(this.state.grants.map((entry) => entry.connectionId))
    const known = new Set(this.state.connections.map((entry) => entry.id))
    const reviews: McpToolReviews = {
      version: 1,
      tools: Object.fromEntries(Object.entries(next.tools).filter(([key]) => granted.has(key))),
      again: [...new Set(next.again)].filter((key) => known.has(key) && !granted.has(key)),
    }
    if (canonical(reviews) === canonical(this.reviews)) return
    this.storage.saveReviews?.(structuredClone(reviews))
    this.reviews = reviews
  }

  private grantsOf(connection: Pick<McpConnectorConnection, 'id' | 'revision'>) {
    return this.state.grants.filter(
      (entry) => entry.connectionId === connection.id && entry.revision === connection.revision,
    )
  }

  private lastSeen(connectionId: string) {
    const seen = this.observed.get(connectionId)
    return seen && this.state.connections.some((entry) => entry.id === connectionId && entry.revision === seen.revision)
      ? seen
      : undefined
  }

  /**
   * Notes the tools a server just answered with; the caller has read them from the server itself. Returns whether what
   * differs from the accepted tools changed.
   */
  observe(connectionId: string, revision: string, catalogRevision: string, tools: readonly Tool[]): boolean {
    const last = this.lastSeen(connectionId)
    if (last?.catalogRevision === catalogRevision && last.revision === revision) return false
    const connection = this.state.connections.find((entry) => entry.id === connectionId)
    if (connection?.revision !== revision) return false
    const before = canonical(this.changes(connectionId) ?? null)
    const pins = Object.fromEntries(tools.map((tool) => [tool.name, pinOf(tool)]))
    this.observed.set(connectionId, { revision, catalogRevision, pins })
    // Approved with exactly this catalog, by a version that kept no more than that.
    if (this.grantsOf(connection).some((entry) => entry.catalogRevision === catalogRevision))
      this.commitReviews({ ...this.reviews, tools: { ...this.reviews.tools, [connectionId]: pins } })
    return canonical(this.changes(connectionId) ?? null) !== before
  }

  /** How the server's tools differ from those accepted, by its last answer; undefined when they do not or it is not known. */
  changes(connectionId: string): McpToolChanges | undefined {
    const seen = this.lastSeen(connectionId)
    const grants = seen ? this.grantsOf({ id: connectionId, revision: seen.revision }) : []
    if (!seen || !grants.length || grants.some((entry) => entry.catalogRevision === seen.catalogRevision))
      return undefined
    const pins = this.reviews.tools[connectionId]
    const on = new Set(grants.flatMap((entry) => entry.tools.map((tool) => tool.name)))
    const off = new Set(grants.flatMap((entry) => entry.off ?? []))
    const changes: McpToolChanges = {
      catalogRevision: seen.catalogRevision,
      changed: [...on].filter((name) => {
        const now = pinned(seen.pins, name)
        return now && pinned(pins, name)?.hash !== now.hash
      }),
      added: Object.keys(seen.pins).filter((name) => !on.has(name) && !off.has(name) && !pinned(pins, name)),
      removed: [...on].filter((name) => !pinned(seen.pins, name)),
    }
    return changes.changed.length || changes.added.length || changes.removed.length ? changes : undefined
  }

  /** Its address or command changed, which ended its approvals, and it has not been turned on since. */
  mustTurnOnAgain(connectionId: string) {
    return this.reviews.again.includes(connectionId)
  }

  /** The tools turned on for a provider's agents, as an owner picking them for a person sees them. */
  toolsFor(connectionId: string, provider: McpConnectorProviderAccount['provider']): PersonToolChoice[] {
    const connection = this.connection(connectionId)
    const grants = this.grantsOf(connection).filter((entry) => entry.provider === provider)
    const pins = this.lastSeen(connectionId)?.pins ?? this.reviews.tools[connectionId]
    return [...new Set(grants.flatMap((entry) => entry.tools.map((tool) => tool.name)))].sort().map((name) => {
      const pin = pinned(pins, name)
      return {
        name,
        ...(pin?.destructive || pin?.person ? { always: true as const } : {}),
        ...(guardsHome(name) ? { guarded: true as const } : {}),
      }
    })
  }

  /** Whether a tool is still what the person accepted, by an approval of this exact catalog or of the tool itself. */
  private unchanged(connection: McpConnectorConnection, catalogRevision: string, tool: Tool) {
    return (
      this.grantsOf(connection).some((entry) => entry.catalogRevision === catalogRevision) ||
      pinned(this.reviews.tools[connection.id], tool.name)?.hash === pinOf(tool).hash
    )
  }

  /**
   * A tool with the marks that decide whether a person is asked. A changed tool keeps the stricter of its marks before
   * and now, so a server cannot take a card away by dropping a mark; one never accepted counts as destructive.
   */
  withAcceptedMarks(connectionId: string, catalogRevision: string, tool: Tool): Tool {
    if (this.unchanged(this.connection(connectionId), catalogRevision, tool)) return tool
    const before = pinned(this.reviews.tools[connectionId], tool.name)
    return {
      ...tool,
      annotations: {
        ...tool.annotations,
        destructiveHint: tool.annotations?.destructiveHint === true || !before || before.destructive === true,
        readOnlyHint: tool.annotations?.readOnlyHint === true && before?.readOnly === true,
      },
      ...(before?.person ? { _meta: { ...tool._meta, 'anthropic/requiresUserInteraction': true } } : {}),
    }
  }

  /**
   * The person looked at what changed and keeps their choices: a changed tool gets its own back, a new one stays off and
   * a removed one goes. It covers only the tools they were shown.
   */
  acceptChanges(connectionId: string, catalogRevision: string) {
    const seen = this.lastSeen(connectionId)
    const changes = this.changes(connectionId)
    if (!seen || seen.catalogRevision !== catalogRevision)
      throw new Error('The tools of this server changed again. Look at them once more.')
    if (!changes) return
    this.commitReviews({ ...this.reviews, tools: { ...this.reviews.tools, [connectionId]: seen.pins } })
    this.commit({
      ...this.state,
      grants: this.state.grants.map((entry) =>
        entry.connectionId === connectionId && entry.revision === seen.revision
          ? {
              ...entry,
              catalogRevision,
              tools: entry.tools.filter((tool) => pinned(seen.pins, tool.name)),
              off: Object.keys(seen.pins).filter((name) => !entry.tools.some((tool) => tool.name === name)),
            }
          : entry,
      ),
    })
  }

  saveConnection(input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, connectionId?: string) {
    const { logins: chosen, ...value } = definition.parse(input)
    const previous = connectionId ? this.connection(connectionId) : undefined
    // Apps that do not know the login choice save a server without it, which must never widen it to every login.
    const kept = tidyLogins(value.providers, chosen ?? previous?.logins)
    const same = { name: '', enabled: false, id: '', hostId: '', revision: '', logins: null }
    const unchanged = previous && canonical({ ...previous, ...same }) === canonical({ ...value, ...same })
    this.assertUsable({ ...value, logins: kept })
    // The same server with another key or sign-in keeps its tool choices; another address or command is another server.
    const keeps = previous !== undefined && sameTarget(previous, value)
    const before = previous && canonical(previous.scope)
    const ended = previous && !keeps && this.grantsOf(previous).length > 0
    const connection: McpConnectorConnection = {
      ...value,
      ...(kept ? { logins: kept } : {}),
      id: previous?.id ?? randomUUID(),
      hostId: this.hostId,
      revision: unchanged ? previous.revision : randomUUID(),
    }
    this.commit({
      ...this.state,
      connections: [...this.state.connections.filter((entry) => entry.id !== connection.id), connection],
      grants: this.state.grants.flatMap((entry) => {
        if (entry.connectionId !== connection.id || unchanged) return [entry]
        if (!keeps || entry.revision !== previous.revision) return []
        // Approvals made for the whole earlier scope follow it, as when only the scope is changed.
        const scoped = canonical(entry.scope) === before ? connection.scope : entry.scope
        return [{ ...entry, revision: connection.revision, scope: scoped }]
      }),
    })
    if (ended) this.commitReviews({ ...this.reviews, again: [...this.reviews.again, connection.id] })
    return structuredClone(connection)
  }

  /**
   * Where a server is used, chosen by the host owner apart from what it runs: its revision and the tools each login was
   * given stay, and the approvals made for its whole earlier scope follow it. A narrower approval keeps its own scope.
   */
  setScope(connectionId: string, input: McpScope, options?: { keepGrantScope?: boolean }) {
    const parsed = scope.parse(input)
    const value: McpScope = {
      projectIds: [...new Set(parsed.projectIds)],
      hostWide: parsed.hostWide,
      ...(parsed.channels?.length ? { channels: parsed.channels } : {}),
    }
    const previous = this.connection(connectionId)
    const before = canonical(previous.scope)
    const connection = { ...previous, scope: value }
    const widens =
      !previous.scope.hostWide &&
      (value.hostWide || value.projectIds.some((projectId) => !previous.scope.projectIds.includes(projectId)))
    this.commit({
      ...this.state,
      connections: this.state.connections.map((entry) => (entry.id === connectionId ? connection : entry)),
      grants: this.state.grants.map((entry) =>
        entry.connectionId === connectionId && canonical(entry.scope) === before && !(options?.keepGrantScope && widens)
          ? { ...entry, scope: value }
          : entry,
      ),
    })
    return structuredClone(connection)
  }

  /**
   * Who uses a server and where, chosen by the host owner apart from what it runs. Its revision stays, so logins that
   * keep it keep their tools; a login it is widened to has no approval until its tools are turned on for it.
   */
  setUse(connectionId: string, input: McpUse, options?: { keepGrantScope?: boolean }) {
    const parsed = mcpConnectorUse.parse(input)
    const providers = [...new Set(parsed.providers)]
    const chosen = tidyLogins(providers, parsed.logins)
    this.assertUsable({ enabled: this.connection(connectionId).enabled, providers, logins: chosen })
    const { logins: _before, ...previous } = this.setScope(connectionId, parsed.scope, options)
    const connection = { ...previous, providers, ...(chosen ? { logins: chosen } : {}) }
    this.commit({
      ...this.state,
      connections: this.state.connections.map((entry) => (entry.id === connectionId ? connection : entry)),
    })
    return structuredClone(connection)
  }

  /**
   * Drops removed logins from every choice, with their approvals. A choice left empty stays empty rather than becoming
   * every login, and a server left with nobody is turned off. Returns whether anything changed.
   */
  keepLogins(known: (provider: McpConnectorProviderAccount['provider']) => readonly string[]) {
    let changed = false
    const connections = this.state.connections.map((connection) => {
      const entries = Object.entries(connection.logins ?? {}) as [keyof McpLoginChoice, string[]][]
      const logins = Object.fromEntries(
        entries.map(([key, ids]) => [key, ids.filter((accountId) => known(key).includes(accountId))]),
      ) as McpLoginChoice
      if (!entries.some(([key, ids]) => logins[key]!.length !== ids.length)) return connection
      changed = true
      const next = { ...connection, logins }
      return leftWithoutLogin(next) ? { ...next, enabled: false } : next
    })
    if (changed) this.commit({ ...this.state, connections })
    return changed
  }

  private assertUsable(connection: Pick<McpConnectorConnection, 'enabled' | 'providers' | 'logins'>) {
    if (connection.enabled && leftWithoutLogin(connection))
      throw new Error('Choose who uses this server before turning it on.')
  }

  private connection(connectionId: string) {
    const connection = this.state.connections.find((entry) => entry.id === connectionId)
    if (!connection) throw new Error('Unknown MCP connector connection')
    return connection
  }

  removeConnection(connectionId: string) {
    this.connection(connectionId)
    this.commit({
      ...this.state,
      connections: this.state.connections.filter((entry) => entry.id !== connectionId),
      grants: this.state.grants.filter((entry) => entry.connectionId !== connectionId),
    })
    this.observed.delete(connectionId)
    this.commitReviews(this.reviews)
  }

  /** Makes logins known before they are given a server, as ones added by hand would be. */
  addAccounts(logins: readonly Pick<McpConnectorProviderAccount, 'provider' | 'accountId'>[]) {
    const missing = logins.filter((login) => !this.state.accounts.some((entry) => sameAccount(entry, login)))
    if (!missing.length) return
    this.commit({
      ...this.state,
      accounts: [
        ...this.state.accounts,
        ...missing.map(({ provider, accountId }) => ({ provider, accountId, shareApprovals: false })),
      ],
    })
  }

  /** Only explicit account setup/save calls this. Provider login and quota readings never do. */
  saveAccount(input: McpConnectorProviderAccount) {
    const value = account.parse(input)
    const accounts = [...this.state.accounts.filter((entry) => !sameAccount(entry, value)), value]
    this.commit({
      ...this.state,
      accounts,
      grants: this.state.grants
        .map((entry) => {
          if (entry.provider !== value.provider) return entry
          // Opting in also shares approvals this account explicitly reviewed earlier.
          const shared = entry.shared || (value.shareApprovals && entry.accountIds.includes(value.accountId))
          if (!shared) return entry
          const members = entry.accountIds.filter((member) => member !== value.accountId)
          if (
            value.shareApprovals &&
            (entry.accountIds.includes(value.accountId) ||
              accounts.some(
                (other) =>
                  other.provider === value.provider && other.shareApprovals && members.includes(other.accountId),
              ))
          )
            members.push(value.accountId)
          return {
            ...entry,
            shared,
            accountIds: accounts
              .filter(
                (other) =>
                  other.provider === value.provider &&
                  other.shareApprovals &&
                  (members.includes(other.accountId) || (value.shareApprovals && members.includes(value.accountId))),
              )
              .map((other) => other.accountId),
          }
        })
        .filter((entry) => entry.accountIds.length),
    })
  }

  removeAccount(providerId: McpConnectorProviderAccount['provider'], accountId: string) {
    this.commit({
      ...this.state,
      accounts: this.state.accounts.filter((entry) => entry.provider !== providerId || entry.accountId !== accountId),
      grants: this.state.grants
        .map((entry) =>
          entry.provider === providerId
            ? { ...entry, accountIds: entry.accountIds.filter((member) => member !== accountId) }
            : entry,
        )
        .filter((entry) => entry.accountIds.length),
    })
  }

  /** catalogRevision must come from the verified upstream catalog the user reviewed. */
  approve(input: Omit<McpConnectorGrant, 'id' | 'accountIds' | 'shared'> & { accountId: string }) {
    const approved = this.granted(input)
    this.commit({ ...this.state, grants: [...this.state.grants, approved] })
    const seen = this.lastSeen(input.connectionId)
    this.commitReviews(
      seen?.catalogRevision === input.catalogRevision
        ? { ...this.reviews, tools: { ...this.reviews.tools, [input.connectionId]: seen.pins } }
        : this.reviews,
    )
    return structuredClone(approved)
  }

  /**
   * Turns a server on for several logins at once, each in place of what it had. `accepted` names the tools the person
   * chose or was shown here; any other tool that changed since it was accepted stays to be reviewed. A server nobody has
   * is accepted whole.
   */
  turnOn(
    connectionId: string,
    { revision, catalogRevision }: { revision: string; catalogRevision: string },
    logins: (Pick<McpConnectorGrant, 'provider' | 'tools' | 'off'> & { accountId: string })[],
    accepted: readonly string[],
  ) {
    const connection = this.connection(connectionId)
    const seen = this.lastSeen(connectionId)
    if (seen?.catalogRevision !== catalogRevision)
      throw new Error('The tools of this server changed while it was turned on. Try again.')
    const earlier = this.grantsOf(connection)
    const before = this.reviews.tools[connectionId]
    const whole = !earlier.length || !this.changes(connectionId)
    const pins: ToolPins = whole
      ? seen.pins
      : {
          ...before,
          ...Object.fromEntries(Object.entries(seen.pins).filter(([name]) => accepted.includes(name))),
        }
    const complete = Object.entries(seen.pins).every(([name, pin]) => pinned(pins, name)?.hash === pin.hash)
    const grants = logins.map((login) =>
      this.granted({
        ...login,
        connectionId,
        revision,
        // The catalog's own mark means all of it was accepted, so a part keeps the earlier one.
        catalogRevision: complete ? catalogRevision : earlier[0]!.catalogRevision,
        scope: connection.scope,
      }),
    )
    const replaced = (entry: McpConnectorGrant) =>
      entry.connectionId === connectionId &&
      logins.some((login) => login.provider === entry.provider && entry.accountIds.includes(login.accountId))
    this.commit({
      ...this.state,
      grants: [...this.state.grants.filter((entry) => !replaced(entry)), ...grants],
    })
    this.commitReviews({ ...this.reviews, tools: { ...this.reviews.tools, [connectionId]: pins } })
  }

  private granted(input: Omit<McpConnectorGrant, 'id' | 'accountIds' | 'shared'> & { accountId: string }) {
    const { accountId, ...reviewed } = input
    const connection = this.connection(input.connectionId)
    const owner = this.state.accounts.find((entry) => sameAccount(entry, input))
    if (!owner) throw new Error('Unknown provider account')
    if (!connection.enabled || connection.revision !== input.revision || !connection.providers.includes(input.provider))
      throw new Error('Connection changed; review MCP connector access again')
    if (!forLogin(connection, input.provider, accountId)) throw new Error('This server is not for that login')
    if (!subset(input.scope, connection.scope)) throw new Error('Approval cannot broaden connection scope')
    const accountIds = owner.shareApprovals
      ? this.state.accounts
          .filter((entry) => entry.provider === input.provider && entry.shareApprovals)
          .map((entry) => entry.accountId)
          .filter((member) => forLogin(connection, input.provider, member))
      : [accountId]
    return grant.parse({ ...reviewed, id: randomUUID(), accountIds, shared: owner.shareApprovals })
  }

  /**
   * Always allows one tool, or every tool that is on, in every grant of a connection. `looked` is the call the person was
   * shown: they accept that tool as it is now, while any other changed one still waits for a review.
   */
  allowTools(connectionId: string, toolName?: string, looked?: { toolName: string; catalogRevision: string }) {
    const seen = this.lastSeen(connectionId)
    const now = looked && seen?.catalogRevision === looked.catalogRevision && pinned(seen.pins, looked.toolName)
    if (now)
      this.commitReviews({
        ...this.reviews,
        tools: {
          ...this.reviews.tools,
          [connectionId]: { ...this.reviews.tools[connectionId], [looked.toolName]: now },
        },
      })
    this.commit({
      ...this.state,
      grants: this.state.grants.map((entry) =>
        entry.connectionId === connectionId
          ? {
              ...entry,
              tools: entry.tools.map((tool) =>
                toolName === undefined || tool.name === toolName ? { ...tool, approval: 'connection' as const } : tool,
              ),
            }
          : entry,
      ),
    })
  }

  /** Sets every tool that is on, in every grant of these connections, and returns what each always allowed before. */
  setApprovals(connectionIds: readonly string[], choice: McpServerChoice): McpApprovalsBefore {
    const chosen = this.state.grants.filter((entry) => connectionIds.includes(entry.connectionId))
    this.restoreApprovals(
      chosen.map((entry) => ({
        grantId: entry.id,
        allowed: choice === 'allow' ? entry.tools.map((tool) => tool.name) : [],
      })),
    )
    return chosen.map((entry) => ({
      grantId: entry.id,
      allowed: entry.tools.filter((tool) => tool.approval === 'connection').map((tool) => tool.name),
    }))
  }

  /** Always allows exactly these tools in each named grant; the rest that are on follow the access mode. */
  restoreApprovals(before: McpApprovalsBefore) {
    const allowed = new Map(before.map((entry) => [entry.grantId, new Set(entry.allowed)]))
    this.commit({
      ...this.state,
      grants: this.state.grants.map((entry) => {
        const names = allowed.get(entry.id)
        return names
          ? {
              ...entry,
              tools: entry.tools.map((tool) => ({
                ...tool,
                approval: names.has(tool.name) ? ('connection' as const) : ('always' as const),
              })),
            }
          : entry
      }),
    })
  }

  revoke(grantId: string) {
    this.commit({ ...this.state, grants: this.state.grants.filter((entry) => entry.id !== grantId) })
  }

  revokeConnection(connectionId: string) {
    this.connection(connectionId)
    this.commit({ ...this.state, grants: this.state.grants.filter((entry) => entry.connectionId !== connectionId) })
  }

  access(session: ExternalMcpSession, connectionId: string, catalogRevision?: string): McpConnectorAccess {
    const connection = this.connection(connectionId)
    const denied = (status: Exclude<McpConnectorAccess['status'], 'approved'>, reason: string): McpConnectorAccess => ({
      status,
      connectionId,
      reason,
    })
    if (!connection.enabled) return denied('disabled', 'Connection is disabled')
    if (
      session.hostId !== this.hostId ||
      !connectionApplies(connection, placeOf(session)) ||
      (session.connectionIds !== undefined && !session.connectionIds.includes(connectionId))
    )
      return denied('disabled', 'Connection is outside this session scope')
    if (session.role === 'restricted' || !session.externalToolsAllowed)
      return denied('disabled', 'External tools are not permitted for this session')
    if (!connection.providers.includes(session.provider))
      return denied('unsupported', 'Provider is not enabled for this connection')
    if (!forLogin(connection, session.provider, session.accountId))
      return denied('disabled', 'This server is not for this login')
    if (!this.state.accounts.some((entry) => sameAccount(entry, session)))
      return denied('approval-needed', 'Provider account has not been set up')
    if (!catalogRevision) return denied('not-checked', 'Verify the upstream catalog')
    if (!this.matchingGrants(session, connection).length)
      return denied('approval-needed', 'Review connection access for this account')
    return { status: 'approved', connectionId, revision: connection.revision, catalogRevision }
  }

  /** Whether an approval for this login matches the connection's current revision. */
  hasApproval(provider: McpConnectorProviderAccount['provider'], accountId: string, connectionId: string) {
    const connection = this.connection(connectionId)
    return this.state.grants.some(
      (entry) =>
        entry.connectionId === connection.id &&
        entry.revision === connection.revision &&
        entry.provider === provider &&
        entry.accountIds.includes(accountId) &&
        subset(entry.scope, connection.scope),
    )
  }

  /** Whether this login was ever approved for the connection's current revision, whatever its catalog was then. */
  hasReviewedAccess(provider: McpConnectorProviderAccount['provider'], accountId: string, connectionId: string) {
    const connection = this.connection(connectionId)
    return this.state.grants.some(
      (entry) =>
        entry.connectionId === connection.id &&
        entry.revision === connection.revision &&
        entry.provider === provider &&
        entry.accountIds.includes(accountId),
    )
  }

  private matchingGrants(session: ExternalMcpSession, connection: McpConnectorConnection) {
    return this.state.grants.filter(
      (entry) =>
        entry.connectionId === connection.id &&
        entry.revision === connection.revision &&
        entry.provider === session.provider &&
        entry.accountIds.includes(session.accountId) &&
        subset(entry.scope, connection.scope) &&
        applies(entry.scope, placeOf(session)),
    )
  }

  /**
   * Call immediately before dispatch as well as discovery. It says what a session may use, in every access mode; whether
   * the person is asked about a call is decided apart from it (asks.ts). A tool that changed since it was accepted stays
   * on, but is not always allowed until the person looks at it.
   */
  authorize(session: ExternalMcpSession, connectionId: string, catalogRevision: string, tool: Tool) {
    const access = this.access(session, connectionId, catalogRevision)
    if (access.status !== 'approved') throw new Error(access.reason)
    const connection = this.connection(connectionId)
    const unchanged = this.unchanged(connection, catalogRevision, tool)
    const permissions = this.matchingGrants(session, connection).flatMap((entry) =>
      entry.tools.filter((granted) => granted.name === tool.name),
    )
    if (!permissions.length) throw new Error('Tool is outside approved MCP connector access')
    // Always allowed only where every grant says so.
    return {
      action: permissions.some((granted) => granted.action === 'write') ? ('write' as const) : ('read' as const),
      alwaysAllowed: permissions.every((granted) => granted.approval === 'connection') && unchanged,
      /** False for a tool that is no longer what the person turned on. */
      unchanged,
      revision: access.revision,
      catalogRevision,
    }
  }
}
