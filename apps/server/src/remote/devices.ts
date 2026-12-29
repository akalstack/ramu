// Paired devices for network clients. Each device holds its own token, so one lost phone is revoked without touching the rest.
// The file is read on every check, so `ramu devices revoke` takes effect without a restart. Only hashes are stored.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { AUTH_SCHEME } from '@ramu/contracts'
import type { DeviceRefusal } from '@ramu/shared/types'
import {
  AUTOMATIC_PERMISSIONS,
  DEVICE_PERMISSIONS,
  permissionsFor,
  grantActive,
  isDevicePermission,
  type DevicePermission,
  type PermissionGrant,
  type PermissionSetting,
} from '@ramu/shared/devicePermissions'
import {
  PROOF_WINDOW_MS,
  isDevicePublicKey,
  verifyProof,
  type ProofCheck,
  type ProofPurpose,
} from '@ramu/shared/deviceProof'

export const PAIRING_TTL_MS = 10 * 60_000
/** Used by software moments after it is made, so it need not last as long as a code a person reads out. */
const AGENT_PAIRING_TTL_MS = 60_000
const MAX_PENDING = 5
const MAX_NAME = 60
// No 0/O/1/I/L, so a code read aloud or off a screen is not mistyped.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const DEVICE_TTL_MS = 30 * 24 * 60 * 60_000
export type DeviceRole = 'owner' | 'viewer'
const LAST_SEEN_WRITE_MS = 5 * 60_000

export interface DeviceInfo {
  id: string
  name: string
  createdAt: number
  lastSeenAt: number | null
  expiresAt: number | null
  role: DeviceRole
  /** What an owner device may use; absent on view-only devices and paired hosts. */
  permissions?: Partial<Record<DevicePermission, PermissionGrant>>
  /** Permissions the host refused for good; requests for them are declined without asking again. */
  blocked?: DevicePermission[]
  /**
   * Another Ramu host whose agents start threads here. It may only start, check and message the threads it started, and
   * list projects; it receives no events. Absent for phones and desktops.
   */
  kind?: 'host'
  /**
   * The most access a thread a host pairing starts may have here, whatever it asks for; default edits. On a computer it
   * is what the agent pairing that follows its Agents permission gets, so it can be chosen before that pairing exists.
   */
  maxAccess?: HostAccess
  /** Its agents may read a thread here by its link. Kept on a computer and on the agent pairing that follows it alike. */
  readsThreads?: boolean
  /** How long this device stays paired without use, overriding the host's default; absent uses the default. */
  lifetimeDays?: number | 'never'
  /** The device's own OS, as it described itself when it connected. Absent until it does. */
  os?: import('@ramu/shared/types').DeviceOs
  /** The agent pairing that follows this device's Agents permission. */
  agentHost?: { id: string; maxAccess: HostAccess; readsThreads?: boolean }
  /** The name the device gave itself when it paired, kept once it was renamed so the rename can be undone. */
  pairedName?: string
  /** It was turned away for connecting without end-to-end encryption, and has not connected with it since. */
  refused?: DeviceRefusal
}
export type HostAccess = 'edits' | 'auto' | 'full'

/**
 * A computer paired again under another name (over another VPN or address) uses the same device key, and its app keeps
 * only the new pairing. The entries it left behind, of the same kind and unused since the new one was paired, fold
 * into the one in use: their permissions, blocked choices, chosen name, lifetime and agent links carry over, so the
 * computer is one device here and its permissions are not split across entries. Returns whether anything folded.
 */
function foldSameComputer(file: { devices: DeviceRecord[] }, record: DeviceRecord): boolean {
  if (!record.key) return false
  const left = file.devices
    .filter(
      (other) =>
        other !== record &&
        other.key === record.key &&
        other.kind === record.kind &&
        (other.lastSeenAt ?? other.createdAt) < record.createdAt,
    )
    .sort((a, b) => (a.lastSeenAt ?? a.createdAt) - (b.lastSeenAt ?? b.createdAt))
  if (!left.length) return false
  for (const old of left) {
    if (record.role === 'owner' && old.permissions) record.permissions = { ...record.permissions, ...old.permissions }
    if (old.blocked?.length) record.blocked = [...new Set([...(record.blocked ?? []), ...old.blocked])]
    // A name the person gave the computer outlasts the one it gave itself when it paired again.
    if (old.pairedName && !record.pairedName) {
      record.pairedName = record.name
      record.name = old.name
    }
    record.lifetimeDays ??= old.lifetimeDays
    record.maxAccess ??= old.maxAccess
    record.readsThreads ??= old.readsThreads
    record.agentHost ??= old.agentHost
    record.os ??= old.os
    if (old.agentsOff) record.agentsOff = true
    for (const device of file.devices) if (device.agentsOf === old.id) device.agentsOf = record.id
  }
  file.devices = file.devices.filter((device) => !left.includes(device))
  return true
}
export const isHostAccess = (value: unknown): value is HostAccess =>
  value === 'edits' || value === 'auto' || value === 'full'
/**
 * A grant whose credential never made an authenticated request is dropped after this long: the pairing response was lost
 * or the device could not save it, so nobody holds the token and the grant would otherwise sit in the list forever.
 */
