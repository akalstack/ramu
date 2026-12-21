import type { AgentProvider, UsageReading } from './types'
import type { ProviderConfiguration } from './providers/providers'
import { usageTone } from '@ramu/shared/usage/presentation'

// A login's percentage is the same quota seen from every host, so percentages never add up: each login appears once,
// with its newest reading. Ramu's account ids are local to a host; the provider's own account id, else the sign-in
// email, matches a login across hosts.

export interface HostUsage {
  hostId: string
  host: string
  readings: readonly UsageReading[]
  /** Sign-in email per provider and local account id, where the host knows it. */
  emails: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** The provider's own account id per provider and local account id, where the host knows it (newer hosts). */
  accountKeys?: Readonly<Record<string, Readonly<Record<string, string>>>>
}

export interface LoginUsage {
  provider: AgentProvider
  /** The sign-in email, or null for a login that could not be matched and is listed by host. */
  email: string | null
  hosts: string[]
  /** Where the login is signed in: each host and that host's own account id for it. */
  places: { hostId: string; accountId: string }[]
  readings: UsageReading[]
  /** The provider's own account id, when a host reported it. */
  accountKey?: string
}

const windowKey = (reading: UsageReading) => `${reading.window}\0${reading.scope ?? ''}`

function combine(into: LoginUsage, from: LoginUsage) {
  for (const host of from.hosts) if (!into.hosts.includes(host)) into.hosts.push(host)
  into.places.push(...from.places)
  for (const reading of from.readings) {
    const same = into.readings.findIndex((entry) => windowKey(entry) === windowKey(reading))
    if (same < 0) into.readings.push(reading)
    else if (into.readings[same]!.updatedAt < reading.updatedAt) into.readings[same] = reading
  }
}

export function loginsAcrossHosts(hosts: readonly HostUsage[]): LoginUsage[] {
  const logins = new Map<string, LoginUsage>()
  for (const { hostId, host, readings, emails, accountKeys } of hosts)
    for (const reading of readings) {
      const account = reading.accountId ?? 'default'
      const email = emails[reading.provider]?.[account]?.toLowerCase() ?? null
      const accountKey = accountKeys?.[reading.provider]?.[account]
      const key = accountKey
        ? `${reading.provider}\0key\0${accountKey}`
        : email
          ? `${reading.provider}\0email\0${email}`
          : `${reading.provider}\0${hostId}\0${account}`
      const login = logins.get(key) ?? { provider: reading.provider, email, hosts: [], places: [], readings: [] }
      if (accountKey) login.accountKey = accountKey
      login.email ??= email
      if (!login.hosts.includes(host)) login.hosts.push(host)
      if (!login.places.some((place) => place.hostId === hostId && place.accountId === account))
        login.places.push({ hostId, accountId: account })
      const window = (entry: UsageReading) => `${entry.window}\0${entry.scope ?? ''}`
      const same = login.readings.findIndex((entry) => window(entry) === window(reading))
      if (same < 0) login.readings.push(reading)
      else if (login.readings[same]!.updatedAt < reading.updatedAt) login.readings[same] = reading
      logins.set(key, login)
    }
  // A host that reports only the email (a CLI without an account id) joins the login with that email.
  const known: LoginUsage[] = []
  for (const login of logins.values()) {
    if (!login.email && !login.accountKey) continue
    const twin = login.accountKey
      ? undefined
      : known.find((other) => other.provider === login.provider && other.email === login.email)
    if (twin) combine(twin, login)
    else known.push(login)
  }
  for (const login of known) {
    if (!login.accountKey || !login.email) continue
    const twin = known.find(
      (other) =>
        other !== login && !other.accountKey && other.provider === login.provider && other.email === login.email,
    )
    if (twin) {
      combine(login, twin)
      known.splice(known.indexOf(twin), 1)
    }
  }
  // A login no host can name stays listed under its own host: its quota cannot be told apart from another login's.
  for (const login of logins.values()) if (!login.email && !login.accountKey) known.push(login)
  return known
}

/** The window that decides how close a login is to its limit. */
export const peakOf = (login: Pick<LoginUsage, 'readings'>) =>
  [...login.readings].sort((a, b) => b.usedPercent - a.usedPercent)[0]

