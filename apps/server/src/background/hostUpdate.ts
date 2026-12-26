// Updates Ramu on this host when a person asks from any of their devices. A host with its desktop app open hands the
// install to that app, which applies only a signed, prepared build; with the app closed it downloads the release and
// opens the app without a window, which installs it, moves this service onto it and leaves. A headless host running
// from a source checkout moves to the release tag, installs and builds; one installed with npm into a folder it may
// write to, under a service manager, installs the package. Both restart when a service manager will bring them back. Nothing else is attempted:
// the person is told why and where to get the release.
import { execFile } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppInstallKind, AppUpdateStatus, RemoteUpdate } from '@ramu/shared/updates'
import type { HostUpdateResult } from '@ramu/shared/types'

export interface HostUpdateDeps {
  status(): Promise<AppUpdateStatus>
  check(): Promise<AppUpdateStatus>
  download(): Promise<AppUpdateStatus>
  /** True while this host's desktop app is open and can install. */
  desktopAttached(): boolean
  /** Whether the app on this host installs a downloaded release itself. */
  canInstall(): boolean
  /** Which release file that app installs from. */
  installKind(): AppInstallKind
  /** Asks the desktop app to install the prepared release; resolves once it accepted and is about to restart. */
  installOnDesktop(version: string): Promise<void>
  /**
   * Opens this host's installed desktop app, without a window, to install a downloaded release, when the service runs
   * with the app closed; resolves only when the app plainly did not start. The app says how it goes through
   * `desktopReported`. `whenIdle` lets it leave again while somebody uses the computer. Absent where no installed app
   * can do that (a server started from npm or a checkout, an unpacked ZIP, a package manager's install).
   */
  openDesktopToInstall?: (whenIdle: boolean) => Promise<void>
  /** The repository this server runs from, when it runs from a source checkout. */
  sourceRoot: string | null
  /** The npm package this server runs from, when it was installed from npm or started with npx. */
  npmPackage?: string | null
  /**
   * That package's global install, when this service may replace it without extra permissions. Only used under a
   * service manager: a service that cannot restart would go on with its own files replaced beneath it.
   */
  npmInstall?: NpmInstall | null
  /** Runs one command with an argument array (never a shell string) in `cwd`, failing on a non-zero exit. */
  run(command: string, args: string[], cwd: string): Promise<string>
  /** A service manager restarts this process when it exits. */
  supervised: boolean
  /** Stops the service, for its service manager to start the new build, after an update outlived its first answer. */
  restartService?: () => void
}

/** What the app opened to install says: it quits to install now, it could not, or somebody is using the computer. */
export type InstallReport = { outcome: 'installing' | 'busy' } | { outcome: 'failed'; message: string }

/** A global npm install this service may write to: the folder npm calls its prefix, and npm's own script. */
export interface NpmInstall {
  name: string
  prefix: string
  npmCli: string
}

/** A phone gives up on an answer after 45 seconds; a longer install goes on, and the device follows it. */
const ANSWER_WITHIN_MS = 25_000
/** How long the opened app has to start and prepare the release before it counts as not started. */
const REPORT_WITHIN_MS = 3 * 60_000
/** A finished install ends this service. One still running this much later did not install. */
const INSTALLED_WITHIN_MS = 5 * 60_000

/** npm leaves out install scripts unless they are named; terminals and builds need these two, as in `npm-release.yml`. */
const NPM_SCRIPTS = '--allow-scripts=node-pty,esbuild'

/** What happened, and whether the caller stops the service once the person's device has the answer. */
export interface HostUpdateRun {
  result: HostUpdateResult
  restartService: boolean
}

/** The checkout this server was built from: three folders above `apps/server/dist`, holding Ramu's own workspace. */
export function sourceCheckout(serverDist: string): string | null {
  const root = join(serverDist, '..', '..', '..')
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name?: string }
    return manifest.name === 'ramu-monorepo' && existsSync(join(root, '.git')) ? root : null
  } catch {
    return null
  }
}

/** The npm package a server was installed from: the manifest beside `dist` names it, unlike the workspace's own. */
export function npmPackage(serverDist: string): string | null {
  try {
    const { name } = JSON.parse(readFileSync(join(serverDist, '..', 'package.json'), 'utf8')) as { name?: string }
    return name && name !== '@ramu/server' ? name : null
  } catch {
    return null
  }
}

