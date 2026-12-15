import { randomBytes, randomUUID } from 'node:crypto'
import { forgetHostSocket, runtimeInvoke, runtimePair, runtimeRenew } from '@ramu/client-runtime'
import type { ListedHostInfo } from '@ramu/shared/account'
import { requestPairing } from '@ramu/shared/pairRequest'
import type { AgentHostSummary } from '@ramu/shared/types'
import { HostCredentialStore, type HostCredentialScope } from '../credentials/store'
import type { Workspace } from '../workspace/workspace'
import { hostDisplayName } from './hostName'

const KEY = 'agent-hosts'
/** Renew a pairing's token this long before it would expire. */
const RENEW_BEFORE_MS = 14 * 24 * 60 * 60_000

interface AgentHost {
  id: string
  name: string
  address: string
  /** This host's device id on the other host, to recognise it in that host's device list. */
  deviceId: string
  credential: string
  expiresAt: number | null
  addedAt: number
  /** Names it went by before the host renamed itself, newest first, so an agent naming it the old way still finds it. */
  formerNames?: string[]
  /** Its id under Your hosts in the Ramu account, when it was linked through the account rather than with a code. */
  listedId?: string
  /** Its durable id, from the pairing or, for an older pairing, from what it said since. */
  hostId?: string
}

/** The Ramu account this host is signed in to: its listed hosts, and pairing messages it carries to one of them. */
export interface AgentHostAccount {
  /** Empty while signed out. */
  hosts(): Promise<ListedHostInfo[]>
  relay(hostId: string, path: string, body: unknown, signal?: AbortSignal): Promise<{ status: number; body: unknown }>
}

/** A person at the other host answers; its request lapses after five minutes, so waiting longer cannot help. */
const ACCOUNT_LINK_MS = 6 * 60_000
/** How long an agent's own call waits for that answer before it is told the number to have approved. */
const AGENT_WAIT_MS = 20_000

const NAME_MAX = 80
const FORMER_NAMES_KEPT = 5

interface Index {
  /** Scopes this host's credentials; created once. */
  hostId: string
  hosts: AgentHost[]
}

/**
 * Other Ramu hosts this host's agents may start threads on. A person at this host adds one with a pairing code from that
 * host, which pairs this host there as a `host` device: limited to starting, checking and messaging the threads it
 * starts, under that host's access ceiling. The token stays in the OS credential store; forgetting removes it here, and
 * revoking it on the other host ends it there.
 */
export class AgentHostService {
  constructor(
    private readonly workspace: Workspace,
    private readonly credentials = new HostCredentialStore(),
    private readonly account?: AgentHostAccount,
    /** The number to show the person here while a link waits for approval on the other host. */
    private readonly onCode?: (listedId: string, code: string) => void,
  ) {}

  /** Links through the account that wait for a person at the other host. */
  private readonly linking = new Map<string, { name: string; code: Promise<string>; done: Promise<AgentHostSummary> }>()

  private index(): Index {
    const index = this.workspace.getAppState<Index | null>(KEY, null)
    if (index?.hostId) return index
    const created = { hostId: randomUUID(), hosts: [] }
    this.workspace.setAppState(KEY, created)
    return created
  }

  private scope(index: Index, host: Pick<AgentHost, 'id'>): HostCredentialScope {
    return { hostId: index.hostId, integration: 'host-pairing', connectionId: host.id, accountId: 'device' }
  }

  list(): AgentHostSummary[] {
    return this.index().hosts.map(({ id, name, address, deviceId, expiresAt, addedAt, listedId, hostId }) => ({
      id,
      name,
      address,
      deviceId,
      expiresAt,
      addedAt,
      ...(listedId ? { listedId } : {}),
      ...(hostId ? { hostId } : {}),
    }))
  }

  /**
   * The host a name in an agent's words points at: exact name first, then a name it went by before, then a unique name
   * that contains it.
   */
  find(named: string): AgentHostSummary | null {
    const wanted = named.trim().toLowerCase()
    const hosts = this.index().hosts
    const summary = (host: AgentHost) => this.list().find((entry) => entry.id === host.id) ?? null
    const exact = hosts.filter((host) => host.name.toLowerCase() === wanted || host.id === named)
    if (exact.length === 1) return summary(exact[0]!)
    const former = hosts.filter((host) => host.formerNames?.some((name) => name.toLowerCase() === wanted))
    if (!exact.length && former.length === 1) return summary(former[0]!)
    const partial = hosts.filter((host) => host.name.toLowerCase().includes(wanted))
    return partial.length === 1 ? summary(partial[0]!) : null
  }