/** A host's logins with the provider settings that say which login its threads use. */
export type HostLogins = HostUsage & { config: ProviderConfiguration | undefined }

/** One login of a provider as Plan usage lists it, with where it is signed in and whether threads use it. */
export interface LoginRow extends LoginUsage {
  /** Threads use it on the host Plan usage is opened for, or on any host when none is. */
  inUse: boolean
  /** Each host it is signed in on, in host order, and whether that host's threads use it. */
  where: { hostId: string; host: string; inUse: boolean }[]
  /** The host and that host's account id that name it: the current host's own when it is signed in there. */
  namedBy: { hostId: string; accountId: string }
  plan?: string
  /** When its newest reading was taken. */
  newest: number
}

/** Login rows of every provider shown, for the readings of providers that are turned on. */
export function loginRows(hosts: readonly HostLogins[], currentHostId?: string): LoginRow[] {
  const inUseOn = (host: HostLogins | undefined, provider: AgentProvider, accountId: string) =>
    !!host && (host.config?.[provider]?.accountId || 'default') === accountId
  return loginsAcrossHosts(hosts).map((login) => {
    const here = currentHostId ? login.places.find((place) => place.hostId === currentHostId) : undefined
    const where = hosts
      .filter((host) => login.places.some((place) => place.hostId === host.hostId))
      .map((host) => ({
        hostId: host.hostId,
        host: host.host,
        inUse: login.places.some(
          (place) => place.hostId === host.hostId && inUseOn(host, login.provider, place.accountId),
        ),
      }))
    const plan = [...login.readings].filter((r) => r.plan).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.plan
    return {
      ...login,
      inUse: currentHostId
        ? !!here &&
          inUseOn(
            hosts.find((host) => host.hostId === currentHostId),
            login.provider,
            here.accountId,
          )
        : where.some((place) => place.inUse),
      where,
      namedBy: here ?? login.places[0]!,
      ...(plan ? { plan } : {}),
      newest: Math.max(0, ...login.readings.map((reading) => reading.updatedAt)),
    }
  })
}

/**
 * One provider's logins in the order to read them: the one in use first, then ones some host uses, then the ones with
 * the most room.
 */
export function providerLoginRows(rows: readonly LoginRow[], provider: AgentProvider): LoginRow[] {
  return rows
    .filter((row) => row.provider === provider)
    .sort(
      (a, b) =>
        Number(b.inUse) - Number(a.inUse) ||
        Number(b.where.some((place) => place.inUse)) - Number(a.where.some((place) => place.inUse)) ||
        (peakOf(a)?.usedPercent ?? 0) - (peakOf(b)?.usedPercent ?? 0),
    )
}

/** The plan a thread, the composer or a filter has chosen, which a plan list puts first and marks. */
export interface ChosenPlan {
  provider: AgentProvider
  /**
   * Its login, by a host's own account id or, as Usage names a login across hosts, "@" and its email. Left out, the
   * provider's login in use stands for it; null chooses the provider as a whole.
   */
  accountId?: string | null
}

/**
 * Every provider's logins, none left out, with the chosen plan first and marked: its provider's section leads and,
 * within it, its login. A list opened from one thread or one choice still shows every plan, so the room left on the
 * others is read in the same place.
 */
export function chosenFirst<R extends Pick<LoginRow, 'inUse' | 'places' | 'email'>>(
  sections: readonly { provider: AgentProvider; rows: readonly R[] }[],
  chosen: ChosenPlan | null | undefined,
): { provider: AgentProvider; chosen: boolean; rows: (R & { chosen: boolean })[] }[] {
  const marked = sections.map((section) => {
    const own = chosen?.provider === section.provider
    const rows = section.rows.map((row) => ({
      ...row,
      chosen:
        own &&
        chosen.accountId !== null &&
        (chosen.accountId
          ? chosen.accountId === `@${row.email?.toLowerCase()}` ||
            row.places.some((place) => place.accountId === chosen.accountId)
          : row.inUse),
    }))
    return {
      provider: section.provider,
      chosen: own,
      rows: [...rows.filter((row) => row.chosen), ...rows.filter((row) => !row.chosen)],
    }
  })
  return [...marked.filter((section) => section.chosen), ...marked.filter((section) => !section.chosen)]
}

