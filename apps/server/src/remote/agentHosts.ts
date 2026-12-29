import { randomBytes, randomUUID } from 'node:crypto'
import { fetchHost, forgetHostSocket, runtimeInvoke, runtimePair, runtimeRenew } from '@ramu/client-runtime'
import { findPairLink, parsePairInput } from '@ramu/contracts'
import type { ListedHostInfo } from '@ramu/shared/account'
import { findLinkedHost, normalizeHostName } from '@ramu/shared/hostLinks'
import { learnedRoutes, verifyHost } from '@ramu/shared/hostProof'
import { fallbackRoutes } from '@ramu/shared/networkLabel'
import { requestPairing } from '@ramu/shared/pairRequest'
import { onOwnNetwork } from '@ramu/shared/sealed'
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
  /** That host's key: every call to it is sealed to this, and never falls back. Absent until it is known. */
  sealKey?: string
  /** Its other addresses, as it named them itself, tried when the saved one leads nowhere. */
  routes?: string[]
  /** That host turned this link away since: its pairing was removed there, or it needs a key this host never got. */
  refused?: true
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

/** How often a host whose key is not known is asked for it, while calls to it work without. */
const KEY_RETRY_MS = 10 * 60_000

/** How long calls go to another address of a host before its saved one is tried first again. */
const DETOUR_MS = 10 * 60_000
/** How often a host that answers is asked for its addresses. */
const ROUTES_READ_MS = 60 * 60_000

/** The call never left this host, so sending it another way cannot run it twice. */
const neverSent = (error: unknown) => (error as { notSent?: unknown } | null)?.notSent === true

const NAME_MAX = 80
const FORMER_NAMES_KEPT = 5

