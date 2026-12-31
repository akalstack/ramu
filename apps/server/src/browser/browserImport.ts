import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  SKIP_REASONS,
  bySite,
  fitsProfile,
  importCheck,
  importDomains,
  importRequest,
  mergeSkips,
  selectCookies,
  siteOf,
  siteOfCookie,
  toElectronCookie,
  type ElectronCookie,
  type ImportCookie,
  type ImportRequest,
  type SelectedCookies,
} from '@ramu/shared/browserImport'
import {
  IMPORT_AGAIN,
  IMPORT_TOO_MANY,
  type BrowserImportCheck,
  type BrowserImportDomain,
  type BrowserImportProfile,
  type BrowserImportSkip,
  type BrowserImportStaged,
  type BrowserImportedSite,
} from '@ramu/shared/types/browser'
import type { BrowserProfiles } from './browserProfiles'
import { CHROMIUM_BROWSERS, linuxOf, type ImportSourceId } from './chromiumBrowsers'
import {
  chromiumKey,
  chromiumLinuxKey,
  linuxKeyringPassword,
  chromiumProfiles,
  firefoxProfiles,
  keychainPassword,
  readChromiumCookies,
  readFirefoxCookies,
  type CookieRead,
} from './browserImportReaders'

export { IMPORT_SOURCE_IDS, type ImportSourceId } from './chromiumBrowsers'

/**
 * Where each supported source keeps its profiles: every listed Chromium browser on macOS and Linux, and Firefox on
 * all three. Safari and Windows Chromium stay unsupported: their cookies are protected in ways Ramu does not read.
 */
export function sourceRoot(
  source: ImportSourceId,
  home: string,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const first = (candidates: readonly string[]) => candidates.find((path) => exists(path)) ?? candidates[0]!
  if (source === 'firefox') {
    // Firefox keeps plain SQLite cookies under the roaming profile on Windows; Chromium's are app-bound encrypted there.
    if (platform === 'win32') return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Mozilla', 'Firefox')
    if (platform === 'linux')
      return first([join(home, '.mozilla/firefox'), join(home, 'snap/firefox/common/.mozilla/firefox')])
    return join(home, 'Library/Application Support/Firefox')
  }
  const linux = linuxOf(source)
  if (platform === 'linux' && linux) return first(linux.data.map((path) => join(home, path)))
  if (platform === 'darwin') return join(home, 'Library/Application Support', CHROMIUM_BROWSERS[source].mac.data)
  throw new Error(`Importing from ${CHROMIUM_BROWSERS[source].name} is not available on this host.`)
}

export interface ImporterDeps {
  profiles: BrowserProfiles
  home: string
  /** Sets one cookie in a profile's website data. Rejects when the browser refuses it. */
  setCookie(profileId: string, cookie: ElectronCookie): Promise<void>
  /** The cookies a profile holds now, to put them back if replacing them fails. They never leave this process. */
  cookies(profileId: string): Promise<ElectronCookie[]>
  removeCookie(profileId: string, cookie: ElectronCookie): Promise<void>
  /** How many cookies the profile holds now: a browser drops some by itself when there are too many. */
  countCookies(profileId: string): Promise<number>
  /** Writes pending cookies to disk. A failure here means the import did not persist. */
  flush(profileId: string): Promise<void>
  /** Removes all website data of a profile. */
  clearData(profileId: string): Promise<void>
  keychainPassword?: typeof keychainPassword
  keyringPassword?: typeof linuxKeyringPassword
  platform?: NodeJS.Platform
  now?: () => number
}

interface Pending {
  read: CookieRead
  expires: number
}

const PENDING_MS = 10 * 60_000
const MAX_PENDING = 2

/**
 * Copies website sign-ins once from another browser into a new or a saved profile. Cookie values stay in this process: the renderer
 * receives site names with counts, then counts and reasons. Nothing is written to the source browser.
 */
export class BrowserImporter {
  private readonly pending = new Map<string, Pending>()
  constructor(private readonly deps: ImporterDeps) {}

  private now() {
    return (this.deps.now ?? Date.now)()
  }

  /** Browser profiles the person can choose from. Reads names only. */
  profiles(source: ImportSourceId): BrowserImportProfile[] {
    const root = sourceRoot(source, this.deps.home, this.deps.platform)
    const list = source === 'firefox' ? firefoxProfiles(root) : chromiumProfiles(root)
    return list.map(({ id, name }) => ({ id, name }))
  }

