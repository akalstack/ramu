import type { PersonServer, PersonServerChange } from '@ramu/shared/personTools'

const PERSON_TOOLS = 'channel-people-tools'
const SERVERS_KEPT = 100
const TOOLS_KEPT = 2000

/**
 * The MCP servers each person who can ask may use, by their entry in People. An entry here, even with no server yet, is
 * the level **Can ask and use tools**. Kept apart from the entries, so undoing an introduction never brings back access,
 * and from the owner's own always allow list: neither changes the other.
 */
export class PersonToolsStore {
  constructor(
    private readonly getState: <T>(key: string, fallback: T) => T,
    private readonly setState: (key: string, value: unknown) => void,
  ) {}

  private all(): Record<string, PersonServer[]> {
    return this.getState<Record<string, PersonServer[]>>(PERSON_TOOLS, {})
  }

  private put(personId: string, servers: PersonServer[] | null) {
    const { [personId]: _before, ...rest } = this.all()
    this.setState(PERSON_TOOLS, servers ? { ...rest, [personId]: servers } : rest)
  }

  /** Null for someone who may only ask. */
  of(personId: string): PersonServer[] | null {
    return this.all()[personId] ?? null
  }

  /** Lets them use tools, with none picked yet, or takes every tool away. */
  allow(personId: string, on: boolean) {
    if (!on) this.put(personId, null)
    else if (!this.of(personId)) this.put(personId, [])
  }

  change(personId: string, serverId: string, change: PersonServerChange) {
    const servers = this.of(personId)
    if (!servers) throw new Error('Let this person use tools first.')
    const before = servers.find((server) => server.id === serverId)
    if (change.use === null)
      return this.put(
        personId,
        servers.filter((server) => server !== before),
      )
    if (!before && !change.use) throw new Error('This person cannot use that server.')
    if (!before && servers.length >= SERVERS_KEPT) throw new Error('That is too many servers for one person.')
    const next: PersonServer = {
      ...(before ?? { id: serverId, careful: true, tools: {} }),
      use: change.use ?? before!.use,
      ...(change.careful === undefined ? {} : { careful: change.careful }),
    }
    if (change.tool) {
      const { [change.tool.name]: _before, ...tools } = next.tools
      if (change.tool.use && Object.keys(tools).length >= TOOLS_KEPT) throw new Error('That is too many tools.')
      next.tools = change.tool.use ? { ...tools, [change.tool.name]: change.tool.use } : tools
    }
    this.put(personId, before ? servers.map((server) => (server === before ? next : server)) : [...servers, next])
  }

  /** One person's two entries become one: what either could use stays, and where they differ, asking wins. */
  merge(intoId: string, fromId: string) {
    const [into, from] = [this.of(intoId), this.of(fromId)]
    this.put(fromId, null)
    if (!from) return
    const merged = (into ?? []).map((server) => {
      const other = from.find((item) => item.id === server.id)
      if (!other) return server
      const tools: PersonServer['tools'] = {}
      for (const name of new Set([...Object.keys(server.tools), ...Object.keys(other.tools)]))
        tools[name] =
          (server.tools[name] ?? server.use) === 'free' && (other.tools[name] ?? other.use) === 'free' ? 'free' : 'ask'
      return {
        id: server.id,
        use: server.use === 'free' && other.use === 'free' ? ('free' as const) : ('ask' as const),
        careful: server.careful || other.careful,
        tools,
      }
    })
    this.put(intoId, [...merged, ...from.filter((item) => !merged.some((server) => server.id === item.id))])
  }

  /** Only people who can still ask keep tools, so allowing someone again starts with none. */
  keep(canAsk: (personId: string) => boolean) {
    const all = this.all()
    const kept = Object.entries(all).filter(([personId]) => canAsk(personId))
    if (kept.length < Object.keys(all).length) this.setState(PERSON_TOOLS, Object.fromEntries(kept))
  }
}