/**
 * Where npm installed this package globally, when all of it may be replaced without extra permissions. Null for npx's
 * cache, a project's own dependencies and another package manager's store, and on Windows, whose npm needs a shell.
 */
export function npmInstall(serverDist: string, node = process.execPath): NpmInstall | null {
  const name = npmPackage(serverDist)
  if (!name || process.platform === 'win32') return null
  try {
    const folder = realpathSync(join(serverDist, '..'))
    const modules = folder.slice(0, -(name.length + 1))
    if (join(modules, name) !== folder || !modules.endsWith('/lib/node_modules')) return null
    const prefix = dirname(dirname(modules))
    for (const path of [folder, dirname(folder), modules, join(prefix, 'bin')]) accessSync(path, constants.W_OK)
    const npmCli = realpathSync(join(dirname(node), 'npm'))
    return npmCli.endsWith('.js') ? { name, prefix, npmCli } : null
  } catch {
    return null
  }
}

/** One build step: an argument array, never a shell; bounded in time and output; the end of its errors on failure. */
export function runCommand(command: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(
      command,
      args,
      { cwd, timeout: 15 * 60_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, CI: '1' } },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        const tail = `${stderr}`.trim().split('\n').slice(-5).join('\n')
        reject(new Error(`${command} ${args[0] ?? ''} failed${tail ? `: ${tail}` : ''}`))
      },
    ),
  )
}

/** systemd and launchd mark the processes they supervise; `RAMU_SUPERVISED=1` says so for anything else. */
export const isSupervised = (env: NodeJS.ProcessEnv = process.env) =>
  env.RAMU_SUPERVISED === '1' ||
  Boolean(env.INVOCATION_ID) ||
  Boolean(env.XPC_SERVICE_NAME && env.XPC_SERVICE_NAME !== '0')

const installing = (version: string): HostUpdateResult => ({
  outcome: 'restarting',
  version,
  message: `Ramu ${version} is installing. The host restarts and reconnects.`,
  follow: true,
})

export class HostUpdater {
  private running = false
  /** A build that failed here is not tried again from afar; the person retries on the host. */
  private failed: string | null = null
  /** A release that did not install by itself is left for the person to ask for. */
  private unattendedFailed: string | null = null
  private ended: { version: string; message: string } | null = null
  private reported: (report: InstallReport) => void = () => {}
  private watchdog?: NodeJS.Timeout
  constructor(private readonly deps: HostUpdateDeps) {}

  /** Whether `apply` can install a release here, and why not, in the order it tries each way. */
  remoteUpdate(): RemoteUpdate {
    const installsItself = this.deps.canInstall()
    const packaged = this.deps.installKind() === 'package'
    const blocked = (reason: RemoteUpdate['blocked']) => ({ blocked: reason, installsItself })
    if (this.deps.desktopAttached()) return blocked(installsItself ? null : packaged ? 'packageManager' : 'manual')
    if (this.deps.openDesktopToInstall || this.deps.sourceRoot || (this.deps.npmInstall && this.deps.supervised))
      return blocked(null)
    if (this.deps.npmPackage) return { ...blocked('npm'), npmPackage: this.deps.npmPackage }
    return blocked(packaged ? 'packageManager' : 'closed')
  }

  /** How the last update asked for here ended, while this service still runs the old release. */
  lastInstall(): AppUpdateStatus['lastInstall'] {
    return this.ended
  }

  /** The opened app's word on the install it was opened for. */
  desktopReported(report: InstallReport): void {
    this.reported(report)
  }