  /**
   * Reads a profile's cookies and lists the websites in them. Chromium browsers ask macOS for keychain access (or read the Linux keyring) here; a refusal
   * is reported, not bypassed. The parsed cookies wait in memory, under a token, for `run` or `cancel`.
   */
  async inspect(source: ImportSourceId, profileId: string): Promise<{ token: string; domains: BrowserImportDomain[] }> {
    const root = sourceRoot(source, this.deps.home, this.deps.platform)
    const found = (source === 'firefox' ? firefoxProfiles(root) : chromiumProfiles(root)).find(
      (entry) => entry.id === profileId,
    )
    if (!found) throw new Error('That browser profile is no longer available.')
    this.expire()
    if (this.pending.size >= MAX_PENDING) throw new Error('Finish or cancel the import you started first.')
    let read: CookieRead
    if (source === 'firefox') read = readFirefoxCookies(found.dir)
    else if ((this.deps.platform ?? process.platform) === 'linux') {
      const secret = await (this.deps.keyringPassword ?? linuxKeyringPassword)(source)
      read = readChromiumCookies(found.dir, {
        v10: chromiumLinuxKey('peanuts'),
        ...(secret ? { v11: chromiumLinuxKey(secret) } : {}),
      })
    } else {
      const password = await (this.deps.keychainPassword ?? keychainPassword)(source)
      read = readChromiumCookies(found.dir, chromiumKey(password))
    }
    const token = randomUUID()
    this.pending.set(token, { read, expires: this.now() + PENDING_MS })
    return { token, domains: importDomains(read.cookies) }
  }

  cancel(token: string): void {
    this.pending.delete(token)
  }

  /**
   * What a saved profile holds of the chosen websites, so the person decides about each one that is there already, and
   * whether everything fits. Counts only; nothing is changed.
   */
  async check(token: unknown, domains: unknown, profileId: string): Promise<BrowserImportCheck> {
    const request = importRequest(token, domains, { profileId, replace: [] })
    this.deps.profiles.requireSaved(profileId)
    const { picked } = this.pick(request)
    return importCheck(await this.deps.cookies(profileId), picked.cookies)
  }

  /** Copies the chosen websites' cookies into a new profile, hidden until Keep, or into a saved one. */
  async run(...request: [token: unknown, domains: unknown, target: unknown]): Promise<BrowserImportStaged> {
    const { token, domains, target } = importRequest(...request)
    const { pending, picked } = this.pick({ token, domains })
    if (typeof target !== 'string') return this.runInto(token, pending, picked, target)
    const name = target
    const staged = this.deps.profiles.stage(name)
    const saved = new Set<string>()
    let imported = 0
    let failed = 0
    let kept: number
    try {
      for (const cookie of picked.cookies) {
        try {
          await this.deps.setCookie(staged.id, toElectronCookie(cookie))
          saved.add(siteOf(cookie.host))
          imported++
        } catch {
          failed++
        }
      }
      if (!imported) throw new Error('No cookie could be saved in the new profile.')
      kept = Math.min(imported, await this.deps.countCookies(staged.id))
      // Only report success once the cookies are on disk.
      await this.deps.flush(staged.id)
      this.deps.profiles.recordImport(staged.id, [...saved], this.now())
    } catch (error) {
      await this.removeStaged(staged.id)
      this.pending.delete(token)
      throw error
    }
    this.pending.delete(token)
    const skipped: BrowserImportSkip[] = mergeSkips(
      pending.read.skipped,
      picked.skipped,
      kept < imported ? [{ reason: SKIP_REASONS.full, count: imported - kept }] : [],
    )
    return { profileId: staged.id, name: staged.name, result: { imported: kept, skipped, failed } }
  }

  private pick({ token, domains }: Pick<ImportRequest, 'token' | 'domains'>) {
    this.expire()
    const pending = this.pending.get(token)
    if (!pending) throw new Error(IMPORT_AGAIN)
    const picked = selectCookies(pending.read.cookies as ImportCookie[], domains, this.now())
    if (!picked.cookies.length) throw new Error('None of the chosen websites has a cookie that can be copied.')
    return { pending, picked }
  }

