// Pure rules for copying website sign-ins once from another browser into a Ramu profile. Nothing here reads a file,
// a keychain or a cookie store: readers hand over parsed cookies, and callers decide what to do with the outcome.
import { validProfileId } from './browser'
import {
  IMPORT_AGAIN,
  MAX_IMPORT_WEBSITES,
  PROFILE_COOKIES,
  type BrowserImportCheck,
  type BrowserImportDomain,
  type BrowserImportResult,
  type BrowserImportSkip,
  type BrowserImportTarget,
} from './types/browser'

export type CookieSameSite = 'unspecified' | 'no_restriction' | 'lax' | 'strict'

/** A cookie from a source browser, with the attributes that decide where it may be sent. */
export interface ImportCookie {
  name: string
  value: string
  /** As stored: `.example.com` applies to subdomains too, `example.com` is host-only. */
  host: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: CookieSameSite
  /** Seconds since the Unix epoch. Absent for a session cookie. */
  expires?: number
  /** Cookies partitioned by a top-level site are not copied. */
  partitioned?: boolean
}

export const SAVED_PROFILE = 'Choose a saved browser profile.'

/** Why a cookie was left behind. These are the only reasons shown. */
export const SKIP_REASONS = {
  partitioned: 'Partitioned third-party cookies are not copied.',
  expired: 'Already expired.',
  undecryptable: 'Protected by the source browser and could not be read.',
  notSelected: 'Belongs to a website you did not select.',
  invalid: 'Not a valid cookie for this browser.',
  full: 'One browser profile cannot keep this many cookies.',
} as const

// Public suffixes with two labels that matter for the sites people sign in to. This is a grouping aid for the list, never a
// security boundary: selection always compares whole host names.
const TWO_LABEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'co.jp',
  'co.kr',
  'co.in',
  'co.id',
  'or.id',
  'go.id',
  'ac.id',
  'web.id',
  'com.br',
  'com.mx',
  'com.ar',
  'com.tr',
  'com.sg',
  'com.my',
  'com.hk',
  'com.tw',
  'com.cn',
  'co.za',
])

const bareHost = (host: string) => host.replace(/^\./, '').toLowerCase()

/** The site a host belongs to, for grouping: `mail.google.com` and `accounts.google.com` are both `google.com`. */
export function siteOf(host: string): string {
  const labels = bareHost(host).split('.').filter(Boolean)
  if (labels.length <= 2 || /^\d+(\.\d+){3}$/.test(labels.join('.'))) return labels.join('.')
  const lastTwo = labels.slice(-2).join('.')
  return labels.slice(TWO_LABEL_SUFFIXES.has(lastTwo) ? -3 : -2).join('.')
}

/** Websites with cookies, most cookies first. */
export function importDomains(cookies: readonly ImportCookie[]): BrowserImportDomain[] {
  const counts = new Map<string, number>()
  for (const cookie of cookies) {
    if (cookie.partitioned) continue
    const site = siteOf(cookie.host)
    counts.set(site, (counts.get(site) ?? 0) + 1)
  }
  return [...counts]
    .map(([domain, cookies]) => ({ domain, cookies }))
    .sort((a, b) => b.cookies - a.cookies || a.domain.localeCompare(b.domain))
}

export interface ImportRequest {
  token: string
  domains: string[]
  target: BrowserImportTarget
}

/** Checks a request to copy, for the desktop's browser and a host's alike. Every refusal says what is wrong. */
export function importRequest(token: unknown, domains: unknown, target: unknown): ImportRequest {
  if (typeof token !== 'string' || !token || token.length > 200) throw new Error(IMPORT_AGAIN)
  if (!Array.isArray(domains) || !domains.length) throw new Error('Choose at least one website.')
  if (domains.length > MAX_IMPORT_WEBSITES) throw new Error('Too many websites for one import. Choose 10,000 or fewer.')
  if (!areSites(domains))
    throw new Error('One of the chosen websites has an address that cannot be read. Choose the websites again.')
  if (target && typeof target === 'object') {
    const { profileId, replace } = target as { profileId?: unknown; replace?: unknown }
    if (typeof profileId !== 'string' || !validProfileId(profileId) || !Array.isArray(replace) || !areSites(replace))
      throw new Error(SAVED_PROFILE)
    return { token, domains, target: { profileId, replace } }
  }
  if (typeof target !== 'string' || !target.trim() || target.length > 80)
    throw new Error('Give the new profile a name of 80 characters or fewer.')
  return { token, domains, target }
}

const areSites = (values: unknown[]): values is string[] =>
  values.length <= MAX_IMPORT_WEBSITES && values.every((value) => typeof value === 'string' && value.length <= 253)

/** The website a cookie in a Ramu profile belongs to, named as an import names it. */
export const siteOfCookie = (cookie: Pick<ElectronCookie, 'url' | 'domain'>): string =>
  siteOf(cookie.domain ?? new URL(cookie.url).hostname)

export function bySite<T>(items: readonly T[], site: (item: T) => string): Map<string, T[]> {
  const sites = new Map<string, T[]>()
  for (const item of items) {
    const name = site(item)
    const held = sites.get(name)
    if (held) held.push(item)
    else sites.set(name, [item])
  }
  return sites
}