  async apply(): Promise<HostUpdateRun> {
    if (this.running || this.watchdog) throw new Error('An update is already running on this host.')
    this.running = true
    this.ended = null
    let version = ''
    const work = this.install((found) => (version = found)).finally(() => {
      this.running = false
    })
    let timer: NodeJS.Timeout | undefined
    const slow = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ANSWER_WITHIN_MS)
    })
    const finished = await Promise.race([work, slow]).finally(() => clearTimeout(timer))
    if (finished) return finished
    void work.then(
      ({ result, restartService }) => {
        if (restartService) this.deps.restartService?.()
        else if (result.outcome !== 'restarting') this.ended = { version: result.version, message: result.message }
      },
      (error: unknown) => {
        this.ended = { version, message: error instanceof Error ? error.message : String(error) }
      },
    )
    return {
      result: {
        outcome: 'restarting',
        version,
        message: `Ramu ${version} is being installed on this host. It restarts and reconnects when that is done.`,
        follow: true,
      },
      restartService: false,
    }
  }

  /**
   * Auto-update with the app closed: opens it to install a release that is already downloaded, once nothing runs here.
   * The app leaves again while somebody uses the computer, as an open one waits for them. False when it should be left
   * for a while.
   */
  async installWhenIdle(idle: () => Promise<boolean>): Promise<boolean> {
    const open = this.deps.openDesktopToInstall
    if (!open || this.running || this.watchdog || this.deps.desktopAttached()) return true
    const { phase, release } = await this.deps.status()
    if (phase !== 'ready' || !release || release.version === this.unattendedFailed) return true
    if (!(await idle()) || this.running || this.deps.desktopAttached()) return true
    this.running = true
    try {
      return (await this.throughDesktop(release.version, () => open(true))) === 'installing'
    } catch (error) {
      this.unattendedFailed = release.version
      this.ended = { version: release.version, message: error instanceof Error ? error.message : String(error) }
      return false
    } finally {
      this.running = false
    }
  }

  private async install(found: (version: string) => void): Promise<HostUpdateRun> {
    let status = await this.deps.status()
    if (!status.release) status = await this.deps.check()
    const release = status.release
    const done = (result: HostUpdateResult, restartService = false): HostUpdateRun => ({ result, restartService })
    if (!release) return done({ outcome: 'current', version: status.currentVersion, message: 'Ramu is up to date.' })
    const { version, notesUrl } = release
    found(version)
    if (this.failed === version)
      return done({
        outcome: 'unavailable',
        version,
        message: `Ramu ${version} did not install on this host last time. Retry it on the host itself.`,
        notesUrl,
      })
    if (this.deps.desktopAttached()) {
      await this.downloaded(status)
      await this.deps.installOnDesktop(version)
      this.expectInstalled(version)
      return done(installing(version))
    }
    const open = this.deps.openDesktopToInstall
    if (open) {
      await this.downloaded(status)
      await this.throughDesktop(version, () => open(false))
      return done(installing(version))
    }
    if (this.deps.sourceRoot) {
      const result = await this.fromSource(this.deps.sourceRoot, version)
      return done(result, result.outcome === 'restarting')
    }
    if (this.deps.npmInstall && this.deps.supervised)
      return done(await this.fromNpm(this.deps.npmInstall, status.currentVersion, version), true)
    // Elsewhere npm installed where only the person may write (a system prefix), or it runs from npx's cache.
    if (this.deps.npmPackage)
      return done({
        outcome: 'unavailable',
        version,
        message: `This host runs Ramu from npm. Run npm install --global ${NPM_SCRIPTS} ${this.deps.npmPackage}@${version} there and restart it, or start it with npx ${NPM_SCRIPTS} ${this.deps.npmPackage}@${version}.`,
        notesUrl,
      })
    return done({
      outcome: 'unavailable',
      version,
      message: `This host runs Ramu without its desktop app open, so it cannot install ${version} itself. Open Ramu there, or install the release from GitHub.`,
      notesUrl,
    })
  }

  private async downloaded(status: AppUpdateStatus): Promise<void> {
    if (status.phase !== 'ready') status = await this.deps.download()
    if (status.phase !== 'ready')
      throw new Error(status.error ?? `Ramu ${status.release?.version ?? ''} could not be downloaded on this host.`)
  }

  /** Opens the closed app to install, and waits for its word: a request alone says nothing about how it went. */
  private async throughDesktop(version: string, open: () => Promise<void>): Promise<'installing' | 'busy'> {
    let timer: NodeJS.Timeout | undefined
    const failed = (message: string): InstallReport => ({ outcome: 'failed', message })
    try {
      const report = await new Promise<InstallReport>((resolve) => {
        this.reported = resolve
        timer = setTimeout(
          () => resolve(failed('Its Ramu app was opened to install it but did not answer.')),
          REPORT_WITHIN_MS,
        )
        timer.unref()
        void open().then(() =>
          resolve(failed('Its Ramu app could not start. Somebody must be signed in at that computer’s screen.')),
        )
      })
      if (report.outcome === 'failed')
        throw new Error(`Ramu ${version} was not installed, and this host keeps the version it runs. ${report.message}`)
      if (report.outcome === 'installing') this.expectInstalled(version)
      return report.outcome
    } finally {
      clearTimeout(timer)
    }
  }

  /** The new release replaces this service, so one that is still here after a while says that it did not. */
  private expectInstalled(version: string): void {
    const failed = (reason: string) => {
      clearTimeout(this.watchdog)
      this.watchdog = undefined
      this.unattendedFailed = version
      this.ended = {
        version,
        message: `Ramu ${version} was not installed, and this host keeps the version it runs. ${reason}`,
      }
    }
    this.watchdog = setTimeout(() => failed('Try again, or open Ramu there.'), INSTALLED_WITHIN_MS)
    this.watchdog.unref()
    // The app that comes back may find that the install did not take.
    this.reported = (report) => {
      if (report.outcome === 'failed') failed(report.message)
    }
  }

  private async fromNpm(install: NpmInstall, previous: string, version: string): Promise<HostUpdateResult> {
    const { name, prefix, npmCli } = install
    const put = (wanted: string) =>
      this.deps.run(
        process.execPath,
        [
          npmCli,
          'install',
          '--global',
          '--prefix',
          prefix,
          NPM_SCRIPTS,
          '--no-audit',
          '--no-fund',
          `${name}@${wanted}`,
        ],
        prefix,
      )
    try {
      await put(version)
      const cli = join(prefix, 'lib', 'node_modules', name, 'dist', 'cli.js')
      // Started once before it replaces the running version: a package that cannot start here is put back.
      const started = (await this.deps.run(process.execPath, [cli, '--version'], prefix)).trim()
      if (!started.includes(version)) throw new Error(`it reports version ${started || 'nothing'}`)
    } catch (error) {
      this.failed = version
      await put(previous).catch(() => {})
      throw new Error(
        `Ramu ${version} did not install from npm on this host, so it keeps the version it runs: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    return {
      outcome: 'restarting',
      version,
      message: `Ramu ${version} is installed. The host restarts and reconnects.`,
      follow: true,
    }
  }

  private async fromSource(root: string, version: string): Promise<HostUpdateResult> {
    const run = (command: string, ...args: string[]) => this.deps.run(command, args, root)
    if ((await run('git', 'status', '--porcelain', '--untracked-files=no')).trim())
      return {
        outcome: 'unavailable',
        version,
        message: `This host's Ramu checkout has local changes, so it is left as it is. Commit or discard them, then update.`,
      }
    const previous = (await run('git', 'rev-parse', 'HEAD')).trim()
    const tag = `v${version}`
    try {
      await run('git', 'fetch', '--tags', '--quiet', 'origin', `refs/tags/${tag}:refs/tags/${tag}`)
      await run('git', 'checkout', '--quiet', '--detach', tag)
      await run('pnpm', 'install', '--frozen-lockfile')
      await run('pnpm', 'build')
    } catch (error) {
      this.failed = version
      // Put the checkout and its build back as they were, so the next restart still starts the version that ran.
      await run('git', 'checkout', '--quiet', '--detach', previous).catch(() => {})
      await run('pnpm', 'install', '--frozen-lockfile').catch(() => {})
      await run('pnpm', 'build').catch(() => {})
      throw new Error(
        `Ramu ${version} did not build on this host, so it keeps the version it runs: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    if (!this.deps.supervised)
      return {
        outcome: 'built',
        version,
        message: `Ramu ${version} is built. Restart Ramu's service on this host to start it; no service manager restarts it here.`,
      }
    return {
      outcome: 'restarting',
      version,
      message: `Ramu ${version} is built. The host restarts and reconnects.`,
      follow: true,
    }
  }
}