  /**
   * Adds the chosen websites to a saved profile. One it has cookies for stays as it is unless the person chose to
   * replace it, and then holds either all of the new cookies or all of the earlier ones, never some of both.
   */
  private runInto(
    token: string,
    pending: Pending,
    picked: SelectedCookies,
    { profileId, replace }: { profileId: string; replace: string[] },
  ): Promise<BrowserImportStaged> {
    const { profiles } = this.deps
    const { name } = profiles.requireSaved(profileId)
    return profiles.withLock(profileId, async () => {
      const held = await this.deps.cookies(profileId)
      const there = bySite(held, siteOfCookie)
      const chosen = bySite(picked.cookies, (cookie) => siteOf(cookie.host))
      const replaced = new Set(replace)
      if (!fitsProfile(importCheck(held, picked.cookies), replaced)) throw new Error(IMPORT_TOO_MANY)
      const incoming = [...chosen].filter(([site]) => !there.has(site) || replaced.has(site))
      if (!incoming.length)
        throw new Error('This profile already has cookies for every website you chose. Replace one, or choose others.')
      const written: string[] = []
      const restored: string[] = []
      const lost: string[] = []
      let imported = 0
      let failed = 0
      const putBack = async (site: string) =>
        (await this.putBack(profileId, site, there.get(site) ?? [])) ? restored.push(site) : lost.push(site)
      for (const [site, cookies] of incoming) {
        const earlier = there.get(site)
        try {
          if (earlier) await this.takeOut(profileId, new Set([site]), earlier)
          let refused = 0
          for (const cookie of cookies) {
            try {
              await this.deps.setCookie(profileId, toElectronCookie(cookie))
            } catch (error) {
              if (earlier) throw error
              refused++
            }
          }
          failed += refused
          if (refused === cookies.length) continue
          imported += cookies.length - refused
          written.push(site)
        } catch {
          await putBack(site)
        }
      }
      try {
        await this.deps.flush(profileId)
        profiles.recordImport(profileId, written, this.now())
      } catch {
        for (const site of written) await putBack(site)
        if (!lost.length) throw new Error('The cookies could not be saved, so this profile is as it was before.')
        written.length = imported = 0
      }
      // A failure keeps what was read, so the person can try again without the browser being asked twice.
      if (written.length) this.pending.delete(token)
      return {
        profileId,
        name,
        saved: true,
        result: {
          imported,
          failed,
          skipped: mergeSkips(pending.read.skipped, picked.skipped),
          kept: chosen.size - incoming.length,
          restored: restored.sort(),
          lost: lost.sort(),
        },
      }
    })
  }

  /** Removes a website's cookies, and makes sure none stayed: a page that is open may write its own again. */
  private async takeOut(profileId: string, sites: ReadonlySet<string>, cookies: readonly ElectronCookie[]) {
    for (const cookie of cookies) await this.deps.removeCookie(profileId, cookie)
    if ((await this.deps.cookies(profileId)).some((cookie) => sites.has(siteOfCookie(cookie))))
      throw new Error('Some cookies could not be removed. Close the tabs of this profile and try again.')
  }

  private async putBack(profileId: string, site: string, earlier: readonly ElectronCookie[]): Promise<boolean> {
    try {
      for (const cookie of await this.deps.cookies(profileId))
        if (siteOfCookie(cookie) === site) await this.deps.removeCookie(profileId, cookie)
      for (const cookie of earlier)
        if (cookie.expirationDate === undefined || cookie.expirationDate * 1000 > this.now())
          await this.deps.setCookie(profileId, cookie)
      return true
    } catch {
      return false
    }
  }

  /** The websites imports copied into a profile, by name and date. */
  websites(profileId: string): BrowserImportedSite[] {
    this.deps.profiles.requireSaved(profileId)
    return this.deps.profiles.importedSites(profileId)
  }

  /** Takes the imported websites' cookies out of a profile again; every other website in it stays signed in. */
  removeImported(profileId: string): Promise<void> {
    const { profiles } = this.deps
    profiles.requireSaved(profileId)
    return profiles.withLock(profileId, async () => {
      const sites = new Set(profiles.importedSites(profileId).map((entry) => entry.domain))
      if (!sites.size) return
      const cookies = (await this.deps.cookies(profileId)).filter((cookie) => sites.has(siteOfCookie(cookie)))
      await this.takeOut(profileId, sites, cookies)
      await this.deps.flush(profileId)
      profiles.forgetImports(profileId, [...sites])
    })
  }

  /** Makes the staged profile available to agents and the person. */
  keep(profileId: string) {
    return this.deps.profiles.keep(profileId)
  }

  /** Removes an import that was not kept, including every cookie it wrote. */
  async discard(profileId: string): Promise<void> {
    await this.removeStaged(profileId)
  }

  /** Called at startup: an import that was never kept is not left behind. */
  async cleanup(): Promise<void> {
    for (const id of this.deps.profiles.stagedIds()) await this.removeStaged(id).catch(() => {})
  }

  private async removeStaged(profileId: string): Promise<void> {
    // Data first: a record without data is harmless, data without a record could never be removed.
    await this.deps.clearData(profileId)
    this.deps.profiles.discard(profileId)
  }

  private expire() {
    for (const [token, entry] of this.pending) if (entry.expires <= this.now()) this.pending.delete(token)
  }
}
