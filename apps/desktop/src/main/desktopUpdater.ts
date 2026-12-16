import { app, autoUpdater } from 'electron'
import { createServer, type Server } from 'node:http'
import { accessSync, constants, createReadStream, existsSync, renameSync, rmSync } from 'node:fs'
import { chmod, copyFile } from 'node:fs/promises'
import { basename, dirname, join, win32 } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  INSTALL_ASSET,
  defaultInstallKind,
  installKindOf,
  type AppInstallKind,
  type AppRelease,
  type AppUpdateStatus,
} from '@ramu/shared/updates'
import { newerVersion } from '@ramu/shared/version'

/** Set on the start that follows an install that failed. */
export const UPDATE_FAILED = '--update-failed'

/** How this app installs a release, and whether it can on this machine. */
export interface UpdateMethod {
  kind: AppInstallKind
  supported: boolean
  /** The AppImage file the app runs from, which an update replaces. */
  appImage?: string
}

/**
 * How an app installs updates: a signed macOS app through Squirrel.Mac, a Windows app that Squirrel installed (it has
 * `Update.exe` beside its versioned folder) through Squirrel.Windows, and an AppImage by replacing its own file, which
 * needs a folder it may write to. A `.deb` or `.rpm` belongs to the package manager and a ZIP installs by hand.
 */
export function updateMethod(app: {
  platform: NodeJS.Platform
  packaged: boolean
  execPath: string
  appImage: string | undefined
  /** Whether the macOS bundle carries a Developer ID signature. */
  signed: () => boolean
  exists: (path: string) => boolean
  writable: (path: string) => boolean
}): UpdateMethod {
  const kind = installKindOf(app.platform, app.execPath, !!app.appImage)
  if (!app.packaged) return { kind: defaultInstallKind(app.platform), supported: false }
  if (app.platform === 'darwin') return { kind, supported: app.signed() }
  if (app.platform === 'win32')
    return { kind, supported: app.exists(win32.join(win32.dirname(app.execPath), '..', 'Update.exe')) }
  if (kind === 'appimage' && app.appImage)
    return {
      kind,
      supported: app.writable(app.appImage) && app.writable(dirname(app.appImage)),
      appImage: app.appImage,
    }
  return { kind, supported: false }
}

function currentUpdateMethod(): UpdateMethod {
  return updateMethod({
    platform: process.platform,
    packaged: app.isPackaged,
    execPath: process.execPath,
    appImage: process.env.APPIMAGE || undefined,
    signed: () => {
      const bundle = process.execPath.slice(0, process.execPath.indexOf('.app/Contents/MacOS/') + 4)
      const signature = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], { encoding: 'utf8' })
      return signature.status === 0 && /TeamIdentifier=[A-Z0-9]{10}\b/.test(signature.stderr)
    },
    exists: existsSync,
    writable: (path) => {
      try {
        accessSync(path, constants.W_OK)
        return true
      } catch {
        return false
      }
    },
  })
}

/**
 * The package's own file name inside a release asset (`win32-x64-ramu-1.2.0-full.nupkg` → `ramu-1.2.0-full.nupkg`).
 * Squirrel reads the package id and version from that name, so the platform prefix the release adds must go.
 */
export function squirrelPackageName(assetName: string): string {
  const name = /^win32-(?:x64|arm64)-([\w.-]+-full\.nupkg)$/.exec(assetName)?.[1]
  if (!name) throw new Error('The downloaded update is not a Windows update package')
  return name
}

/** Squirrel.Windows' release index for one full package: its SHA-1, file name and size, which Squirrel checks. */
export const squirrelReleases = (sha1: string, name: string, size: number) => `${sha1.toUpperCase()} ${name} ${size}`

/** Where a new AppImage is written before it replaces the running one: beside it, so the rename stays on one disk. */
export const appImageStaging = (appImage: string) => join(dirname(appImage), `.${basename(appImage)}.update`)

