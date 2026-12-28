import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { newerVersion } from '@ramu/shared/version'
import {
  APP_AUTO_UPDATE,
  INSTALL_ASSET,
  UPDATE_WAIT_MS,
  defaultInstallKind,
  installKindOf,
  type AppInstallKind,
  type AppRelease,
  type AppUpdateStatus,
  type InstalledApp,
} from '@ramu/shared/updates'
import { releaseChannel } from '@ramu/shared/releaseChannel'
import type { AppPreferences } from '@ramu/shared/types'

export const RAMU_RELEASES = 'https://github.com/akalstack/ramu/releases'
const assetSchema = z.object({
  name: z.string(),
  size: z.number().int().positive(),
  browser_download_url: z.string().url(),
})
const releaseSchema = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  html_url: z.string().url(),
  published_at: z.string(),
  assets: z.array(assetSchema),
})
/** A file the service downloads for an app to install; a package manager's `.deb` or `.rpm` is never one. */
const STAGED_ASSET = /^[\w.-]+\.(?:zip|nupkg|AppImage)$/
const RELEASE_TAG = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/
/** How settled a release line is: alpha, then beta, then release candidate, then stable. */
function stability(version: string): number {
  const channel = releaseChannel(version)
  return channel === 'stable' ? 3 : channel === 'rc' ? 2 : channel === 'beta' ? 1 : 0
}
/**
 * The newest release an install of `currentVersion` follows: a stable install takes stable releases only, and a
 * pre-release install also takes later pre-releases at least as settled as its own, so an alpha moves on to beta and
 * stable but a beta never drops back to an alpha.
 */
export function pickAppRelease(
  data: unknown,
  currentVersion: string,
  platform = process.platform,
  arch = process.arch,
  kind = defaultInstallKind(platform),
): AppRelease | null {
  let newest: AppRelease | null = null
  for (const item of z.array(z.unknown()).max(100).parse(data)) {
    let release: AppRelease | null
    try {
      release = parseAppRelease(item, platform, arch, kind)
    } catch {
      continue
    }
    if (!release || stability(release.version) < stability(currentVersion)) continue
    if (!newest || newerVersion(release.version, newest.version)) newest = release
  }
  return newest
}
export function releaseAssetUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.origin === 'https://github.com' && parsed.pathname.startsWith('/akalstack/ramu/releases/download/')
  } catch {
    return false
  }
}
/** A published release with the file `kind` installs from for this platform and architecture, and its checksums. */
export function parseAppRelease(
  data: unknown,
  platform = process.platform,
  arch = process.arch,
  kind = defaultInstallKind(platform),
): AppRelease | null {
  const release = releaseSchema.parse(data)
  if (release.draft || !RELEASE_TAG.test(release.tag_name)) return null
  const prefix = `${platform}-${arch}-`
  const asset = release.assets.find((item) => item.name.startsWith(prefix) && INSTALL_ASSET[kind].test(item.name))
  const sums = release.assets.find((item) => item.name === `SHA256SUMS-${platform}-${arch}.txt`)
  if (!asset || !sums || !releaseAssetUrl(asset.browser_download_url) || !releaseAssetUrl(sums.browser_download_url))
    return null
  if (!release.html_url.startsWith(`${RAMU_RELEASES}/tag/`)) throw new Error('Invalid release URL')
  return {
    version: release.tag_name.slice(1),
    notesUrl: release.html_url,
    publishedAt: release.published_at,
    assetUrl: asset.browser_download_url,
    assetName: asset.name,
    size: asset.size,
    checksumsUrl: sums.browser_download_url,
  }
}
export function assetChecksum(text: string, name: string): string {
  const entries = text
    .split('\n')
    .map((line) => /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line.trim()))
    .filter((entry) => entry?.[2] === name)
  if (entries.length !== 1) throw new Error('The release must contain exactly one checksum for this update')
  return entries[0]![1]!
}
const stagedSchema = z.object({
  release: z.object({
    version: z.string().regex(VERSION),
    assetName: z.string().regex(STAGED_ASSET),
    assetUrl: z.string().refine(releaseAssetUrl),
    size: z.number().positive(),
    checksumsUrl: z.string().refine(releaseAssetUrl),
    notesUrl: z.string(),
    publishedAt: z.string(),
  }),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
})
/** Streams the file through the hash, so a staged update of hundreds of megabytes never blocks the service. */
function fileChecksum(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
  })
}

/**
 * The installed desktop app this service belongs to: the one that started it says so in `RAMU_DESKTOP_APP`. A service
 * started another way (`ramu serve` from a terminal, or a launchd job someone wrote) still runs on that app's own
 * executable, or inside its AppImage, so it is found there. A development Electron is no installed app.
 */