export const ORPHAN_GRANT_MS = 7 * 24 * 60 * 60_000
/** A renewed token is accepted until the client first uses it; an unused one is dropped after this long. */
export const RENEWAL_PENDING_MS = 7 * 24 * 60 * 60_000
/** The replaced token keeps working briefly so requests already in flight finish. */
export const RENEWAL_OVERLAP_MS = 2 * 60_000
interface DeviceRecord extends DeviceInfo {
  tokenHash: string
  /** The device whose Agents permission this host pairing follows. Absent on one paired with a person's code. */
  agentsOf?: string
  /** The person here switched Agents off or denied it, so it is asked for again rather than granted on its own. */
  agentsOff?: true
  /** Set when pairing redeems and cleared by the first authenticated request: nobody has proven they hold the token. */
  unclaimed?: true
  /** It has connected sealed, so its token is refused from then on when it arrives unsealed, on every route. */
  sealed?: true
  /** Issued by `renew` and not used yet; promoted on its first authenticated request. */
  nextTokenHash?: string
  nextIssuedAt?: number
  /** The token a promotion replaced, valid until `previousUntil`. */
  previousTokenHash?: string
  previousUntil?: number
  /**
   * The public key the current token is bound to: requests with it need a proof signed by that key. Absent on a device
   * paired before keys, which uses its token alone until its next renewal binds one.
   */
  key?: string
  /** The key the renewed token will be bound to, when the renewal is what binds one. */
  nextKey?: string
  /** The key the replaced token was bound to, for its overlap. */
  previousKey?: string
}

/**
 * The proof sent with a token and what it is for. `'proven'` re-checks a connection that already proved itself when it
 * opened, such as a stream still open when its device is looked up again.
 */
export type TokenProof = { header: string | undefined; purpose: ProofPurpose } | 'proven'
/** Why a token was refused, when the token itself was right: the device can tell a clock problem from a lost key. */
export type ProofRefusal = Exclude<ProofCheck, { ok: true }>['reason'] | 'replayed'
interface PendingCode {
  /** Non-secret handle for listing, cancelling and following one offer. */
  id: string
  /** Who created it (a dialog or the CLI); a new offer from the same owner replaces its previous unused one. */
  owner?: string
  role: DeviceRole
  codeHash: string
  expiresAt: number
  /** Made for this device's agents: it can only become a host pairing, which follows that device's Agents permission. */
  agentsOf?: string
  /** The permissions the device that let this one in holds; the new one gets no more than these. */
  ceiling?: DevicePermission[]
}
/** How an offer ended, kept briefly so the host can show exactly which offer was used or cancelled. */
interface SettledOffer {
  id: string
  state: 'redeemed' | 'cancelled'
  at: number
  deviceId?: string
}
const SETTLED_KEEP = 20
const SETTLED_MS = 60 * 60_000
export type OfferStatus =
  | { state: 'pending'; expiresAt: number; role: DeviceRole }
  | { state: 'redeemed'; device: DeviceInfo | null }
  | { state: 'cancelled' }
  | { state: 'expired' }
  | { state: 'unknown' }
interface DeviceFile {
  devices: DeviceRecord[]
  pending: PendingCode[]
  settled?: SettledOffer[]
  /** Chosen on the host in Settings. Absent means the server default (`RAMU_DEVICE_TOKEN_DAYS`, else 30 days). */
  lifetimeDays?: number | 'never'
  /** What a newly paired full-access device holds. Absent means every permission. */
  defaultPermissions?: DevicePermission[]
}
export const MAX_LIFETIME_DAYS = 3650
export type DeviceLifetime = number | 'never'
export const validLifetime = (value: unknown): value is DeviceLifetime =>
  value === 'never' || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_LIFETIME_DAYS)

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
/** "k7qm2-x9rtd" and "K7QM2X9RTD" are the same code. */
const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')
const cleanName = (name: string | undefined) =>
  (name ?? '')
    // Controls and text-direction marks could rewrite the line a name is shown in, in a terminal or a dialog.
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .trim()
    .slice(0, MAX_NAME) || 'Unnamed device'

export class DeviceStore {
  private readonly seen = new Map<string, number>()
  /** Proofs already accepted, by device and nonce, until they could no longer pass the time check. */
  private readonly usedProofs = new Map<string, number>()
  /** Why the last `authenticate` or `renew` refused a token that was itself valid; null otherwise. */
  lastProofRefusal: ProofRefusal | null = null
  /** Told of every device that joins, however it did, so the person here hears of it. */
  joined?: (device: DeviceInfo) => void
  /** A paired computer's agents paired, replacing any earlier pairing of theirs. */
  agentsPaired?: () => void
  /** A device was turned away for connecting without encryption; told once a minute at most for each. */
  turnedAway?: (device: DeviceInfo) => void

  /** Checks the proof a bound token needs. A token with no key needs none. */
  private proves(record: DeviceRecord, key: string | undefined, token: string, proof: TokenProof, now: number) {
    this.lastProofRefusal = null
    if (!key || proof === 'proven') return true
    const check = verifyProof(key, token, proof.purpose, proof.header, now)
    if (!check.ok) {
      this.lastProofRefusal = check.reason
      return false
    }
    for (const [used, at] of this.usedProofs) if (now - at > 2 * PROOF_WINDOW_MS) this.usedProofs.delete(used)
    const id = `${record.id}:${check.nonce}`
    if (this.usedProofs.has(id)) {
      this.lastProofRefusal = 'replayed'
      return false
    }
    // Bounded, so a flood of valid proofs from one device cannot grow it without limit.
    if (this.usedProofs.size >= 10_000) this.usedProofs.delete(this.usedProofs.keys().next().value!)
    this.usedProofs.set(id, check.at)
    return true
  }
  constructor(
    private readonly path: string,
    private readonly lifetimeMs: number | null = DEVICE_TTL_MS,
  ) {
    if (lifetimeMs !== null && (!Number.isSafeInteger(lifetimeMs) || lifetimeMs <= 0))
      throw new Error('Device lifetime must be positive milliseconds, or null for never')
  }