/** The SHA-256 (what the release's checksums list) and SHA-1 (what Squirrel checks) of a file, in one read. */
function digests(path: string): Promise<{ sha256: string; sha1: string; size: number }> {
  return new Promise((resolve, reject) => {
    const sha256 = createHash('sha256'),
      sha1 = createHash('sha1')
    let size = 0
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => {
        size += chunk.length
        sha256.update(chunk)
        sha1.update(chunk)
      })
      .on('end', () => resolve({ sha256: sha256.digest('hex'), sha1: sha1.digest('hex'), size }))
  })
}

/** A file the local feed serves: fixed text, or a staged file streamed as is. */
type FeedFile = { type: string; text: string } | { type: string; path: string; size: number }

/** The detached service stages GitHub assets; Electron verifies and installs them.
 * This object never restarts the daemon, and installs only when told to: by the person, or by the unattended check
 * (`mayInstallUnattended`) once nothing is running. */
export class DesktopUpdater {
  private server?: Server
  private preparing?: Promise<void>
  private preparedVersion = ''
  ready = false
  /**
   * The app is quitting to install. Closing the last window must not quit it meanwhile: Squirrel.Mac quits the app
   * itself once it has arranged the relaunch, and a quit that comes first installs without starting Ramu again.
   */
  installing = false
  error: string | null = null
  readonly supported: boolean
  readonly kind: AppInstallKind
  private appImage?: string
  constructor(
    private userData: string,
    private changed: () => void,
    method: UpdateMethod = currentUpdateMethod(),
  ) {
    this.supported = method.supported
    this.kind = method.kind
    this.appImage = method.appImage
    autoUpdater.on('update-downloaded', () => {
      this.ready = true
      this.changed()
    })
    // Squirrel.Windows compares versions itself and may decline a package it does not count as newer.
    autoUpdater.on('update-not-available', () => {
      if (this.ready || !this.preparedVersion) return
      this.fail('The update could not be applied. Install the release from GitHub.')
    })
    autoUpdater.on('error', (error) => {
      this.fail(error.message)
      if (!this.installing) return
      // The windows are already gone, so start again as before; the flag keeps that start from retrying at once.
      this.installing = false
      app.relaunch({ args: [...process.argv.slice(1).filter((arg) => arg !== '--install-update'), UPDATE_FAILED] })
      app.quit()
    })
  }
  private fail(message: string) {
    this.error = message
    this.preparedVersion = ''
    this.changed()
  }
  prepare(status: AppUpdateStatus): Promise<void> {
    const release = status.release
    if (
      !this.supported ||
      status.phase !== 'ready' ||
      !release ||
      !newerVersion(release.version, app.getVersion()) ||
      // A service older than this app may have staged another kind of file; it is replaced once it restarts.
      !INSTALL_ASSET[this.kind].test(release.assetName)
    )
      return Promise.resolve()
    if (this.preparing) return this.preparing
    if (this.preparedVersion === release.version) return Promise.resolve()
    this.preparing = (async () => {
      const path = join(this.userData, 'app-updates', release.assetName)
      if (!/^[\w.-]+$/.test(release.assetName) || !existsSync(path)) throw new Error('Downloaded update is missing')
      this.error = null
      this.ready = false
      if (this.kind === 'appimage') await this.stageAppImage(path, release)
      else if (this.kind === 'squirrel') await this.feedSquirrelWindows(path, release)
      else await this.feedSquirrelMac(path, release)
    })()
      .catch((error) => this.fail(String(error)))
      .finally(() => {
        this.preparing = undefined
      })
    return this.preparing
  }
  /** Checks a staged file against the release checksum the service verified it with, so nothing swapped it since. */
  private async verified(path: string, release: AppRelease) {
    const digest = await digests(path)
    // Squirrel.Mac checks the new app's code signature itself; the other paths have only the checksum.
    if ((release.sha256 || this.kind !== 'zip') && digest.sha256 !== release.sha256)
      throw new Error('The update did not match the release checksum, so it was not installed.')
    return digest
  }
  private async feedSquirrelMac(path: string, release: AppRelease) {
    await this.verified(path, release)
    const url = await this.serve((base) => ({
      feed: {
        type: 'application/json',
        text: JSON.stringify({
          url: `${base}/update.zip`,
          name: `Ramu ${release.version}`,
          notes: `Update from ${release.notesUrl}`,
          pub_date: release.publishedAt,
        }),
      },
      'update.zip': { type: 'application/zip', path, size: release.size },
    }))
    this.preparedVersion = release.version
    autoUpdater.setFeedURL({ url: `${url}/feed` })
    autoUpdater.checkForUpdates()
  }
  /** Squirrel.Windows reads `RELEASES` from the feed folder, then downloads, checks and applies the package it names. */
  private async feedSquirrelWindows(path: string, release: AppRelease) {
    const name = squirrelPackageName(release.assetName)
    const digest = await this.verified(path, release)
    const url = await this.serve(() => ({
      RELEASES: { type: 'text/plain', text: squirrelReleases(digest.sha1, name, digest.size) },
      [name]: { type: 'application/octet-stream', path, size: digest.size },
    }))
    this.preparedVersion = release.version
    autoUpdater.setFeedURL({ url })
    autoUpdater.checkForUpdates()
  }
  /** Copies the new AppImage beside the running one and checks the copy; `install` renames it over the old file. */
  private async stageAppImage(path: string, release: AppRelease) {
    const target = this.appImage
    if (!target) throw new Error('This app is not running from an AppImage')
    const staging = appImageStaging(target)
    try {
      await copyFile(path, staging)
      await chmod(staging, 0o755)
      await this.verified(staging, release)
    } catch (error) {
      rmSync(staging, { force: true })
      throw error
    }
    this.preparedVersion = release.version
    this.ready = true
    this.changed()
  }
  /** Serves the feed's files on loopback under a random path, so only this app's updater can find them. */
  private async serve(files: (base: string) => Record<string, FeedFile>): Promise<string> {
    this.server?.close()
    const token = randomBytes(24).toString('hex')
    let routes: Record<string, FeedFile> = {}
    const server = createServer((request, response) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405).end()
        return
      }
      // Squirrel.Windows adds the app's id and version as a query; the files are the same for every asker.
      const [path = ''] = (request.url ?? '').split('?')
      const name = path.startsWith(`/${token}/`) ? path.slice(token.length + 2) : ''
      const file = Object.hasOwn(routes, name) ? routes[name] : undefined
      if (!file) {
        response.writeHead(404).end()
        return
      }
      if ('text' in file) {
        response.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'no-store' }).end(file.text)
        return
      }
      response.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.size })
      if (request.method === 'HEAD') {
        response.end()
        return
      }
      const stream = createReadStream(file.path)
      stream.on('error', () => response.destroy())
      stream.pipe(response)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject)
        resolve()
      })
    })
    this.server = server
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Could not start local update feed')
    const base = `http://127.0.0.1:${address.port}/${token}`
    routes = files(base)
    return base
  }
  /** Prepares a staged release and waits, bounded, until it can install; for an install asked from another device. */
  async readyFor(status: AppUpdateStatus, timeoutMs = 120_000): Promise<void> {
    if (!this.supported)
      throw new Error(
        'This Ramu build cannot install updates itself. Install the release from GitHub, or through the package manager, on this host.',
      )
    await this.prepare(status)
    const until = Date.now() + timeoutMs
    while (!this.ready) {
      if (this.error) throw new Error(this.error)
      if (Date.now() > until) throw new Error('The update did not finish preparing on this host.')
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  install() {
    if (!this.ready) throw new Error(this.error ?? 'The native app update is not ready yet')
    if (this.kind === 'appimage' && this.appImage) {
      // A rename is atomic: the file is the old app or the new one, never half of each. The running app keeps its
      // mount of the old file, which goes away when it quits.
      renameSync(appImageStaging(this.appImage), this.appImage)
      this.ready = false
      this.installing = true
      app.relaunch({ execPath: this.appImage, args: [] })
      app.quit()
      return
    }
    this.installing = true
    autoUpdater.quitAndInstall()
  }
  close() {
    this.server?.close()
  }
}
