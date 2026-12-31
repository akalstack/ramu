import { randomUUID } from 'node:crypto'
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_PROFILE_ID, isBuiltInProfile, validProfileId } from '@ramu/shared/browser'
import { SAVED_PROFILE } from '@ramu/shared/browserImport'
import type { BrowserImportedSite, BrowserProfileCatalog, BrowserProfileInfo } from '@ramu/shared/types/browser'

/** Websites one import copied here, so they can be taken out again. Names and the date only, never a cookie. */
interface ImportRecord {
  at: number
  sites: string[]
}
interface SavedProfile {
  id: string
  name: string
  createdAt: number
  importedAt?: number
  /** An import in progress or awaiting Keep/Discard: hidden from agents and the catalog, never usable for a tab. */
  staged?: boolean
  imports?: ImportRecord[]
}
export interface BrowserProfileFiles {
  read(path: string): string
  write(path: string, text: string): void
}
const files: BrowserProfileFiles = {
  read(path) {
    // Names of imported websites are most of it: a full profile has a few thousand.
    if (statSync(path).size > 4_000_000) throw new Error('Oversized browser profile catalog')
    return readFileSync(path, 'utf8')
  },
  write(path, text) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    const temporary = `${path}.${randomUUID()}.tmp`
    let descriptor: number | undefined
    try {
      descriptor = openSync(temporary, 'wx', 0o600)
      writeFileSync(descriptor, text)
      fsyncSync(descriptor)
      closeSync(descriptor)
      descriptor = undefined
      renameSync(temporary, path)
    } finally {
      if (descriptor !== undefined) closeSync(descriptor)
      try {
        unlinkSync(temporary)
      } catch {
        /* The committed file replaced it, or the write failed before creation. */
      }
    }
  },
}
const cleanName = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Name the browser profile.')
  const name = value.trim()
  // eslint-disable-next-line no-control-regex -- rejects control characters on purpose
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name))
    throw new Error('Use 1 to 80 characters, without control characters.')
  return name
}

const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
/** What an import left on record; anything unreadable is dropped, since it only offers to take websites out again. */
const importRecords = (value: unknown): ImportRecord[] =>
  (Array.isArray(value) ? value : [])
    .filter((entry): entry is ImportRecord => count(entry?.at) && Array.isArray(entry?.sites))
    .map(({ at, sites }) => ({ at, sites: sites.filter((site) => typeof site === 'string' && site.length <= 253) }))
    .filter((entry) => entry.sites.length)
const without = (records: readonly ImportRecord[], sites: readonly string[]): ImportRecord[] => {
  const gone = new Set(sites)
  return records
    .map(({ at, sites }) => ({ at, sites: sites.filter((site) => !gone.has(site)) }))
    .filter((entry) => entry.sites.length)
}
const withImports = (records: readonly ImportRecord[]) =>
  records.length
    ? {
        importedAt: Math.max(...records.map((entry) => entry.at)),
        importedSites: records.reduce((sum, entry) => sum + entry.sites.length, 0),
      }
    : {}