const endpointOf = (host: Pick<AgentHost, 'address' | 'sealKey'>, token: string) => ({
  kind: 'http' as const,
  url: host.address,
  token,
  ...(host.sealKey ? { sealKey: host.sealKey } : {}),
})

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
    /** Announced whenever linked hosts change (added, forgotten or renamed), so open apps refresh in place. */
    private readonly onChanged?: () => void,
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
    return this.index().hosts.map(
      ({ id, name, address, deviceId, expiresAt, addedAt, listedId, hostId, formerNames, refused }) => ({
        id,
        name,
        address,
        deviceId,
        expiresAt,
        addedAt,
        ...(listedId ? { listedId } : {}),
        ...(hostId ? { hostId } : {}),
        ...(formerNames?.length ? { formerNames } : {}),
        ...(refused ? { refused } : {}),
      }),
    )
  }

  /**
   * The host a name or id points at, using the shared host-matching rules: durable `hostId`, link `id`, exact
   * normalized name (ignoring `.local`), `formerNames`, then an unambiguous partial match. A link the other host ended
   * is not one, so the person is asked to link again instead of every call failing.
   */
  find(named: string): AgentHostSummary | null {
    const found = findLinkedHost(named, this.list())
    return found && !found.refused ? found : null
  }

  /** Remembers whether the other host still accepts this link, so no screen calls an ended link linked. */
  private setRefused(id: string, refused: boolean) {
    const index = this.index()
    const host = index.hosts.find((entry) => entry.id === id)
    if (!host || !!host.refused === refused) return
    this.workspace.setAppState(KEY, {
      ...index,
      hosts: index.hosts.map((entry) => {
        if (entry.id !== id) return entry
        const { refused: _refused, ...rest } = entry
        return refused ? { ...rest, refused: true as const } : rest
      }),
    })
    this.onChanged?.()
  }

  /**
   * Saves a new pairing. One for a host that is already here (the same durable id, or the same name when either side's
   * id is unknown) takes that entry's place and id, so its threads stay followed and its old token goes.
   */
  private async save(paired: Omit<AgentHost, 'id' | 'credential' | 'addedAt'>, token: string) {
    const same = (entry: AgentHost) =>
      entry.hostId && paired.hostId
        ? entry.hostId === paired.hostId
        : normalizeHostName(entry.name) === normalizeHostName(paired.name)
    const index = this.index()
    const id = index.hosts.find(same)?.id ?? randomUUID()
    const credential = await this.credentials.put(this.scope(index, { id }), token)
    // Read again: another host may have been added while this one's token was being stored.
    const latest = this.index()
    const replaced = latest.hosts.find((entry) => entry.id === id)
    const others = latest.hosts.filter((entry) => entry.id !== id)
    // Two machines may share a name; an agent names one of them, so they stay distinct here.
    let name = paired.name
    for (let n = 2; others.some((entry) => normalizeHostName(entry.name) === normalizeHostName(name)); n++)
      name = `${paired.name.slice(0, NAME_MAX - 4)} ${n}`
    const formerNames = replaced
      ? [replaced.name, ...(replaced.formerNames ?? [])]
          .filter((former, at, all) => former.toLowerCase() !== name.toLowerCase() && all.indexOf(former) === at)
          .slice(0, FORMER_NAMES_KEPT)
      : []
    const listedId = paired.listedId ?? replaced?.listedId
    const host: AgentHost = {
      ...paired,
      id,
      name,
      credential,
      addedAt: Date.now(),
      ...(listedId ? { listedId } : {}),
      ...(formerNames.length ? { formerNames } : {}),
    }
    this.workspace.setAppState(KEY, { ...latest, hosts: [...others, host] })
    if (replaced) await this.dropCredential(latest, replaced)
    await this.claim(id)
    this.onChanged?.()
    return this.list().find((entry) => entry.id === id)!
  }

  /** Closes the connection still open with a link's token, then drops the token itself. */
  private async dropCredential(index: Index, host: AgentHost) {
    const token = await this.credentials.read(this.scope(index, host), host.credential).catch(() => null)
    const detour = this.detours.get(host.id)
    this.detours.delete(host.id)
    this.routesRead.delete(host.id)
    if (token)
      for (const address of [host.address, ...(detour ? [detour.address] : [])])
        forgetHostSocket(endpointOf({ ...host, address }, token))
    await this.credentials.remove(this.scope(index, host), host.credential).catch(() => {})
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
    this.onChanged?.()
  }

  /**
   * Claims a newly created host pairing on the other host and learns its true name and durable id right away, so the
   * pairing is never dropped as an unused orphan and matching works by both the chosen alias and the host's own name.
   */
  private async claim(id: string): Promise<void> {
    try {
      const index = this.index()
      const host = index.hosts.find((entry) => entry.id === id)
      if (!host) return
      const token = await this.credentials.read(this.scope(index, host), host.credential)
      const answer = await runtimeInvoke(endpointOf(host, token), 'hostThreads.projects', [], {
        timeoutMs: 5_000,
      })
      if (answer && typeof answer === 'object') {
        const reported = answer as { hostName?: unknown; hostId?: unknown }
        if (typeof reported.hostId === 'string' && reported.hostId) this.learnHostId(id, reported.hostId)
        this.follow(id, reported.hostName)
      }
    } catch {
      // Best-effort: an older or briefly unreachable host keeps the pairing and claims on its first real call.
    }
  }

  async add(address: string, code: string, name?: string): Promise<AgentHostSummary> {
    // A pairing link brings the host's key, so the code is sealed to it from anywhere.
    const link = findPairLink(address) ? parsePairInput(address) : null
    const trimmed = link?.url ?? address.trim()
    if (!/^https?:\/\//i.test(trimmed)) throw new Error('Enter the host’s address, such as http://100.64.0.2:7788.')
    const spoken = code.trim() || link?.code
    if (!spoken) throw new Error('Enter the pairing code from ramu pair on that host.')
    const label = name?.trim().slice(0, 80) || new URL(trimmed).hostname
    const paired = await runtimePair(trimmed, spoken, `${hostDisplayName()} (agents)`, 'host', link?.key)
    return this.save(
      {
        name: label,
        address: trimmed,
        deviceId: paired.deviceId,
        expiresAt: paired.expiresAt ?? null,
        ...(paired.hostId ? { hostId: paired.hostId } : {}),
        ...(paired.sealKey ? { sealKey: paired.sealKey } : {}),
      },
      paired.token,
    )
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
    const linked = this.index().hosts.find(
      (host) => host.listedId === listed.id || (!!listed.hostKey && host.hostId === listed.hostKey),
    )
    if (linked && !linked.refused) return this.list().find((entry) => entry.id === linked.id)!
    const label =
      listed.name
        // eslint-disable-next-line no-control-regex -- strips control characters on purpose
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, NAME_MAX) || 'Ramu host'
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
          endpointOf({ address: addresses[0], sealKey: paired.sealKey }, paired.token),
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
    return this.save(
      {
        name: label,
        address,
        deviceId: paired.deviceId,
        expiresAt: paired.expiresAt ?? null,
        listedId: listed.id,
        hostId: paired.hostId,
        routes: learnedRoutes(addresses),
        ...(paired.sealKey ? { sealKey: paired.sealKey } : {}),
      },
      paired.token,
    )
  }

  private readonly detours = new Map<string, { address: string; until: number }>()
  private readonly routesRead = new Map<string, number>()

  private prove(host: AgentHost, token: string, address: string) {
    return verifyHost({
      fetch: fetchHost,
      baseUrl: address,
      deviceId: host.deviceId,
      token,
      ...(host.hostId ? { expectedHostId: host.hostId } : {}),
      challenge: randomBytes(16).toString('hex'),
      signal: AbortSignal.timeout(4000),
    })
  }

  /**
   * Makes a call at the host's saved address, or at another of its addresses while the saved one leads nowhere, as when
   * its name cannot be looked up. Only a call that was never sent goes the other way.
   */
  private async byRoute<T>(host: AgentHost, token: string, call: (address: string) => Promise<T>): Promise<T> {
    const detour = this.detours.get(host.id)
    if (detour) {
      if (Date.now() < detour.until) {
        try {
          return await call(detour.address)
        } catch (error) {
          if (!neverSent(error)) throw error
        }
      }
      this.detours.delete(host.id)
      forgetHostSocket(endpointOf({ ...host, address: detour.address }, token))
    }
    try {
      return await call(host.address)
    } catch (error) {
      if (!neverSent(error)) throw error
      const address = await this.otherRoute(host, token)
      if (!address) throw error
      this.detours.set(host.id, { address, until: Date.now() + DETOUR_MS })
      return call(address)
    }
  }

  /**
   * Another address on this host's own network where the same host proves itself, or null. Only for a link that knows
   * its host's id and key: calls there are sealed to that key, so the token never crosses the network in clear.
   */
  private async otherRoute(host: AgentHost, token: string): Promise<string | null> {
    if (!host.sealKey || !host.hostId) return null
    const others = fallbackRoutes(host.routes ?? []).filter(
      (address) => address !== host.address && onOwnNetwork(address),
    )
    return Promise.any(
      others.map(async (address) => {
        if ((await this.prove(host, token, address)).state !== 'verified') throw new Error('Not that host')
        return address
      }),
    ).catch(() => null)
  }

  /** Keeps the addresses a host that just answered names for itself, for when this one stops working. */
  private async learnRoutes(host: AgentHost, token: string): Promise<void> {
    if (!host.hostId || Date.now() - (this.routesRead.get(host.id) ?? -Infinity) < ROUTES_READ_MS) return
    this.routesRead.set(host.id, Date.now())
    const answer = await this.prove(host, token, this.detours.get(host.id)?.address ?? host.address)
    if (answer.state !== 'verified') return
    const index = this.index()
    const known = index.hosts.find((entry) => entry.id === host.id)
    if (!known || !answer.routes.length || known.routes?.join() === answer.routes.join()) return
    this.workspace.setAppState(KEY, {
      ...index,
      hosts: index.hosts.map((entry) => (entry.id === host.id ? { ...entry, routes: answer.routes } : entry)),
    })
  }

  private readonly keyAsked = new Map<string, number>()

  /**
   * The link with its host's key, asked for first when it is not known yet. The key is taken only from an address on
   * this host's own network that proves itself, tried beside the saved one when that is a tunnel's. The token goes
   * unsealed only to a host that just proved itself and did not say it takes nothing unsealed there.
   */
  private async sealed(host: AgentHost, token: string): Promise<AgentHost> {
    if (host.sealKey) return host
    const now = Date.now()
    if (!host.refused && now - (this.keyAsked.get(host.id) ?? -Infinity) < KEY_RETRY_MS) return host
    const ask = (address: string) => this.prove(host, token, address)
    const first = await ask(host.address)
    if (first.state === 'mismatch')
      throw new Error(`Another host answers at the address of ${host.name}. Link it again; only a person can.`)
    if (first.state === 'forgotten') {
      this.setRefused(host.id, true)
      throw this.notAccepted(host)
    }
    // Only a link from before hosts had an id is one whose host may be too old to prove itself.
    if (first.state === 'unsupported' && !host.hostId) return host
    if (first.state !== 'verified')
      throw new Error(`${host.name} did not answer. Check that it is on and reachable, then try again.`)
    for (const address of new Set([host.address, ...first.routes])) {
      if (!onOwnNetwork(address)) continue
      const answer = address === host.address ? first : await ask(address)
      if (answer.state !== 'verified' || !answer.sealKey) continue
      return this.keepKey(host, token, answer.sealKey)
    }
    if (first.sealedOnly) {
      this.setRefused(host.id, true)
      throw Object.assign(
        new Error(
          `${host.name} takes only encrypted connections from outside its network, and this link has no key for it. Link it again; only a person can.`,
        ),
        { status: 401 },
      )
    }
    this.keyAsked.set(host.id, now)
    return host
  }

  private notAccepted(host: AgentHost): Error {
    return Object.assign(
      new Error(`${host.name} no longer accepts this link. The person needs to link it again; only they can.`),
      { status: 401 },
    )
  }

  /** Keeps a link's first key, never another, and has its token replaced: until now it could be read on the way. */
  private async keepKey(host: AgentHost, token: string, sealKey: string): Promise<AgentHost> {
    const index = this.index()
    const known = index.hosts.find((entry) => entry.id === host.id)
    if (!known || known.credential !== host.credential) return host
    if (known.sealKey) return known
    forgetHostSocket(endpointOf(host, token))
    const kept: AgentHost = { ...known, sealKey }
    this.workspace.setAppState(KEY, {
      ...index,
      hosts: index.hosts.map((entry) => (entry.id === host.id ? kept : entry)),
    })
    await this.renewOne(kept).catch(() => {})
    this.onChanged?.()
    return this.index().hosts.find((entry) => entry.id === host.id) ?? kept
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
    await this.dropCredential(index, host)
    this.onChanged?.()
  }

  /** Calls a method the other host allows a host pairing to make. Its answers and refusals are returned as they are. */
  async invoke(id: string, method: string, args: unknown[], operationKey?: string): Promise<unknown> {
    const index = this.index()
    const saved = index.hosts.find((entry) => entry.id === id)
    if (!saved) throw new Error('That host is no longer added for agents.')
    const host = await this.sealed(saved, await this.credentials.read(this.scope(index, saved), saved.credential))
    const token = await this.credentials.read(this.scope(index, host), host.credential)
    const answer = await this.byRoute(host, token, (address) =>
      runtimeInvoke(endpointOf({ ...host, address }, token), method, args, {
        timeoutMs: 30_000,
        ...(operationKey ? { operationKey } : {}),
      }),
    ).catch((error: unknown) => {
      const status = (error as { status?: number } | null)?.status
      // The host was updated since it was last asked: ask again before the next call.
      if (status === 426) this.keyAsked.delete(id)
      if (status !== 401) throw error
      this.setRefused(id, true)
      throw this.notAccepted(host)
    })
    this.setRefused(id, false)
    void this.learnRoutes(host, token).catch(() => {})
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
        const token = await this.credentials.read(this.scope(this.index(), host), host.credential)
        const sealed = await this.sealed(host, token)
        // Learning the key renews the token already.
        if (sealed.expiresAt === host.expiresAt) await this.renewOne(sealed)
      } catch {
        // Offline or refused: the next renewal pass tries again, and a revoked pairing simply stops working.
      }
    }
  }

  private async renewOne(host: AgentHost): Promise<void> {
    const index = this.index()
    const token = await this.credentials.read(this.scope(index, host), host.credential)
    const renewed = await runtimeRenew(host.address, token, host.sealKey)
    if (!renewed) return
    await this.credentials.update(this.scope(index, host), host.credential, renewed.token)
    const latest = this.index()
    this.workspace.setAppState(KEY, {
      ...latest,
      hosts: latest.hosts.map((entry) => (entry.id === host.id ? { ...entry, expiresAt: renewed.expiresAt } : entry)),
    })
  }
}