  /**
   * Takes the name a host reports for itself, so it is called here what it is called everywhere. Its previous name is
   * kept as a former name. A name another added host already has is not taken, so names stay distinct.
   */
  private follow(id: string, reported: unknown) {
    if (typeof reported !== 'string') return
    const name = reported
      // eslint-disable-next-line no-control-regex -- strips control characters on purpose
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, NAME_MAX)
    const index = this.index()
    const host = index.hosts.find((entry) => entry.id === id)
    if (!name || !host || host.name === name) return
    if (index.hosts.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) return
    const formerNames = [host.name, ...(host.formerNames ?? [])]
      .filter((former, at, all) => former.toLowerCase() !== name.toLowerCase() && all.indexOf(former) === at)
      .slice(0, FORMER_NAMES_KEPT)
    this.workspace.setAppState(KEY, {
      ...index,
      hosts: index.hosts.map((entry) => (entry.id === id ? { ...entry, name, formerNames } : entry)),
    })
  }

  async add(address: string, code: string, name?: string): Promise<AgentHostSummary> {
    const trimmed = address.trim()
    if (!/^https?:\/\//i.test(trimmed)) throw new Error('Enter the host’s address, such as http://100.64.0.2:7788.')
    const label = name?.trim().slice(0, 80) || new URL(trimmed).hostname
    if (this.list().some((host) => host.name.toLowerCase() === label.toLowerCase()))
      throw new Error(`A host named ${label} is already added. Choose another name.`)
    const paired = await runtimePair(trimmed, code.trim(), `${hostDisplayName()} (agents)`, 'host')
    const index = this.index()
    const host = {
      id: randomUUID(),
      name: label,
      address: trimmed,
      deviceId: paired.deviceId,
      credential: '',
      expiresAt: paired.expiresAt ?? null,
      addedAt: Date.now(),
      ...(paired.hostId ? { hostId: paired.hostId } : {}),
    }
    host.credential = await this.credentials.put(this.scope(index, host), paired.token)
    // Read again: another host may have been added while this one's token was being stored.
    const latest = this.index()
    this.workspace.setAppState(KEY, { ...latest, hosts: [...latest.hosts, host] })
    return this.list().find((entry) => entry.id === host.id)!
  }

  /**
   * The host an agent named: an added one, or else one listed in this host's Ramu account, which is linked through the
   * account first. A person there approves it, so a call that hears nothing yet says which number to approve; the link
   * finishes on its own once they do. A refusal is passed on as it is.
   */
  async resolve(named: string): Promise<AgentHostSummary | null> {
    const found = this.find(named)
    if (found || !this.account) return found
    const listing = await this.account.hosts().catch(() => [])
    const wanted = named.trim().toLowerCase()
    const exact = listing.filter((host) => host.name.toLowerCase() === wanted || host.id === named.trim())
    const partial = listing.filter((host) => host.name.toLowerCase().includes(wanted))
    const match = exact.length === 1 ? exact[0] : !exact.length && partial.length === 1 ? partial[0] : undefined
    if (!match) return null
    const link = this.linkListed(match)
    let timer: ReturnType<typeof setTimeout> | undefined
    const waited = await Promise.race([
      link.done,
      new Promise<null>((resolve) => (timer = setTimeout(resolve, AGENT_WAIT_MS, null))),
    ]).finally(() => clearTimeout(timer))
    if (waited) return waited
    const code = await Promise.race([link.code, link.done.then(() => '')])
    throw new Error(
      `${match.name} has not approved this link yet. Ask the person to open Hosts and phones there and allow the request showing ${code}, or to run \`ramu pair --approve ${code.replace(/\s/g, '')}\` there. Then try again.`,
    )
  }

  /** Links a host listed in this host's Ramu account, without a pairing code, once a person there approves it. */
  async addViaAccount(listedId: string): Promise<AgentHostSummary> {
    if (!this.account) throw new Error('Sign in to the Ramu account first.')
    const listed = (await this.account.hosts()).find((host) => host.id === listedId)
    if (!listed) throw new Error('That host is not listed in your Ramu account.')
    return this.linkListed(listed).done
  }

  /** The one link to `listed` in progress, started if there is none. */
  private linkListed(listed: ListedHostInfo) {
    const running = this.linking.get(listed.id)
    if (running) return running
    let shown!: (code: string) => void
    const code = new Promise<string>((resolve) => (shown = resolve))
    const done = this.link(listed, (number) => {
      shown(number)
      this.onCode?.(listed.id, number)
    }).finally(() => this.linking.delete(listed.id))
    // An agent that stopped waiting leaves no one listening; the next try reads the outcome.
    done.catch(() => {})
    const link = { name: listed.name, code, done }
    this.linking.set(listed.id, link)
    return link
  }

  /**
   * Pairs this host there as a `host` device through the account, by the same exchange as a nearby request: the token
   * is derived on both sides and never crosses the account, and the host's addresses come back sealed to it.
   */
  private async link(listed: ListedHostInfo, onCode: (code: string) => void): Promise<AgentHostSummary> {
    const account = this.account!
    const linked = this.index().hosts.find((host) => host.listedId === listed.id)
    if (linked) return this.list().find((entry) => entry.id === linked.id)!
    const label =
      listed.name
        // eslint-disable-next-line no-control-regex -- strips control characters on purpose
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, NAME_MAX) || 'Ramu host'
    if (this.list().some((host) => host.name.toLowerCase() === label.toLowerCase()))
      throw new Error(`A host named ${label} is already added. Forget it first to link it through the account.`)
    const signal = AbortSignal.timeout(ACCOUNT_LINK_MS)
    const paired = await requestPairing({
      post: (path, body, aborted) => account.relay(listed.id, path, body, aborted),
      name: `${hostDisplayName()} (agents)`,
      kind: 'host',
      random: (bytes) => new Uint8Array(randomBytes(bytes)),
      onCode,
      signal,
    }).catch((error: unknown) => {
      if (signal.aborted)
        throw new Error(
          `${label} was not approved in time. Try again and allow it there, or pair it with \`ramu pair\` there and \`ramu hosts add\` here.`,
        )
      throw new Error(`${label} refused the link: ${error instanceof Error ? error.message : String(error)}`)
    })
    // The account lists hosts, so it could name one of its own: the answer has to come from the host that was asked for.
    if (paired.hostId !== listed.hostKey) throw new Error(`${label} is not the host your Ramu account listed.`)
    const addresses = paired.addresses ?? []
    if (paired.kind !== 'host' || !addresses.length) {
      // An older host paired this as a device instead. It is not used as one: it removes itself there.
      if (addresses[0])
        await runtimeInvoke(
          { kind: 'http', url: addresses[0], token: paired.token },
          'network.revoke',
          [paired.deviceId],
          { timeoutMs: 10_000 },
        ).catch(() => {})
      throw new Error(
        `${label} runs an older Ramu that cannot link through the account. Update it, or pair it with \`ramu pair\` there and \`ramu hosts add\` here.`,
      )
    }
    let address = addresses[0]!
    for (const candidate of addresses) {
      const reachable = await fetch(new URL('/health', candidate), { signal: AbortSignal.timeout(4000) }).then(
        () => true,
        () => false,
      )
      if (reachable) {
        address = candidate
        break
      }
    }
    const index = this.index()
    const host: AgentHost = {
      id: randomUUID(),
      name: label,
      address,
      deviceId: paired.deviceId,
      credential: '',
      expiresAt: paired.expiresAt ?? null,
      addedAt: Date.now(),
      listedId: listed.id,
      hostId: paired.hostId,
    }
    host.credential = await this.credentials.put(this.scope(index, host), paired.token)
    // Read again: another host may have been added while this one's token was being stored.
    const latest = this.index()
    this.workspace.setAppState(KEY, { ...latest, hosts: [...latest.hosts, host] })
    return this.list().find((entry) => entry.id === host.id)!
  }

  /** Records the durable id an added host reported for itself, for a pairing made before hosts sent it. */
  learnHostId(id: string, hostId: string): void {
    const index = this.index()
    const host = index.hosts.find((entry) => entry.id === id)
    if (!host || host.hostId) return
    this.workspace.setAppState(KEY, {
      ...index,
      hosts: index.hosts.map((entry) => (entry.id === id ? { ...entry, hostId } : entry)),
    })
  }

  async forget(id: string): Promise<void> {
    const index = this.index()
    const host = index.hosts.find((entry) => entry.id === id)
    if (!host) return
    this.workspace.setAppState(KEY, { ...index, hosts: index.hosts.filter((entry) => entry.id !== id) })
    // Close the connection still open with its token, then drop the token itself.
    const token = await this.credentials.read(this.scope(index, host), host.credential).catch(() => null)
    if (token) forgetHostSocket({ kind: 'http', url: host.address, token })
    await this.credentials.remove(this.scope(index, host), host.credential).catch(() => {})
  }

  /** Calls a method the other host allows a host pairing to make. Its answers and refusals are returned as they are. */
  async invoke(id: string, method: string, args: unknown[], operationKey?: string): Promise<unknown> {
    const index = this.index()
    const host = index.hosts.find((entry) => entry.id === id)
    if (!host) throw new Error('That host is no longer added for agents.')
    const token = await this.credentials.read(this.scope(index, host), host.credential)
    const answer = await runtimeInvoke({ kind: 'http', url: host.address, token }, method, args, {
      timeoutMs: 30_000,
      ...(operationKey ? { operationKey } : {}),
    })
    // The host names itself in its project list; an older host does not, and keeps the name it was added under.
    if (method === 'hostThreads.projects' && answer && typeof answer === 'object')
      this.follow(id, (answer as { hostName?: unknown }).hostName)
    return answer
  }

  /** Renews tokens that expire soon, so a pairing keeps working while this host runs. Failures retry next time. */
  async renew(now = Date.now()): Promise<void> {
    for (const host of this.index().hosts) {
      if (host.expiresAt === null || host.expiresAt - now > RENEW_BEFORE_MS) continue
      try {
        const index = this.index()
        const token = await this.credentials.read(this.scope(index, host), host.credential)
        const renewed = await runtimeRenew(host.address, token)
        if (!renewed) continue
        await this.credentials.update(this.scope(index, host), host.credential, renewed.token)
        const latest = this.index()
        this.workspace.setAppState(KEY, {
          ...latest,
          hosts: latest.hosts.map((entry) =>
            entry.id === host.id ? { ...entry, expiresAt: renewed.expiresAt } : entry,
          ),
        })
      } catch {
        // Offline or refused: the next renewal pass tries again, and a revoked pairing simply stops working.
      }
    }
  }
}