/** Atomic local catalog. A damaged catalog never overwrites metadata for existing website identities. */
export class BrowserProfiles {
  private records: SavedProfile[] = []
  /** Default is not one of the records, so what was imported into it stands beside them. */
  private defaultImports: ImportRecord[] = []
  private readonly busy = new Set<string>()
  private error: string | undefined
  constructor(
    private readonly path: string,
    private readonly storage: BrowserProfileFiles = files,
  ) {
    try {
      const raw: unknown = JSON.parse(storage.read(path))
      const object = raw as { version?: unknown; profiles?: unknown; defaultImports?: unknown }
      if (!object || object.version !== 1 || !Array.isArray(object.profiles) || object.profiles.length > 20)
        throw new Error('Invalid catalog')
      const seen = new Set<string>()
      const names = new Set<string>(['default', 'temporary', 'bawaan', 'sementara'])
      for (const value of object.profiles) {
        const profile = value as SavedProfile
        if (
          !profile ||
          !validProfileId(profile.id) ||
          isBuiltInProfile(profile.id) ||
          seen.has(profile.id) ||
          !Number.isSafeInteger(profile.createdAt) ||
          profile.createdAt < 0
        )
          throw new Error('Invalid profile')
        const name = cleanName(profile.name)
        if (names.has(name.toLowerCase())) throw new Error('Duplicate name')
        seen.add(profile.id)
        names.add(name.toLowerCase())
        this.records.push({
          id: profile.id,
          name,
          createdAt: profile.createdAt,
          ...(Number.isSafeInteger(profile.importedAt) && profile.importedAt! >= 0
            ? { importedAt: profile.importedAt }
            : {}),
          ...(profile.staged === true ? { staged: true } : {}),
          ...(importRecords(profile.imports).length ? { imports: importRecords(profile.imports) } : {}),
        })
      }
      this.defaultImports = importRecords(object.defaultImports)
    } catch (error) {
      this.records = []
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.error =
          'Could not read browser profile details. Restore the profile catalog before adding or changing profiles. Website data was not removed.'
    }
  }

