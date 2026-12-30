import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { McpConnectorPolicyState } from '@ramu/shared/mcp'
import type { ExternalMcpCall } from './gateway'
import type { McpConnectorPolicyStorage } from './policy'

interface AppState {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}
const callSchema = z.strictObject({
  id: z.string().uuid(),
  sessionId: z.string().min(1).max(200),
  hostId: z.string().uuid(),
  connectionId: z.string().min(1).max(200),
  serviceAccountId: z.string().min(1).max(200),
  provider: z.enum(['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']),
  accountId: z.string().min(1).max(200),
  projectId: z.string().max(200).nullable(),
  revision: z.string().min(1).max(200),
  catalogRevision: z.string().min(1).max(200),
  toolName: z.string().min(1).max(200),
  action: z.enum(['read', 'write']),
  outcome: z.enum(['pending', 'completed', 'tool-error', 'unknown']),
  updatedAt: z.number().int().nonnegative(),
})
const documentSchema = z.strictObject({
  version: z.literal(1),
  hostId: z.string().uuid(),
  policy: z.unknown(),
  calls: z.array(callSchema).max(1000),
})
type Document = z.infer<typeof documentSchema>
const key = 'mcp-connectors:v1'
/** In a row of its own: a version of Ramu that predates it refuses a policy with fields it does not know. */
const reviewsKey = 'mcp-connector-reviews:v1'

/** The tools turned off, by grant: Ramu 1.2.1 refuses a policy that names them, and with it every server. */
const offKey = 'mcp-connector-tools-off:v1'
const offSchema = z.strictObject({ version: z.literal(1), off: z.record(z.string(), z.array(z.string())) })
const withGrants = z.looseObject({
  grants: z.array(z.looseObject({ id: z.string(), off: z.array(z.string()).optional() })),
})

/** One SQLite app_state row is replaced atomically by Workspace.setAppState.
 * Definitions, opaque references and outcome metadata only; no arguments, output or credential values. */
export class McpConnectorStorage implements McpConnectorPolicyStorage {
  private document: Document
  readonly hostId: string
  private savedOff: string

  constructor(private readonly state: AppState) {
    const saved = state.getAppState<unknown>(key, null)
    this.document = documentSchema.parse(
      saved ?? {
        version: 1,
        hostId: randomUUID(),
        policy: { connections: [], accounts: [], grants: [] },
        calls: [],
      },
    )
    this.hostId = this.document.hostId
    const off = offSchema.safeParse(state.getAppState<unknown>(offKey, null)).data?.off ?? {}
    this.savedOff = JSON.stringify(off)
    const read = withGrants.safeParse(this.document.policy)
    const inPolicy = !!read.data?.grants.some((grant) => grant.off)
    if (read.success)
      this.document.policy = {
        ...read.data,
        grants: read.data.grants.map((grant) =>
          !grant.off && Object.hasOwn(off, grant.id) ? { ...grant, off: off[grant.id] } : grant,
        ),
      }
    if (this.document.calls.some((call) => call.hostId !== this.hostId))
      throw new Error('MCP connector outcomes belong to another host')
    // A process restart cannot establish whether an interrupted upstream operation completed.
    const calls = this.document.calls.map((call) =>
      call.outcome === 'pending' ? { ...call, outcome: 'unknown' as const } : call,
    )
    if (saved === null || inPolicy || calls.some((call, index) => call !== this.document.calls[index]))
      this.commit({ ...this.document, calls })
  }

  private commit(document: Document) {
    const parsed = documentSchema.parse(document)
    const { grants } = withGrants.safeParse(parsed.policy).data ?? {}
    if (grants) {
      const off = Object.fromEntries(grants.flatMap((grant) => (grant.off ? [[grant.id, grant.off]] : [])))
      // Calls are recorded here too, and leave it as it is.
      if (JSON.stringify(off) !== this.savedOff) this.state.setAppState(offKey, { version: 1, off })
      this.savedOff = JSON.stringify(off)
    }
    this.state.setAppState(
      key,
      structuredClone(
        grants
          ? {
              ...parsed,
              policy: { ...(parsed.policy as object), grants: grants.map(({ off: _off, ...grant }) => grant) },
            }
          : parsed,
      ),
    )
    this.document = parsed
  }

  load() {
    return structuredClone(this.document.policy)
  }

  save(policy: McpConnectorPolicyState) {
    this.commit({ ...this.document, policy: structuredClone(policy) })
  }

  loadReviews() {
    return this.state.getAppState<unknown>(reviewsKey, null)
  }

  saveReviews(reviews: unknown) {
    this.state.setAppState(reviewsKey, reviews)
  }

  record(call: ExternalMcpCall) {
    if (call.hostId !== this.hostId) throw new Error('MCP connector outcome belongs to another host')
    const previous = this.document.calls.find((entry) => entry.id === call.id)
    if (previous) {
      const { outcome: _outcome, updatedAt: _time, ...identity } = previous
      if (Object.entries(identity).some(([name, value]) => call[name as keyof ExternalMcpCall] !== value))
        throw new Error('MCP connector call identity changed')
      if (previous.outcome !== 'pending' && previous.outcome !== call.outcome)
        throw new Error('MCP connector outcome is already recorded')
    }
    let calls = [...this.document.calls.filter((entry) => entry.id !== call.id), { ...call, updatedAt: Date.now() }]
    while (calls.length > 1000) {
      const discard = calls.findIndex((entry) => entry.outcome === 'completed' || entry.outcome === 'tool-error')
      if (discard === -1) throw new Error('Inspect uncertain MCP connector calls before starting more operations')
      calls = calls.filter((_entry, index) => index !== discard)
    }
    this.commit({ ...this.document, calls })
  }

  outcomes() {
    return structuredClone(this.document.calls)
  }
}