/** A login's line of hosts shows every host up to this many; beyond it, the first one and a count of the rest. */
export const HOSTS_SHOWN = 2

/**
 * A login's hosts in the order its line reads them: the host Plan usage is read from first, then hosts whose threads
 * use it, then the rest in host order. With more than {@link HOSTS_SHOWN}, only the first is shown until asked.
 */
export function hostLine<T extends { hostId: string; inUse: boolean }>(
  where: readonly T[],
  currentHostId?: string,
): { shown: T[]; hidden: T[] } {
  const rank = (place: T) => (place.hostId === currentHostId ? 2 : 0) + (place.inUse ? 1 : 0)
  const ordered = where
    .map((place, index) => ({ place, index }))
    .sort((a, b) => rank(b.place) - rank(a.place) || a.index - b.index)
    .map(({ place }) => place)
  const cut = ordered.length > HOSTS_SHOWN ? 1 : ordered.length
  return { shown: ordered.slice(0, cut), hidden: ordered.slice(cut) }
}

/** How many logins still have room: none of their windows is at its limit. */
export const loginsWithRoom = (rows: readonly Pick<LoginUsage, 'readings'>[]) =>
  rows.filter((row) => {
    const peak = peakOf(row)
    return !peak || (peak.status !== 'limited' && peak.usedPercent < 100)
  }).length

/** Where a login stands: `reached` only at its limit, however full it is before that; null when nothing says. */
export type LimitStanding = 'ok' | 'near' | 'reached' | null

/**
 * A login's standing by the limit that stands for it (`peak` picks it). A window whose reset time has passed says
 * nothing any more, so it is left out.
 */
export function limitStanding(
  readings: readonly UsageReading[],
  peak: (readings: UsageReading[]) => UsageReading | undefined,
  now: number,
): LimitStanding {
  const reading = peak(readings.filter((entry) => !entry.resetsAt || entry.resetsAt > now))
  if (!reading) return null
  if (reading.status === 'limited' || reading.usedPercent >= 100) return 'reached'
  return usageTone(reading) === 'ok' ? 'ok' : 'near'
}

export interface UsageWarning {
  /** `bad` once a login is at its limit, `warn` while the fullest is only close to it. */
  tone: 'warn' | 'bad'
  reached: number
  near: number
  /** Providers with a login at its limit and another one with room on the same host, so its threads can go on. */
  withRoom: AgentProvider[]
}

/** What the sidebar's gauge warns about, or null while every login has room. */
export function usageWarning(
  logins: readonly { provider: AgentProvider; standing: LimitStanding; hostIds: readonly string[] }[],
): UsageWarning | null {
  const reached = logins.filter((login) => login.standing === 'reached')
  const near = logins.filter((login) => login.standing === 'near').length
  if (!reached.length && !near) return null
  const open = logins.filter((login) => login.standing === 'ok' || login.standing === 'near')
  const withRoom = reached
    .filter((full) =>
      open.some((login) => login.provider === full.provider && login.hostIds.some((id) => full.hostIds.includes(id))),
    )
    .map((login) => login.provider)
  return { tone: reached.length ? 'bad' : 'warn', reached: reached.length, near, withRoom: [...new Set(withRoom)] }
}

const URGENCY = { reached: 2, near: 1, ok: 0 }

/** The plan list with the logins at a limit first, then the ones close to it, and otherwise in the order given. */
export function limitsFirst<R, S extends { rows: readonly R[] }>(
  sections: readonly S[],
  standing: (row: R) => LimitStanding,
): (S & { rows: R[] })[] {
  const urgency = (row: R) => URGENCY[standing(row) ?? 'ok']
  const most = (rows: readonly R[]) => Math.max(0, ...rows.map(urgency))
  return sections
    .map((section) => ({ ...section, rows: [...section.rows].sort((a, b) => urgency(b) - urgency(a)) }))
    .sort((a, b) => most(b.rows) - most(a.rows))
}

/** One host's finished turns on one day for one provider; cost and tokens only where the provider reports them. */
export interface ActivityRow {
  day: string
  provider: AgentProvider
  turns: number
  costUsd: number
  /** Turns whose provider reported no cost; they are never counted as free. */
  unpriced: number
  /** Input and output tokens. */
  tokens: number
  /** Turns whose provider reported no tokens; never counted as zero. */
  untokened: number
}