export function desktopAppOf(
  env: NodeJS.ProcessEnv,
  executable: string,
  platform: NodeJS.Platform,
): string | undefined {
  if (env.RAMU_DESKTOP_APP) return env.RAMU_DESKTOP_APP
  if (platform === 'linux') return env.APPIMAGE || undefined
  if (
    platform === 'darwin' &&
    /\.app\/Contents\/MacOS\/[^/]+$/.test(executable) &&
    !executable.includes('/node_modules/')
  )
    return executable
  return undefined
}

/** How the desktop app at `desktopApp` (the executable, or its AppImage) installs updates, before it reports in. */
export function startingAppUpdates(platform: NodeJS.Platform, desktopApp: string | undefined) {
  if (!desktopApp) return { installs: false, kind: defaultInstallKind(platform) }
  const kind = installKindOf(platform, desktopApp, desktopApp.endsWith('.AppImage'))
  return { installs: platform !== 'linux' || kind === 'appimage', kind }
}

/** Checks and checksum-verified staging live in the daemon, not the window.
 * Applying an update belongs to Electron and always requires a user's restart choice. */
export class AppUpdateService {
  private timer?: NodeJS.Timeout
  private running?: Promise<AppUpdateStatus>
  private downloading?: Promise<AppUpdateStatus>
  private closed = false
  private generation = 0
  private abort = new AbortController()
  private state: AppUpdateStatus
  /** The newer release found while it is still waiting, and the one the person chose to install without waiting. */
  private held: AppRelease | null = null
  private accepted: string | null = null
  /** Whether an app that can install a downloaded update is here; nothing else can use the download. */
  private installs: boolean
  /** Which release file that app installs from. */
  private kind: AppInstallKind
  /** Settles once a staged update left by an earlier run is verified or discarded; checks and downloads wait for it. */
  private restored: Promise<void>
  readonly directory: string
  constructor(
    userData: string,
    currentVersion: string,
    private preferences: () => Pick<AppPreferences, 'appUpdateChecks' | 'appAutoUpdate'> &
      Partial<Pick<AppPreferences, 'updateWait'>>,
    private emit: (state: AppUpdateStatus) => void,
    options: { installs?: boolean; kind?: AppInstallKind } = {},
  ) {
    this.directory = join(userData, 'app-updates')
    this.installs = options.installs ?? false
    this.kind = options.kind ?? defaultInstallKind(process.platform)
    this.state = { currentVersion, phase: 'idle', release: null, checkedAt: null, error: null, downloadedBytes: 0 }
    this.restored = this.restore().catch(() => {})
    this.settingsChanged()
  }
  status() {
    return structuredClone(this.state)
  }
  /** Whether a downloaded update can be installed on this host. */
  canInstall() {
    return this.installs
  }
  /** Whether downloaded releases may install without being asked for. */
  autoUpdates() {
    return APP_AUTO_UPDATE && this.preferences().appAutoUpdate
  }
  /** Which release file the app on this host installs from. */
  installKind() {
    return this.kind
  }
  private change(patch: Partial<AppUpdateStatus>) {
    this.state = { ...this.state, ...patch }
    this.emit(this.status())
  }
  private async restore() {
    let saved: z.infer<typeof stagedSchema> | null = null
    try {
      saved = stagedSchema.parse(JSON.parse(readFileSync(join(this.directory, 'ready.json'), 'utf8')))
    } catch {}
    if (saved) {
      const checksum = await fileChecksum(join(this.directory, saved.release.assetName)).catch(() => null)
      if (
        !this.closed &&
        checksum === saved.checksum &&
        this.fits(saved.release.assetName) &&
        newerVersion(saved.release.version, this.state.currentVersion) &&
        this.state.phase === 'idle'
      )
        this.change({
          phase: 'ready',
          release: { ...saved.release, sha256: saved.checksum },
          downloadedBytes: saved.release.size,
        })
    }
    this.prune()
  }
  /** Whether this host's app installs from a release file of this name. */
  private fits(assetName: string) {
    return INSTALL_ASSET[this.kind].test(assetName)
  }
  /** Keeps only the staged update's file: an older download is never installed, and each one is the whole app. */
  private prune() {
    const keep = this.state.phase === 'ready' ? this.state.release?.assetName : undefined
    let names: string[]
    try {
      names = readdirSync(this.directory)
    } catch {
      return
    }
    for (const name of names)
      if ((STAGED_ASSET.test(name) && name !== keep) || (name.endsWith('.partial') && !this.downloading))
        rmSync(join(this.directory, name), { force: true })
    if (!keep) rmSync(join(this.directory, 'ready.json'), { force: true })
  }
  /**
   * What the desktop app on this host reports when it connects. A service that outlived an app update still carries
   * the version it started with, so the installed app's newer version decides what counts as an update.
   */
  installedApp(app: InstalledApp) {
    this.installs = app.canInstall
    const kind = app.kind ?? defaultInstallKind(process.platform)
    if (kind !== this.kind) {
      this.kind = kind
      // A release found or staged for another kind of install (a ZIP where an AppImage runs) is no use to this app.
      const busy = this.state.phase === 'checking' || this.state.phase === 'downloading'
      if (!busy && this.state.release && !this.fits(this.state.release.assetName)) {
        this.change({ phase: 'idle', release: null, downloadedBytes: 0, error: null })
        this.prune()
        if (this.preferences().appUpdateChecks || this.preferences().appAutoUpdate) void this.check().catch(() => {})
      }
    }
    if (!VERSION.test(app.version) || !newerVersion(app.version, this.state.currentVersion)) return
    const installed = (version: string | undefined) => !!version && !newerVersion(version, app.version)
    if (installed(this.held?.version)) this.held = null
    const busy = this.state.phase === 'checking' || this.state.phase === 'downloading'
    this.change({
      currentVersion: app.version,
      ...(installed(this.state.waiting?.version) ? { waiting: null } : {}),
      ...(installed(this.state.release?.version) && !busy
        ? { phase: 'idle' as const, release: null, downloadedBytes: 0, error: null }
        : {}),
    })
    if (!busy) this.prune()
  }
  settingsChanged() {
    this.generation++
    clearTimeout(this.timer)
    if (!this.closed && (this.preferences().appUpdateChecks || this.preferences().appAutoUpdate)) {
      this.timer = setTimeout(() => void this.automatic(), 45_000)
      this.timer.unref()
    }
  }
  private async automatic() {
    const generation = this.generation,
      timer = this.timer
    try {
      const status = await this.check()
      if (
        !this.closed &&
        generation === this.generation &&
        APP_AUTO_UPDATE &&
        this.preferences().appAutoUpdate &&
        this.installs &&
        status.phase === 'available'
      )
        await this.download()
    } catch {}
    // A settings change during the check set a new timer already; a second one would start a second chain.
    if (this.timer !== timer) return
    clearTimeout(this.timer)
    if (!this.closed && (this.preferences().appUpdateChecks || this.preferences().appAutoUpdate)) {
      this.timer = setTimeout(() => void this.automatic(), 6 * 60 * 60_000)
      this.timer.unref()
    }
  }
  check(): Promise<AppUpdateStatus> {
    if (this.closed) return Promise.reject(new Error('Update service is stopping'))
    if (this.running) return this.running
    if (this.downloading) return this.downloading
    this.running = (async () => {
      await this.restored
      // Read at each step: the installed app reporting in can retire the staged release mid-check.
      const ready = () => this.state.phase === 'ready'
      // A staged update stays ready while checking, so its restart stays on offer and it is not downloaded again.
      this.change(ready() ? { error: null } : { phase: 'checking', error: null })
      try {
        // The list, not /releases/latest, which never returns a pre-release.
        const response = await fetch('https://api.github.com/repos/akalstack/ramu/releases?per_page=30', {
          signal: AbortSignal.any([AbortSignal.timeout(20_000), this.abort.signal]),
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'Ramu-updates',
            'X-GitHub-Api-Version': '2022-11-28',
          },
        })
        if (response.status === 404) {
          this.change({ phase: ready() ? 'ready' : 'idle', checkedAt: new Date().toISOString() })
          return this.status()
        }
        if (!response.ok) throw new Error(`GitHub update check failed (HTTP ${response.status})`)
        const text = await response.text()
        if (text.length > 8_000_000) throw new Error('Release response too large')
        const release = pickAppRelease(
          JSON.parse(text),
          this.state.currentVersion,
          process.platform,
          process.arch,
          this.kind,
        )
        const settles = release ? Date.parse(release.publishedAt) + UPDATE_WAIT_MS : 0
        const waits =
          !!release &&
          this.preferences().updateWait !== false &&
          release.version !== this.accepted &&
          settles > Date.now()
        this.held = waits ? release : null
        if (release && waits && newerVersion(release.version, this.state.currentVersion))
          // A release out less than a day is named, not offered: a bad one is usually pulled within hours.
          this.change({
            phase: ready() ? 'ready' : 'idle',
            checkedAt: new Date().toISOString(),
            waiting: {
              version: release.version,
              notesUrl: release.notesUrl,
              settlesAt: new Date(settles).toISOString(),
            },
            ...(ready() ? {} : { release: null }),
          })
        else if (release && newerVersion(release.version, this.state.currentVersion)) {
          // The staged release keeps its verified checksum.
          const staged = ready() && release.version === this.state.release?.version
          this.change({
            waiting: null,
            phase: staged ? 'ready' : 'available',
            release: staged ? this.state.release : release,
            checkedAt: new Date().toISOString(),
          })
        } else
          this.change({
            phase: ready() ? 'ready' : 'idle',
            checkedAt: new Date().toISOString(),
            waiting: null,
            ...(ready() ? {} : { release: null }),
          })
      } catch (error) {
        this.change(
          this.abort.signal.aborted
            ? { phase: ready() ? 'ready' : this.state.release ? 'available' : 'idle', error: null }
            : { phase: ready() ? 'ready' : 'error', error: String(error) },
        )
      }
      return this.status()
    })().finally(() => {
      this.running = undefined
    })
    return this.running
  }
  /** Offers the waiting release now, at the person's choice; it stays offered on later checks. */
  async skipWait(): Promise<AppUpdateStatus> {
    if (!this.held) await this.check()
    const release = this.held
    if (!release) return this.status()
    this.accepted = release.version
    this.held = null
    if (this.state.phase !== 'ready') this.change({ phase: 'available', release, waiting: null })
    else this.change({ waiting: null })
    return this.status()
  }
  download(): Promise<AppUpdateStatus> {
    if (this.downloading) return this.downloading
    if (this.closed) return Promise.reject(new Error('Update service is stopping'))
    if (this.kind === 'package')
      return Promise.reject(
        new Error('Your package manager installs Ramu updates here (apt, dnf, the AUR or Flatpak).'),
      )
    const release = this.state.release
    if (!release) return Promise.reject(new Error('Check for an update first'))
    if (this.state.phase === 'ready') return Promise.resolve(this.status())
    this.downloading = (async () => {
      await this.restored
      if (this.state.phase === 'ready' && this.state.release?.version === release.version) return this.status()
      const temporary = join(this.directory, `${randomUUID()}.partial`)
      mkdirSync(this.directory, { recursive: true, mode: 0o700 })
      this.change({ phase: 'downloading', downloadedBytes: 0, error: null })
      const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(15 * 60_000)])
      let file: Awaited<ReturnType<typeof open>> | undefined
      try {
        const checksumResponse = await fetch(release.checksumsUrl, { signal })
        if (!checksumResponse.ok) throw new Error('Could not download release checksums')
        const text = await checksumResponse.text()
        if (text.length > 64_000) throw new Error('Checksum response too large')
        const checksum = assetChecksum(text, release.assetName)
        const response = await fetch(release.assetUrl, { signal })
        if (!response.ok || !response.body) throw new Error('Could not download app update')
        file = await open(temporary, 'wx', 0o600)
        const hash = createHash('sha256')
        let size = 0,
          lastProgress = 0
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          size += chunk.byteLength
          if (size > release.size || size > 2_000_000_000) throw new Error('Update size exceeded release metadata')
          hash.update(chunk)
          await file.writeFile(chunk)
          if (Date.now() - lastProgress > 1000) {
            this.change({ downloadedBytes: size })
            lastProgress = Date.now()
          }
        }
        if (size !== release.size || hash.digest('hex') !== checksum)
          throw new Error('Update checksum or size did not match the release')
        await file.close()
        file = undefined
        signal.throwIfAborted()
        renameSync(temporary, join(this.directory, release.assetName))
        writeFileSync(join(this.directory, 'ready.json'), JSON.stringify({ release, checksum }), { mode: 0o600 })
        // The installed app may have reached this release while it downloaded.
        if (newerVersion(release.version, this.state.currentVersion))
          this.change({ phase: 'ready', release: { ...release, sha256: checksum }, downloadedBytes: size })
        else this.change({ phase: 'idle', release: null, downloadedBytes: 0 })
      } catch (error) {
        this.change(
          this.abort.signal.aborted
            ? { phase: 'available', downloadedBytes: 0, error: null }
            : { phase: 'error', error: String(error) },
        )
      } finally {
        await file?.close()
        rmSync(temporary, { force: true })
      }
      if (this.state.phase === 'ready' || this.state.phase === 'idle') this.prune()
      return this.status()
    })().finally(() => {
      this.downloading = undefined
    })
    return this.downloading
  }
  async cancel(): Promise<void> {
    this.generation++
    this.abort.abort()
    await Promise.allSettled([this.running, this.downloading])
    if (!this.closed) this.abort = new AbortController()
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.abort.abort()
  }
}