  catalog(): BrowserProfileCatalog {
    return {
      profiles: [
        {
          id: DEFAULT_PROFILE_ID,
          name: 'Default',
          builtin: true,
          temporary: false,
          createdAt: null,
          ...withImports(this.defaultImports),
        },
        { id: 'temporary', name: 'Temporary', builtin: true, temporary: true, createdAt: null },
        ...this.records
          .filter((profile) => !profile.staged)
          .map(({ staged: _staged, imports, ...profile }) => ({
            ...profile,
            ...withImports(imports ?? []),
            builtin: false,
            temporary: false,
          })),
      ],
      ...(this.error ? { error: this.error } : {}),
    }
  }
  isBusy(id: string): boolean {
    return this.busy.has(id)
  }
  async withLock<T>(id: string, operation: () => Promise<T>): Promise<T> {
    if (this.busy.has(id)) throw new Error('This browser profile is already being changed.')
    this.busy.add(id)
    try {
      return await operation()
    } finally {
      this.busy.delete(id)
    }
  }
  /** Profiles a tab may use. A staged import is not one of them. */
  ids(): string[] {
    return this.records.filter((profile) => !profile.staged).map((profile) => profile.id)
  }
  /** Imports that were never kept. Their website data is removed by the caller, then each is discarded. */
  stagedIds(): string[] {
    return this.records.filter((profile) => profile.staged).map((profile) => profile.id)
  }
  private save(next: SavedProfile[], defaultImports = this.defaultImports) {
    if (this.error) throw new Error(this.error)
    this.storage.write(
      this.path,
      JSON.stringify({ version: 1, profiles: next, ...(defaultImports.length ? { defaultImports } : {}) }),
    )
    this.records = next
    this.defaultImports = defaultImports
  }
  /** Refuses a profile sign-ins cannot stay in: Temporary, a staged import, or one that is gone. */
  requireSaved(id: string): BrowserProfileInfo {
    if (this.error) throw new Error(this.error)
    const profile = this.catalog().profiles.find((entry) => entry.id === id && !entry.temporary)
    if (!profile) throw new Error(SAVED_PROFILE)
    return profile
  }
  private importsOf(id: string): ImportRecord[] {
    return id === DEFAULT_PROFILE_ID
      ? this.defaultImports
      : (this.records.find((profile) => profile.id === id)?.imports ?? [])
  }
  private saveImports(id: string, imports: ImportRecord[]): void {
    if (id === DEFAULT_PROFILE_ID) this.save(this.records, imports)
    else
      this.save(
        this.records.map((profile) => {
          if (profile.id !== id) return profile
          const { imports: _old, ...rest } = profile
          return imports.length ? { ...rest, imports } : rest
        }),
      )
  }
  /** Websites an import copied into the profile, by name. */
  importedSites(id: string): BrowserImportedSite[] {
    return this.importsOf(id)
      .flatMap(({ at, sites }) => sites.map((domain) => ({ domain, at })))
      .sort((a, b) => a.domain.localeCompare(b.domain))
  }
  /** Remembers which websites an import copied: a website copied again counts from its last import. */
  recordImport(id: string, sites: readonly string[], at = Date.now()): void {
    if (!sites.length) return
    this.saveImports(id, [...without(this.importsOf(id), sites), { at, sites: [...sites] }])
  }
  /** Forgets imported websites whose cookies are gone: these, or all of them after website data was cleared. */
  forgetImports(id: string, sites?: readonly string[]): void {
    const imports = this.importsOf(id)
    if (imports.length) this.saveImports(id, sites ? without(imports, sites) : [])
  }
  private name(value: unknown, except?: string): string {
    const name = cleanName(value)
    if (
      this.catalog().profiles.some(
        (profile) => profile.id !== except && profile.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new Error('A browser profile already uses that name.')
    // A name held by a staged import is taken too, so Keep cannot collide later.
    if (this.records.some((profile) => profile.id !== except && profile.name.toLowerCase() === name.toLowerCase()))
      throw new Error('A browser profile already uses that name.')
    return name
  }
  create(value: unknown): BrowserProfileInfo {
    if (this.records.length >= 20) throw new Error('Remove a browser profile before adding another.')
    const profile = { id: randomUUID(), name: this.name(value), createdAt: Date.now() }
    this.save([...this.records, profile])
    return { ...profile, builtin: false, temporary: false }
  }
  /** A new hidden profile to receive imported sessions. It counts toward the profile limit while it exists. */
  stage(value: unknown): BrowserProfileInfo {
    if (this.records.length >= 20) throw new Error('Remove a browser profile before adding another.')
    const name = this.name(value)
    const profile = { id: randomUUID(), name, createdAt: Date.now(), staged: true as const }
    this.save([...this.records, profile])
    return { id: profile.id, name, createdAt: profile.createdAt, builtin: false, temporary: false }
  }
  /** Makes a staged import a normal profile. Fails if its name was taken in the meantime. */
  keep(id: string): BrowserProfileInfo {
    const staged = this.requireStaged(id)
    const name = this.name(staged.name, id)
    const importedAt = Date.now()
    this.save(
      this.records.map((profile) =>
        profile.id === id
          ? {
              id,
              name,
              createdAt: profile.createdAt,
              importedAt,
              ...(profile.imports ? { imports: profile.imports } : {}),
            }
          : profile,
      ),
    )
    return { id, name, createdAt: staged.createdAt, importedAt, builtin: false, temporary: false }
  }
  /** Removes a staged import's record. Clearing its website data is the caller's job and comes first. */
  discard(id: string): void {
    this.requireStaged(id)
    this.save(this.records.filter((profile) => profile.id !== id))
  }
  private requireStaged(id: string): SavedProfile {
    if (this.error) throw new Error(this.error)
    const staged = this.records.find((profile) => profile.id === id && profile.staged)
    if (!validProfileId(id) || !staged) throw new Error('That import is no longer waiting to be kept.')
    return staged
  }
  rename(id: string, value: unknown): void {
    this.requireCustom(id)
    if (this.busy.has(id)) throw new Error('This browser profile is already being changed.')
    const name = this.name(value, id)
    this.save(this.records.map((profile) => (profile.id === id ? { ...profile, name } : profile)))
  }
  requireCustom(id: string): void {
    if (this.error) throw new Error(this.error)
    if (
      !validProfileId(id) ||
      isBuiltInProfile(id) ||
      !this.records.some((profile) => profile.id === id && !profile.staged)
    )
      throw new Error('That browser profile cannot be changed or is no longer available.')
  }
  remove(id: string): void {
    this.requireCustom(id)
    this.save(this.records.filter((profile) => profile.id !== id))
  }
}