  private read(): DeviceFile {
    if (!existsSync(this.path)) return { devices: [], pending: [] }
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8'))
      return {
        devices: Array.isArray(parsed.devices) ? parsed.devices : [],
        pending: Array.isArray(parsed.pending) ? parsed.pending : [],
        ...(Array.isArray(parsed.settled) ? { settled: parsed.settled } : {}),
        ...(validLifetime(parsed.lifetimeDays) ? { lifetimeDays: parsed.lifetimeDays } : {}),
        ...(Array.isArray(parsed.defaultPermissions)
          ? { defaultPermissions: parsed.defaultPermissions.filter(isDevicePermission) }
          : {}),
      }
    } catch {
      return { devices: [], pending: [] }
    }
  }

  /** How long an unused device stays paired: the host's saved choice, else the server default. */
  /** A device's own lifetime when one was chosen for it, else the host's. */
  private lifetimeFor(file: DeviceFile, record: Pick<DeviceInfo, 'lifetimeDays'>): number | null {
    if (record.lifetimeDays === undefined) return this.lifetimeOf(file)
    return record.lifetimeDays === 'never' ? null : record.lifetimeDays * 86_400_000
  }

  /**
   * Keeps one device paired for `days` without use, or forever, or by the host's default (`undefined`). The expiry is
   * worked out again from the device's last use, so shortening it can end a device that has been away longer.
   */
  setDeviceLifetime(id: string, days: number | 'never' | undefined): void {
    if (days !== undefined && days !== 'never' && !(Number.isInteger(days) && days >= 1 && days <= 3650))
      throw new Error('Choose between 1 and 3650 days, or never.')
    const file = this.read()
    const record = file.devices.find((entry) => entry.id === id)
    if (!record) throw new Error('That device is no longer paired')
    if (days === undefined) delete record.lifetimeDays
    else record.lifetimeDays = days
    const lifetime = this.lifetimeFor(file, record)
    record.expiresAt = lifetime === null ? null : (record.lastSeenAt ?? record.createdAt) + lifetime
    this.write(file)
  }

  /**
   * Takes the name a device gives itself now in place of the one it paired with, which may have been its network's. A
   * name someone chose for it stays. Its agents' own entry is named after it, so that follows. Returns whether any changed.
   */
  private nameItself(file: { devices: DeviceRecord[] }, record: DeviceRecord, name: string | undefined): boolean {
    if (!name?.trim() || record.kind === 'host') return false
    const own = cleanName(name)
    if (own === 'Unnamed device') return false
    const change = (entry: DeviceRecord, next: string) => {
      if ((entry.pairedName ?? entry.name) === next) return false
      if (entry.pairedName) entry.pairedName = next
      else entry.name = next
      return true
    }
    const agents = file.devices
      .filter((entry) => entry.agentsOf === record.id)
      .map((entry) => change(entry, cleanName(`${own} (agents)`)))
    return [change(record, own), ...agents].some(Boolean)
  }

  /** Renames a paired device, or with `null` gives it back the name it paired with. */
  rename(id: string, name: string | null): DeviceInfo {
    const file = this.read()
    const record = file.devices.find((entry) => entry.id === id)
    if (!record) throw new Error('That device is no longer paired')
    const original = record.pairedName ?? record.name
    const chosen = name === null ? '' : cleanName(name)
    if (name === null || chosen === original || chosen === 'Unnamed device') {
      record.name = original
      delete record.pairedName
    } else {
      record.pairedName = original
      record.name = chosen
    }
    this.write(file)
    return this.list().find((entry) => entry.id === id)!
  }

  /**
   * What a device says it runs on, and the name it goes by, which an app before this did not send; written only when
   * something changed, since devices describe themselves on every connect.
   */
  describe(id: string, os: import('@ramu/shared/types').DeviceOs, name?: string): void {
    const file = this.read()
    const record = file.devices.find((entry) => entry.id === id)
    if (!record) return
    const named = this.nameItself(file, record, name)
    if (JSON.stringify(record.os) === JSON.stringify(os)) {
      if (named) this.write(file)
      return
    }
    record.os = os
    // Now that the host knows it is a phone or tablet, what it picked up but cannot use is dropped.
    const offered = permissionsFor(os)
    if (record.permissions)
      record.permissions = Object.fromEntries(
        Object.entries(record.permissions).filter(([permission]) => offered.includes(permission as DevicePermission)),
      )
    if (record.blocked) record.blocked = record.blocked.filter((permission) => offered.includes(permission))
    this.write(file)
  }

  private lifetimeOf(file: DeviceFile): number | null {
    if (file.lifetimeDays === undefined) return this.lifetimeMs
    return file.lifetimeDays === 'never' ? null : file.lifetimeDays * 86_400_000
  }

  /** The saved choice and the default it overrides, for Settings. */
  lifetime(): { days: DeviceLifetime; saved: boolean } {
    const file = this.read()
    if (file.lifetimeDays !== undefined) return { days: file.lifetimeDays, saved: true }
    return { days: this.lifetimeMs === null ? 'never' : Math.round(this.lifetimeMs / 86_400_000), saved: false }
  }

  /**
   * Changes how long devices stay paired. Each paired device picks it up the next time it connects (its expiry slides
   * with use); a device that is already expired stays expired. `null` goes back to the server default.
   */
  setLifetime(days: DeviceLifetime | null): void {
    if (days !== null && !validLifetime(days))
      throw new Error(`Lifetime must be 1 to ${MAX_LIFETIME_DAYS} days, or never`)
    const { lifetimeDays: _previous, ...rest } = this.read()
    this.write(days === null ? rest : { ...rest, lifetimeDays: days })
  }

  /** What a new full-access device holds when it pairs. */
  defaultPermissions(): DevicePermission[] {
    return this.read().defaultPermissions ?? [...AUTOMATIC_PERMISSIONS]
  }

  setDefaultPermissions(permissions: DevicePermission[]): void {
    if (!Array.isArray(permissions) || !permissions.every(isDevicePermission)) throw new Error('Invalid permissions')
    this.write({ ...this.read(), defaultPermissions: [...new Set(permissions)] })
  }

  /** Whether this device may use a permission now. A viewer or a paired host never may. */
  allows(id: string, permission: DevicePermission, now = Date.now()): boolean {
    const device = this.read().devices.find((entry) => entry.id === id)
    if (!device || device.role === 'viewer' || device.kind === 'host') return false
    // A grant a phone picked up, from the host's defaults or before it said what it is, counts for nothing.
    if (!permissionsFor(device.os).includes(permission)) return false
    return grantActive(device.permissions?.[permission], now)
  }

  /**
   * Whether a host pairing may act now. One made for a device's agents ends with that device's Agents permission, so
   * a grant that expires or is revoked also stops its agents. One paired with a person's code stands on its own.
   */
  hostPairingActive(device: DeviceInfo, now = Date.now()): boolean {
    const record = this.read().devices.find((entry) => entry.id === device.id)
    if (!record) return false
    return !record.agentsOf || this.allows(record.agentsOf, 'agents', now)
  }

  /** The device whose Agents permission a host pairing follows, when it was paired for that device's agents. */
  agentsOwner(device: DeviceInfo, now = Date.now()): DeviceInfo | undefined {
    const owner = this.read().devices.find((entry) => entry.id === device.id)?.agentsOf
    return owner ? this.list(now).find((entry) => entry.id === owner) : undefined
  }

  /**
   * A short-lived code for this device's computer to pair its agents. Redeeming it replaces any earlier agent pairing of
   * the device, so turning agents off and on leaves one; until then the earlier one keeps working, since a code that is
   * never used must not end a link. The caller has already checked the Agents permission.
   */
  agentPairingCode(id: string, now = Date.now()): string {
    const file = this.read()
    const device = file.devices.find((entry) => entry.id === id)
    if (!device || device.role === 'viewer' || device.kind === 'host')
      throw new Error('Only a device with full access can pair its agents.')
    if (!permissionsFor(device.os).includes('agents'))
      throw new Error('A phone or tablet has no agents to pair. Pair the computer they run on.')
    this.write({
      ...file,
      pending: file.pending.filter((offer) => offer.agentsOf !== id),
    })
    const { code, offerId } = this.createCode(now)
    const next = this.read()
    this.write({
      ...next,
      pending: next.pending.map((offer) =>
        offer.id === offerId ? { ...offer, agentsOf: id, expiresAt: now + AGENT_PAIRING_TTL_MS } : offer,
      ),
    })
    return code
  }

  /** What this device holds, as shown to it and in Settings. */
  permissionsOf(id: string, now = Date.now()): Record<DevicePermission, PermissionGrant | null> {
    const device = this.read().devices.find((entry) => entry.id === id)
    return Object.fromEntries(
      DEVICE_PERMISSIONS.map((permission) => {
        if (!device || device.role === 'viewer' || !permissionsFor(device.os).includes(permission))
          return [permission, null]
        const grant = device.permissions?.[permission]
        return [permission, grantActive(grant, now) ? grant! : null]
      }),
    ) as Record<DevicePermission, PermissionGrant | null>
  }

  /**
   * Sets the most access threads a host pairing starts here may have, on the pairing or on the computer whose agents it
   * follows, keeping the two the same. Host-only, like the rest of device administration.
   */
  setMaxAccess(id: string, access: HostAccess): void {
    if (!isHostAccess(access)) throw new Error('Invalid access')
    this.setForAgents(id, { maxAccess: access })
  }

  /** Lets a host's agents read a thread here by its link, or stops it. Host-only, and kept as the access ceiling is. */
  setReadsThreads(id: string, readsThreads: boolean): void {
    this.setForAgents(id, { readsThreads })
  }

  /** Read afresh, so turning it off holds for a host that is connected now. */
  readsThreads(id: string): boolean {
    return this.read().devices.find((entry) => entry.id === id)?.readsThreads === true
  }

  private setForAgents(id: string, change: Pick<DeviceRecord, 'maxAccess' | 'readsThreads'>): void {
    const file = this.read()
    const device = file.devices.find((entry) => entry.id === id)
    if (!device) throw new Error('That device is no longer paired')
    if (device.kind !== 'host' && device.role === 'viewer')
      throw new Error('A view-only device runs no agents here, so it has no access ceiling.')
    const owner = device.agentsOf ?? (device.kind === 'host' ? null : device.id)
    this.write({
      ...file,
      devices: file.devices.map((entry) =>
        entry.id === id || entry.id === owner || (owner !== null && entry.agentsOf === owner)
          ? { ...entry, ...change }
          : entry,
      ),
    })
  }

  /** Grants for a while or for good, or revokes. Host-only, like the rest of device administration. */
  setPermission(id: string, permission: DevicePermission, grant: PermissionGrant | null, now = Date.now()): void {
    if (!isDevicePermission(permission)) throw new Error('Invalid permission')
    const file = this.read()
    const device = file.devices.find((entry) => entry.id === id)
    if (!device) throw new Error('That device is no longer paired')
    if (device.role === 'viewer')
      throw new Error('A view-only device cannot hold permissions. Pair it with full access.')
    if (grant && !permissionsFor(device.os).includes(permission))
      throw new Error('Agents is for another computer. A phone or tablet has no agents of its own.')
    const current = device.permissions ?? {}
    const next = Object.fromEntries(
      Object.entries({ ...current, [permission]: grant }).filter(
        (entry): entry is [string, PermissionGrant] => !!entry[1] && grantActive(entry[1], now),
      ),
    )
    // The host allowing it itself lifts a "never".
    const blocked = grant ? device.blocked?.filter((entry) => entry !== permission) : device.blocked
    this.write({
      ...file,
      devices: file.devices.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              permissions: next,
              ...(blocked?.length ? { blocked } : { blocked: undefined }),
              ...(grant && permission === 'agents' && { agentsOff: undefined }),
            }
          : entry,
      ),
    })
  }

  /** Sets where a permission stands, as Settings does: allowed until revoked, ask first, or blocked. */
  setState(id: string, permission: DevicePermission, setting: PermissionSetting, now = Date.now()): void {
    if (setting === 'blocked') return this.block(id, permission)
    this.setPermission(id, permission, setting === 'allowed' ? { until: null } : null, now)
    if (setting === 'ask' && permission === 'agents') this.agentsSwitchedOff(id)
    if (setting === 'allowed' || !this.blocked(id).includes(permission)) return
    // Off (`ask`) lifts a block, so the device may request it again.
    const file = this.read()
    this.write({
      ...file,
      devices: file.devices.map((entry) => {
        if (entry.id !== id) return entry
        const blocked = entry.blocked?.filter((item) => item !== permission)
        return { ...entry, blocked: blocked?.length ? blocked : undefined }
      }),
    })
  }

  /** Refuses a permission for good: it is removed and further requests for it are declined without asking. */
  block(id: string, permission: DevicePermission): void {
    this.setPermission(id, permission, null)
    const file = this.read()
    this.write({
      ...file,
      devices: file.devices.map((entry) =>
        entry.id === id ? { ...entry, blocked: [...new Set([...(entry.blocked ?? []), permission])] } : entry,
      ),
    })
  }

  /** Agents was switched off or denied here: it is only granted again when the person here allows it. */
  agentsSwitchedOff(id: string): void {
    const file = this.read()
    this.write({
      ...file,
      devices: file.devices.map((entry) => (entry.id === id ? { ...entry, agentsOff: true } : entry)),
    })
  }

  /**
   * Whether a device's Agents may be granted without asking: it already holds Terminals, which runs anything here, so
   * letting its computer's agents start threads (within their access ceiling) adds nothing it could not already do.
   * Never after the person here switched Agents off, denied or blocked it.
   */
  agentsFollowTerminal(id: string, now = Date.now()): boolean {
    const device = this.read().devices.find((entry) => entry.id === id)
    if (!device || device.agentsOff || device.blocked?.includes('agents')) return false
    return permissionsFor(device.os).includes('agents') && this.allows(id, 'terminal', now)
  }

  blocked(id: string): DevicePermission[] {
    return this.read().devices.find((entry) => entry.id === id)?.blocked ?? []
  }

  /** The device's last connection closed: what it was allowed once ends. */
  endSession(id: string): void {
    const file = this.read()
    const device = file.devices.find((entry) => entry.id === id)
    if (!device?.permissions || !Object.values(device.permissions).some((grant) => grant?.session)) return
    const kept = Object.fromEntries(Object.entries(device.permissions).filter(([, grant]) => !grant?.session))
    this.write({
      ...file,
      devices: file.devices.map((entry) => (entry.id === id ? { ...entry, permissions: kept } : entry)),
    })
  }

  private write(file: DeviceFile) {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const temp = `${this.path}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(file, null, 2), { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, this.path)
  }

  /** A one-time code for a new device. The most recent few stay valid; older ones are dropped. */
  createCode(
    now = Date.now(),
    role: DeviceRole = 'owner',
    owner?: string,
    ceiling?: DevicePermission[],
  ): { code: string; expiresAt: number; offerId: string } {
    if (role !== 'owner' && role !== 'viewer') throw new Error('Invalid device role')
    const file = this.read()
    const offerId = randomUUID().slice(0, 8)
    const replaced = owner ? file.pending.filter((p) => p.owner === owner) : []
    file.settled = this.settle(file, replaced, 'cancelled', now)
    if (owner) file.pending = file.pending.filter((p) => p.owner !== owner)
    // randomInt draws uniformly; reducing random bytes modulo the alphabet size would favor the first characters.
    const raw = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    const expiresAt = now + PAIRING_TTL_MS
    file.pending = [
      ...file.pending.filter((p) => p.expiresAt > now),
      {
        id: offerId,
        ...(owner ? { owner } : {}),
        codeHash: sha256(raw),
        expiresAt,
        role,
        ...(ceiling ? { ceiling } : {}),
      },
    ].slice(-MAX_PENDING)
    this.write(file)
    return { code: `${raw.slice(0, 5)}-${raw.slice(5)}`, expiresAt, offerId }
  }

  private settle(
    file: DeviceFile,
    offers: PendingCode[],
    state: SettledOffer['state'],
    now: number,
    deviceId?: string,
  ) {
    const added = offers.map((offer) => ({ id: offer.id, state, at: now, ...(deviceId ? { deviceId } : {}) }))
    return [...(file.settled ?? []).filter((entry) => now - entry.at < SETTLED_MS), ...added].slice(-SETTLED_KEEP)
  }

  /** Unused offers, without their codes. */
  offers(now = Date.now()): { id: string; role: DeviceRole; expiresAt: number }[] {
    return this.read().pending.flatMap((p) =>
      p.expiresAt > now ? [{ id: p.id, role: p.role, expiresAt: p.expiresAt }] : [],
    )
  }

  /** Withdraws an unused offer. A used or expired one is left as it is. */
  cancelOffer(id: string, now = Date.now()): boolean {
    const file = this.read()
    const match = file.pending.filter((p) => p.id === id)
    if (!match.length) return false
    file.settled = this.settle(file, match, 'cancelled', now)
    file.pending = file.pending.filter((p) => p.id !== id)
    this.write(file)
    return true
  }

  /** What became of one offer, so the host reports that offer's own outcome rather than any new device. */
  offerStatus(id: string, now = Date.now()): OfferStatus {
    const file = this.read()
    const pending = file.pending.find((p) => p.id === id)
    if (pending)
      return pending.expiresAt > now
        ? { state: 'pending', expiresAt: pending.expiresAt, role: pending.role }
        : { state: 'expired' }
    const settled = file.settled?.find((entry) => entry.id === id)
    if (!settled) return { state: 'unknown' }
    if (settled.state === 'cancelled') return { state: 'cancelled' }
    const device = file.devices.find((d) => d.id === settled.deviceId)
    return { state: 'redeemed', device: device ? strip(device) : null }
  }

  /** Spends a code and creates the device in one write, so a code cannot be redeemed twice. Null when the code is wrong, used or expired. */
  redeem(
    code: string,
    name: string | undefined,
    now = Date.now(),
    kind?: 'host',
  ): { device: DeviceInfo; token: string } | null {
    const hash = sha256(normalizeCode(code))
    const token = randomBytes(32).toString('hex')
    const device = this.spend((p) => p.codeHash === hash, name, token, now, kind)
    return device ? { device, token } : null
  }

  /**
   * Spends an unused offer for a device that paired by request, whose token both sides derived from their key exchange.
   * The same single write as `redeem`, so a code and a request can never both use one offer.
   */
  redeemOffer(
    offerId: string,
    name: string | undefined,
    token: string,
    now = Date.now(),
    kind?: 'host',
  ): DeviceInfo | null {
    if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid device token')
    if (kind !== undefined && kind !== 'host') throw new Error('Invalid device kind')
    return this.spend((p) => p.id === offerId, name, token, now, kind)
  }

  private spend(
    matches: (offer: PendingCode) => boolean,
    name: string | undefined,
    token: string,
    now: number,
    kind?: 'host',
  ): DeviceInfo | null {
    const file = this.read()
    const live = file.pending.filter((p) => p.expiresAt > now)
    // A view-only code never becomes a host pairing, which can start threads.
    const match = live.find(
      (offer) =>
        matches(offer) &&
        !(kind === 'host' && offer.role === 'viewer') &&
        // A code made for agents never becomes a full-access device.
        !(offer.agentsOf && kind !== 'host'),
    )
    if (!match) {
      if (live.length !== file.pending.length) this.write({ ...file, pending: live })
      return null
    }
    const lifetime = this.lifetimeOf(file)
    const follows = match.agentsOf ? file.devices.find((entry) => entry.id === match.agentsOf) : undefined
    const record: DeviceRecord = {
      id: randomUUID().slice(0, 8),
      name: cleanName(name),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: lifetime === null ? null : now + lifetime,
      role: match.role,
      tokenHash: sha256(token),
      unclaimed: true,
      // A host pairing holds no device permissions: what it may do is fixed by its kind and access ceiling.
      // An agent pairing takes the ceiling already chosen for the computer it follows.
      ...(kind === 'host'
        ? {
            kind,
            maxAccess: follows?.maxAccess ?? 'edits',
            ...(follows?.readsThreads !== undefined ? { readsThreads: follows.readsThreads } : {}),
          }
        : {}),
      ...(match.agentsOf ? { agentsOf: match.agentsOf } : {}),
      ...(match.role === 'owner' && kind !== 'host'
        ? {
            permissions: Object.fromEntries(
              (file.defaultPermissions ?? AUTOMATIC_PERMISSIONS)
                .filter((permission) => !match.ceiling || match.ceiling.includes(permission))
                .map((permission) => [permission, { until: null }]),
            ),
          }
        : {}),
    }
    this.write({
      ...file,
      devices: [...file.devices.filter((entry) => !match.agentsOf || entry.agentsOf !== match.agentsOf), record],
      pending: live.filter((p) => p !== match),
      settled: this.settle(file, [match], 'redeemed', now, record.id),
    })
    const paired = strip(record)
    // The agents of a computer already paired here are not someone new.
    if (!match.agentsOf) this.joined?.(paired)
    else this.agentsPaired?.()
    return paired
  }

  /**
   * The device that owns this Authorization header, or null. A token bound to a key also needs `proof`; without one
   * (the default) only a token that was never bound is accepted.
   */
  authenticate(
    header: string | undefined,
    now = Date.now(),
    proof: TokenProof = { header: undefined, purpose: 'request' },
    /** It arrived sealed: remembered, so the same token is never accepted unsealed again. */
    sealed = false,
  ): DeviceInfo | null {
    this.lastProofRefusal = null
    if (!header?.startsWith(`${AUTH_SCHEME} `)) return null
    const token = header.slice(AUTH_SCHEME.length + 1)
    const hash = sha256(token)
    const file = this.dropOrphans(this.read(), now),
      record = holderOf(file, hash, now)
    if (!record) return null
    const bound =
      record.tokenHash === hash
        ? record.key
        : record.nextTokenHash === hash
          ? (record.nextKey ?? record.key)
          : record.previousKey
    if (!this.proves(record, bound, token, proof, now)) return null
    const lifetime = this.lifetimeFor(file, record)
    // The first request that carries the token proves the device saved it.
    const claimed = record.unclaimed === true
    if (claimed) delete record.unclaimed
    const expiry = record.expiresAt
    if (expiry !== null && expiry <= now) return null
    // The first request with a renewed token proves the client saved it: the old token stops after a short overlap.
    const promote = record.nextTokenHash === hash
    if (promote) {
      record.previousTokenHash = record.tokenHash
      record.previousUntil = now + RENEWAL_OVERLAP_MS
      record.tokenHash = hash
      delete record.nextTokenHash
      delete record.nextIssuedAt
      // The replaced token keeps the key it had (or none) for its overlap; the new one takes the key it was issued for.
      if (record.key) record.previousKey = record.key
      else delete record.previousKey
      if (record.nextKey) record.key = record.nextKey
      delete record.nextKey
    }
    const folded = foldSameComputer(file, record)
    const newlySealed = sealed && (!record.sealed || !!record.refused)
    if (newlySealed) {
      record.sealed = true
      delete record.refused
    }
    // Remembered in memory and written rarely, so a busy client does not rewrite the file the CLI also edits.
    const lastWrite = this.seen.get(record.id) ?? 0
    if (claimed || promote || folded || newlySealed || now - lastWrite >= LAST_SEEN_WRITE_MS) {
      this.seen.set(record.id, now)
      record.lastSeenAt = now
      record.expiresAt = lifetime === null ? null : now + lifetime
      this.write(file)
    }
    return strip(record)
  }

  /**
   * Why a token that arrived unsealed is turned away, or null when it may be used: `outside` refuses it always, and
   * elsewhere it is refused once its device has connected sealed. The device is marked, so the person here sees which
   * one it was; nothing else about it changes.
   */
  turnAway(header: string | undefined, outside: boolean, now = Date.now()): DeviceRefusal['why'] | null {
    const token = header?.startsWith(`${AUTH_SCHEME} `) ? header.slice(AUTH_SCHEME.length + 1) : null
    const file = token ? this.read() : null
    const record = file && token ? holderOf(file, sha256(token), now) : undefined
    const why = outside ? 'outside' : record?.sealed ? 'unsealed' : null
    if (!why || !file || !record) return why
    // A device that keeps trying does not rewrite the file each time.
    if (record.refused?.why === why && now - record.refused.at < 60_000) return why
    record.refused = { at: now, why }
    this.write(file)
    this.turnedAway?.(strip(record))
    return why
  }

  /** Ends the offer a code belongs to, because it was sent where someone could read it. */
  spoil(code: string, now = Date.now()): void {
    const hash = sha256(normalizeCode(code))
    for (const offer of this.read().pending.filter((entry) => entry.codeHash === hash)) this.cancelOffer(offer.id, now)
  }

  /**
   * Issues a fresh token to the device that holds the current one. The current token keeps working until the new one
   * is used once, so a lost response only means asking again (a repeat replaces the unused token). A replaced token
   * is not accepted for renewal, and a revoked device cannot renew.
   *
   * `key` binds the new token to the device's public key when the device has none yet: from the new token's first use
   * on, the device must prove it holds that key. A device already bound proves it here and keeps its key, so a copied
   * token can neither renew nor swap the key for its own.
   */
  renew(
    header: string | undefined,
    now = Date.now(),
    binding: { key?: unknown; proof?: string } = {},
  ): { token: string; expiresAt: number | null; bound: boolean } | null {
    this.lastProofRefusal = null
    if (!header?.startsWith(`${AUTH_SCHEME} `)) return null
    const current = header.slice(AUTH_SCHEME.length + 1)
    const hash = sha256(current)
    const file = this.read()
    const record = file.devices.find((d) => d.tokenHash === hash)
    if (!record) return null
    if (!this.proves(record, record.key, current, { header: binding.proof, purpose: 'renew' }, now)) return null
    const lifetime = this.lifetimeFor(file, record)
    const expiry = record.expiresAt
    if (expiry !== null && expiry <= now) return null
    const token = randomBytes(32).toString('hex')
    record.nextTokenHash = sha256(token)
    record.nextIssuedAt = now
    record.expiresAt = lifetime === null ? null : now + lifetime
    // A repeated renewal replaces the unused token, and with it the key that token was to be bound to.
    if (!record.key && isDevicePublicKey(binding.key)) record.nextKey = binding.key
    else delete record.nextKey
    this.write(file)
    return { token, expiresAt: record.expiresAt, bound: !!(record.key ?? record.nextKey) }
  }

  list(now = Date.now()): DeviceInfo[] {
    const file = this.dropOrphans(this.read(), now)
    return file.devices.map(strip)
  }
  /** Removes grants nobody ever used, so a lost pairing response does not leave a credential no one holds. */
  private dropOrphans(file: DeviceFile, now: number): DeviceFile {
    const kept = file.devices.filter((d) => !(d.unclaimed && now - d.createdAt >= ORPHAN_GRANT_MS))
    if (kept.length === file.devices.length) return file
    const next = { ...file, devices: kept }
    this.write(next)
    return next
  }

  /** Hash-derived key for signed availability announcements. Never sent to a client. */
  presenceKey(id: string): string | null {
    return this.read().devices.find((device) => device.id === id)?.tokenHash ?? null
  }

  /**
   * Every key a device may hold right now: the current token's, then a renewed token still waiting to be used and the
   * previous one during its overlap. A device that has not yet used its renewed token proves with that one, so the host
   * must be able to answer for it or the device could never reconnect to claim it.
   */
  presenceKeys(id: string, now = Date.now()): string[] {
    const record = this.read().devices.find((device) => device.id === id)
    if (!record) return []
    return [
      record.tokenHash,
      ...(record.nextTokenHash && now - (record.nextIssuedAt ?? 0) < RENEWAL_PENDING_MS ? [record.nextTokenHash] : []),
      ...(record.previousTokenHash && (record.previousUntil ?? 0) > now ? [record.previousTokenHash] : []),
    ]
  }

  /** Revokes by id, unique id prefix or "all". Returns the revoked devices. */
  /** Devices as a person thinks of them: an agent pairing is part of the device it follows. */
  panel(now = Date.now()): DeviceInfo[] {
    const records = this.read().devices
    const follows = new Map(records.flatMap((record) => (record.agentsOf ? [[record.id, record.agentsOf]] : [])))
    const all = this.list(now)
    return all
      .filter((device) => !follows.has(device.id))
      .map((device) => {
        const agents = all.find((entry) => follows.get(entry.id) === device.id)
        if (!agents) return device
        const refused = device.refused ?? agents.refused
        return {
          ...device,
          agentHost: {
            id: agents.id,
            maxAccess: agents.maxAccess ?? 'edits',
            ...(agents.readsThreads ? { readsThreads: true } : {}),
          },
          ...(refused ? { refused } : {}),
        }
      })
  }

  /**
   * Stops another host's agents here. A host added with a code is removed. A paired computer stays paired: its Agents
   * permission goes, which its agents' pairing follows, so allowing it again resumes them with nothing to link.
   */
  stopAgentHost(id: string): void {
    const record = this.read().devices.find((entry) => entry.id === id)
    if (!record) return
    if (record.kind === 'host' && !record.agentsOf) this.revoke(id)
    else this.setState(record.agentsOf ?? id, 'agents', 'ask')
  }

  revoke(target: string): DeviceInfo[] {
    const file = this.read()
    let matches = file.devices
    if (target !== 'all') {
      if (!target) throw new Error('Name a device id, or "all"')
      const exact = file.devices.filter((d) => d.id === target)
      matches = exact.length ? exact : file.devices.filter((d) => d.id.startsWith(target))
      if (matches.length > 1) throw new Error(`"${target}" matches ${matches.length} devices; use more of the id`)
    }
    const ids = new Set(matches.map((d) => d.id))
    for (const device of file.devices) if (device.agentsOf && ids.has(device.agentsOf)) ids.add(device.id)
    if (ids.size) this.write({ ...file, devices: file.devices.filter((d) => !ids.has(d.id)) })
    for (const id of ids) this.seen.delete(id)
    return file.devices.filter((device) => ids.has(device.id)).map(strip)
  }
}

/** The device a token's hash belongs to: its current one, a renewed one not used yet, or the one that replaced. */
const holderOf = (file: { devices: DeviceRecord[] }, hash: string, now: number): DeviceRecord | undefined =>
  file.devices.find(
    (d) =>
      d.tokenHash === hash ||
      (d.nextTokenHash === hash && now - (d.nextIssuedAt ?? 0) < RENEWAL_PENDING_MS) ||
      (d.previousTokenHash === hash && (d.previousUntil ?? 0) > now),
  )
const strip = ({
  id,
  name,
  createdAt,
  lastSeenAt,
  expiresAt,
  role,
  permissions,
  blocked,
  kind,
  maxAccess,
  readsThreads,
  lifetimeDays,
  os,
  pairedName,
  refused,
}: DeviceRecord): DeviceInfo => ({
  ...(refused ? { refused } : {}),
  ...(permissions ? { permissions } : {}),
  ...(pairedName ? { pairedName } : {}),
  ...(lifetimeDays !== undefined ? { lifetimeDays } : {}),
  ...(os ? { os } : {}),
  ...(blocked?.length ? { blocked } : {}),
  ...(kind === 'host' ? { kind, maxAccess: maxAccess ?? 'edits' } : maxAccess ? { maxAccess } : {}),
  ...(readsThreads ? { readsThreads } : {}),
  id,
  name,
  createdAt,
  lastSeenAt,
  expiresAt,
  role,
})