/** What a saved profile holds of the websites picked for it. Nothing is changed or decided here. */
export function importCheck(held: readonly ElectronCookie[], picked: readonly ImportCookie[]): BrowserImportCheck {
  const there = bySite(held, siteOfCookie)
  const check: BrowserImportCheck = { held: held.length, adds: 0, taken: [] }
  for (const [domain, cookies] of bySite(picked, (cookie) => siteOf(cookie.host))) {
    const own = there.get(domain)
    if (own) check.taken.push({ domain, held: own.length, copies: cookies.length })
    else check.adds += cookies.length
  }
  check.taken.sort((a, b) => a.domain.localeCompare(b.domain))
  return check
}

/** How many cookies a saved profile would hold after the import, with these websites replaced. */
export const cookiesAfter = (check: BrowserImportCheck, replace: ReadonlySet<string>): number =>
  check.taken.reduce(
    (sum, site) => (replace.has(site.domain) ? sum - site.held + site.copies : sum),
    check.held + check.adds,
  )

/** A browser past its limit drops the oldest cookies by itself, which would sign the person out of other websites. */
export const fitsProfile = (check: BrowserImportCheck, replace: ReadonlySet<string>): boolean =>
  cookiesAfter(check, replace) <= PROFILE_COOKIES

export interface SelectedCookies {
  cookies: ImportCookie[]
  skipped: BrowserImportSkip[]
}

/**
 * Keeps cookies of the selected sites only. A cookie stays as narrow as it was: a host-only cookie stays host-only and a
 * cookie for `a.example.com` is never moved to `example.com` or a sibling. Nothing is selected unless asked for.
 */
export function selectCookies(
  cookies: readonly ImportCookie[],
  selected: readonly string[],
  now = Date.now(),
): SelectedCookies {
  const sites = new Set(selected.map((domain) => domain.toLowerCase()))
  const kept: ImportCookie[] = []
  const skipped = new Map<string, number>()
  const skip = (reason: string) => skipped.set(reason, (skipped.get(reason) ?? 0) + 1)
  for (const cookie of cookies) {
    if (!sites.has(siteOf(cookie.host))) {
      // Cookies of sites that were not chosen are not "skipped" work: they were never part of the request.
      continue
    }
    if (cookie.partitioned) skip(SKIP_REASONS.partitioned)
    else if (cookie.expires !== undefined && cookie.expires * 1000 <= now) skip(SKIP_REASONS.expired)
    else if (!validCookie(cookie)) skip(SKIP_REASONS.invalid)
    else kept.push(cookie)
  }
  return { cookies: kept, skipped: [...skipped].map(([reason, count]) => ({ reason, count })) }
}

function validCookie(cookie: ImportCookie): boolean {
  return (
    /^[^\s;=,"]+$/.test(cookie.name) &&
    !/[\r\n;]/.test(cookie.value) &&
    /^\.?[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(cookie.host) &&
    cookie.path.startsWith('/') &&
    cookie.name.length <= 4096 &&
    cookie.value.length <= 4096
  )
}

/** A cookie in a Ramu profile, as the arguments Electron's `cookies.set` needs: a URL that matches the host, and a domain only where the cookie had one. */
export interface ElectronCookie {
  url: string
  name: string
  value: string
  domain?: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: CookieSameSite
  expirationDate?: number
}

export function toElectronCookie(cookie: ImportCookie): ElectronCookie {
  const hostOnly = !cookie.host.startsWith('.')
  const host = bareHost(cookie.host)
  return {
    // A secure cookie needs an https URL; the host and path decide where it applies.
    url: `${cookie.secure ? 'https' : 'http'}://${host}${cookie.path}`,
    name: cookie.name,
    value: cookie.value,
    // Host-only cookies carry no domain, so they are not widened to subdomains.
    ...(hostOnly ? {} : { domain: `.${host}` }),
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    ...(cookie.expires !== undefined ? { expirationDate: cookie.expires } : {}),
  }
}

/** A cookie as Electron or Chromium lists it, ready to be set again exactly as it was. */
export function heldCookie(cookie: {
  name: string
  value: string
  domain?: string
  hostOnly?: boolean
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
  sameSite?: CookieSameSite
}): ElectronCookie {
  const host = cookie.domain ?? ''
  return toElectronCookie({
    name: cookie.name,
    value: cookie.value,
    host: cookie.hostOnly ? bareHost(host) : host,
    path: cookie.path ?? '/',
    secure: cookie.secure ?? false,
    httpOnly: cookie.httpOnly ?? false,
    sameSite: cookie.sameSite ?? 'unspecified',
    ...(cookie.expirationDate !== undefined ? { expires: cookie.expirationDate } : {}),
  })
}

export const emptyImportResult = (): BrowserImportResult => ({ imported: 0, skipped: [], failed: 0 })

/** Combines skip reasons from several steps into one list. */
export function mergeSkips(...lists: BrowserImportSkip[][]): BrowserImportSkip[] {
  const merged = new Map<string, number>()
  for (const list of lists) for (const { reason, count } of list) merged.set(reason, (merged.get(reason) ?? 0) + count)
  return [...merged].map(([reason, count]) => ({ reason, count }))
}
