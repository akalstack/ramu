import { afterEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppUpdateStatus } from '@ramu/shared/updates'
import {
  HostUpdater,
  npmInstall as findNpmInstall,
  isSupervised,
  npmPackage,
  sourceCheckout,
  type HostUpdateDeps,
} from '../src/background/hostUpdate'

const release = {
  version: '0.2.0',
  notesUrl: 'https://github.com/akalstack/ramu/releases/tag/v0.2.0',
  publishedAt: '',
  assetUrl: '',
  assetName: 'a.zip',
  size: 1,
  checksumsUrl: '',
}
const status = (patch: Partial<AppUpdateStatus> = {}): AppUpdateStatus => ({
  currentVersion: '0.1.0',
  phase: 'available',
  release,
  checkedAt: null,
  error: null,
  downloadedBytes: 0,
  ...patch,
})

function deps(patch: Partial<HostUpdateDeps> = {}) {
  const commands: string[] = []
  const value: HostUpdateDeps = {
    status: async () => status(),
    check: async () => status(),
    download: async () => status({ phase: 'ready' }),
    desktopAttached: () => false,
    canInstall: () => false,
    installKind: () => 'zip',
    installOnDesktop: vi.fn(async () => {}),
    sourceRoot: null,
    run: async (command, args) => {
      commands.push([command, ...args].join(' '))
      return command === 'git' && args[0] === 'rev-parse' ? 'abc123\n' : ''
    },
    supervised: false,
    ...patch,
  }
  return { value, commands }
}

describe('updating Ramu on a host from another device', () => {
  it('says a host is current without touching anything', async () => {
    const { value, commands } = deps({
      status: async () => status({ release: null }),
      check: async () => status({ release: null }),
    })
    expect((await new HostUpdater(value).apply()).result).toMatchObject({ outcome: 'current', version: '0.1.0' })
    expect(commands).toEqual([])
  })

  it('hands the install to the open desktop app once the release is downloaded', async () => {
    const download = vi.fn(async () => status({ phase: 'ready' }))
    const { value } = deps({ desktopAttached: () => true, download })
    const run = await new HostUpdater(value).apply()
    expect(download).toHaveBeenCalledOnce()
    expect(value.installOnDesktop).toHaveBeenCalledWith('0.2.0')
    expect(run).toEqual({ result: expect.objectContaining({ outcome: 'restarting' }), restartService: false })
  })

  it('rebuilds a headless checkout on the release tag and restarts it only under a service manager', async () => {
    const supervisedRun = deps({ sourceRoot: '/opt/ramu', supervised: true })
    expect(await new HostUpdater(supervisedRun.value).apply()).toMatchObject({
      result: { outcome: 'restarting', version: '0.2.0' },
      restartService: true,
    })
    expect(supervisedRun.commands).toEqual([
      'git status --porcelain --untracked-files=no',
      'git rev-parse HEAD',
      'git fetch --tags --quiet origin refs/tags/v0.2.0:refs/tags/v0.2.0',
      'git checkout --quiet --detach v0.2.0',
      'pnpm install --frozen-lockfile',
      'pnpm build',
    ])
    const alone = deps({ sourceRoot: '/opt/ramu', supervised: false })
    expect(await new HostUpdater(alone.value).apply()).toMatchObject({
      result: { outcome: 'built' },
      restartService: false,
    })
  })

  it('leaves a checkout with local changes as it is', async () => {
    const { value, commands } = deps({
      sourceRoot: '/opt/ramu',
      run: async (command, args) => {
        commands.push([command, ...args].join(' '))
        return args[0] === 'status' ? ' M apps/server/src/index.ts\n' : ''
      },
    })
    expect((await new HostUpdater(value).apply()).result).toMatchObject({ outcome: 'unavailable' })
    expect(commands).toEqual(['git status --porcelain --untracked-files=no'])
  })

  it('puts a failed build back on the version that ran, and does not retry that release from afar', async () => {
    const { value, commands } = deps({ sourceRoot: '/opt/ramu', supervised: true })
    const run = value.run
    value.run = async (command, args, cwd) => {
      if (
        command === 'pnpm' &&
        args[0] === 'build' &&
        commands.includes('git checkout --quiet --detach v0.2.0') &&
        !commands.includes('git checkout --quiet --detach abc123')
      ) {
        commands.push('pnpm build')
        throw new Error('pnpm build failed: type error')
      }
      return run(command, args, cwd)
    }
    const updater = new HostUpdater(value)
    await expect(updater.apply()).rejects.toThrow(/did not build on this host, so it keeps the version it runs/)
    expect(commands.slice(-3)).toEqual([
      'git checkout --quiet --detach abc123',
      'pnpm install --frozen-lockfile',
      'pnpm build',
    ])
    expect((await updater.apply()).result).toMatchObject({ outcome: 'unavailable', notesUrl: release.notesUrl })
  })

  it('tells a packaged host without its app open to install the release itself, and runs one update at a time', async () => {
    const { value } = deps()
    expect((await new HostUpdater(value).apply()).result).toMatchObject({
      outcome: 'unavailable',
      notesUrl: release.notesUrl,
    })
    let finish!: () => void
    const slow = deps({
      desktopAttached: () => true,
      installOnDesktop: () => new Promise<void>((resolve) => (finish = resolve)),
    })
    const updater = new HostUpdater(slow.value)
    const first = updater.apply()
    await vi.waitFor(() => expect(finish).toBeDefined())
    await expect(updater.apply()).rejects.toThrow(/already running/)
    finish()
    await first
  })
})

it('tells a host installed from npm the command that updates it', async () => {
  const { value, commands } = deps({ npmPackage: '@akalstack/ramu' })
  expect((await new HostUpdater(value).apply()).result).toMatchObject({
    outcome: 'unavailable',
    message: expect.stringContaining('npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu@0.2.0'),
  })
  expect(commands).toEqual([])
  const root = mkdtempSync(join(tmpdir(), 'ramu-npm-'))
  try {
    mkdirSync(join(root, 'dist'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@akalstack/ramu' }))
    expect(npmPackage(join(root, 'dist'))).toBe('@akalstack/ramu')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@ramu/server' }))
    expect(npmPackage(join(root, 'dist'))).toBeNull()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('finds the checkout a server was built from, and knows when a service manager restarts it', () => {
  const root = mkdtempSync(join(tmpdir(), 'ramu-checkout-'))
  try {
    mkdirSync(join(root, 'apps', 'server', 'dist'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'ramu-monorepo' }))
    expect(sourceCheckout(join(root, 'apps', 'server', 'dist'))).toBeNull()
    mkdirSync(join(root, '.git'))
    expect(sourceCheckout(join(root, 'apps', 'server', 'dist'))).toBe(join(root))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  expect(isSupervised({ INVOCATION_ID: 'x' })).toBe(true)
  expect(isSupervised({ XPC_SERVICE_NAME: 'app.ramu.server' })).toBe(true)
  expect(isSupervised({ XPC_SERVICE_NAME: '0' })).toBe(false)
  expect(isSupervised({ RAMU_SUPERVISED: '1' })).toBe(true)
  expect(isSupervised({})).toBe(false)
})

it('says whether it can be updated from another device, and why not', () => {
  const remote = (patch: Partial<HostUpdateDeps>) => new HostUpdater(deps(patch).value).remoteUpdate()
  const installs = { canInstall: () => true }
  expect(remote({ desktopAttached: () => true, ...installs })).toEqual({ blocked: null, installsItself: true })
  expect(remote({ openDesktopToInstall: async () => {}, ...installs })).toEqual({ blocked: null, installsItself: true })
  expect(remote({ sourceRoot: '/opt/ramu' })).toEqual({ blocked: null, installsItself: false })
  expect(remote({ desktopAttached: () => true })).toMatchObject({ blocked: 'manual' })
  expect(remote({ desktopAttached: () => true, installKind: () => 'package' })).toMatchObject({
    blocked: 'packageManager',
  })
  expect(remote({ installKind: () => 'package' })).toMatchObject({ blocked: 'packageManager' })
  const npmInstall = { name: '@akalstack/ramu', prefix: '/home/me/.npm', npmCli: '/npm-cli.js' }
  expect(remote({ npmPackage: '@akalstack/ramu', npmInstall, supervised: true })).toMatchObject({ blocked: null })
  expect(remote({ npmPackage: '@akalstack/ramu', npmInstall })).toMatchObject({ blocked: 'npm' })
  expect(remote({ npmPackage: '@akalstack/ramu' })).toEqual({
    blocked: 'npm',
    npmPackage: '@akalstack/ramu',
    installsItself: false,
  })
  expect(remote({})).toMatchObject({ blocked: 'closed' })
})

describe('with its desktop app closed', () => {
  afterEach(() => vi.useRealTimers())
  /** A closed app that opens on request; `says` is how the test makes it report. */
  const closedApp = (patch: Partial<HostUpdateDeps> = {}) => {
    const download = vi.fn(async () => status({ phase: 'ready' }))
    const openDesktopToInstall = vi.fn((_whenIdle: boolean) => new Promise<void>(() => {}))
    const updater = new HostUpdater(deps({ download, openDesktopToInstall, ...patch }).value)
    return { updater, download, openDesktopToInstall }
  }

  it.each(['zip', 'squirrel', 'appimage'] as const)(
    'downloads the release, opens the app to install it (%s) and answers once the app does',
    async (kind) => {
      const { updater, download, openDesktopToInstall } = closedApp({ installKind: () => kind })
      const answer = updater.apply()
      await vi.waitFor(() => expect(openDesktopToInstall).toHaveBeenCalledExactlyOnceWith(false))
      expect(download).toHaveBeenCalledOnce()
      await expect(updater.apply()).rejects.toThrow(/already running/)
      updater.desktopReported({ outcome: 'installing' })
      // The app that comes up restarts the service, so the service does not do it as well.
      expect(await answer).toEqual({
        result: expect.objectContaining({ outcome: 'restarting', version: '0.2.0', follow: true }),
        restartService: false,
      })
      expect(updater.lastInstall()).toBeNull()
    },
  )

  it('opens nothing after a failed download, and says why', async () => {
    const { updater, openDesktopToInstall } = closedApp({
      download: async () => status({ phase: 'error', error: 'Disk full' }),
    })
    await expect(updater.apply()).rejects.toThrow('Disk full')
    expect(openDesktopToInstall).not.toHaveBeenCalled()
  })

  it('says why the app did not install, as for a bad signature, and can be asked again', async () => {
    const { updater, openDesktopToInstall } = closedApp()
    const answer = updater.apply()
    const failed = expect(answer).rejects.toThrow(/was not installed, .*keeps the version it runs. Code signature/)
    await vi.waitFor(() => expect(openDesktopToInstall).toHaveBeenCalled())
    updater.desktopReported({ outcome: 'failed', message: 'Code signature did not pass validation' })
    await failed
    const again = updater.apply()
    await vi.waitFor(() => expect(openDesktopToInstall).toHaveBeenCalledTimes(2))
    updater.desktopReported({ outcome: 'installing' })
    expect((await again).result.outcome).toBe('restarting')
  })

  it('says so when nobody is signed in to open the app for', async () => {
    const { updater } = closedApp({ openDesktopToInstall: async () => {} })
    await expect(updater.apply()).rejects.toThrow(/Somebody must be signed in/)
  })

  it('answers a phone before it gives up, and tells it later how a slow download or install ended', async () => {
    vi.useFakeTimers()
    const { updater } = closedApp({
      download: () =>
        new Promise((resolve) => setTimeout(() => resolve(status({ phase: 'error', error: 'Disk full' })), 60_000)),
    })
    const answer = updater.apply()
    await vi.advanceTimersByTimeAsync(25_000)
    expect((await answer).result).toMatchObject({ outcome: 'restarting', follow: true })
    expect(updater.lastInstall()).toBeNull()
    await vi.advanceTimersByTimeAsync(40_000)
    expect(updater.lastInstall()).toEqual({ version: '0.2.0', message: 'Disk full' })
  })

  it('says so when the app never answers', async () => {
    vi.useFakeTimers()
    const { updater } = closedApp()
    const answer = updater.apply()
    await vi.advanceTimersByTimeAsync(25_000)
    await answer
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(updater.lastInstall()?.message).toMatch(/did not answer/)
  })

  it('says so when the app quit to install and the old release came back, or nothing did', async () => {
    vi.useFakeTimers()
    const install = async () => {
      const app = closedApp()
      const answer = app.updater.apply()
      await vi.advanceTimersByTimeAsync(0)
      app.updater.desktopReported({ outcome: 'installing' })
      await answer
      return app.updater
    }
    const cameBack = await install()
    cameBack.desktopReported({ outcome: 'failed', message: 'The new version could not replace the installed app.' })
    expect(cameBack.lastInstall()?.message).toMatch(/could not replace the installed app/)
    const silent = await install()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(silent.lastInstall()?.message).toMatch(/was not installed/)
  })

  it('installs a downloaded release by itself only once nothing runs, and leaves a failed one alone', async () => {
    const ready = { status: async () => status({ phase: 'ready' }) }
    const { updater, openDesktopToInstall } = closedApp(ready)
    expect(await updater.installWhenIdle(async () => false)).toBe(true)
    expect(openDesktopToInstall).not.toHaveBeenCalled()
    const busy = updater.installWhenIdle(async () => true)
    await vi.waitFor(() => expect(openDesktopToInstall).toHaveBeenCalledExactlyOnceWith(true))
    updater.desktopReported({ outcome: 'busy' })
    expect(await busy).toBe(false)
    const failing = updater.installWhenIdle(async () => true)
    await vi.waitFor(() => expect(openDesktopToInstall).toHaveBeenCalledTimes(2))
    updater.desktopReported({ outcome: 'failed', message: 'no' })
    expect(await failing).toBe(false)
    expect(await updater.installWhenIdle(async () => true)).toBe(true)
    expect(openDesktopToInstall).toHaveBeenCalledTimes(2)
    // Not downloaded yet, or an app is open that does this itself.
    for (const patch of [{}, { ...ready, desktopAttached: () => true }]) {
      const other = closedApp(patch)
      expect(await other.updater.installWhenIdle(async () => true)).toBe(true)
      expect(other.openDesktopToInstall).not.toHaveBeenCalled()
    }
  })
})

describe('on a host installed from npm that may replace itself', () => {
  const npmInstall = { name: '@akalstack/ramu', prefix: '/home/me/.npm', npmCli: '/npm-cli.js' }
  const npm = (version: string) => {
    const commands: string[] = []
    const { value } = deps({
      npmPackage: npmInstall.name,
      npmInstall,
      supervised: true,
      run: async (_command, args) => {
        commands.push(args.slice(1).join(' '))
        return args[1] === '--version' ? `${version}\n` : ''
      },
    })
    return { updater: new HostUpdater(value), commands }
  }

  it('installs the package, starts it once to check it, and restarts', async () => {
    const { updater, commands } = npm('0.2.0')
    expect(await updater.apply()).toMatchObject({
      result: { outcome: 'restarting', version: '0.2.0' },
      restartService: true,
    })
    expect(commands).toEqual([
      'install --global --prefix /home/me/.npm --allow-scripts=node-pty,esbuild --no-audit --no-fund @akalstack/ramu@0.2.0',
      '--version',
    ])
  })

  it('puts the old version back when the new one does not start', async () => {
    const { updater, commands } = npm('')
    await expect(updater.apply()).rejects.toThrow(/keeps the version it runs/)
    expect(commands.at(-1)).toContain('@akalstack/ramu@0.1.0')
    expect((await updater.apply()).result.outcome).toBe('unavailable')
  })

  it.skipIf(process.platform === 'win32')('is only one whose global folder this service may write to', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-npm-global-')))
    try {
      const dist = join(root, 'lib', 'node_modules', '@akalstack', 'ramu', 'dist')
      mkdirSync(dist, { recursive: true })
      mkdirSync(join(root, 'bin'))
      writeFileSync(join(dist, '..', 'package.json'), JSON.stringify({ name: '@akalstack/ramu' }))
      writeFileSync(join(root, 'npm-cli.js'), '')
      symlinkSync(join(root, 'npm-cli.js'), join(root, 'bin', 'npm'))
      const node = join(root, 'bin', 'node')
      expect(findNpmInstall(dist, node)).toEqual({
        name: '@akalstack/ramu',
        prefix: root,
        npmCli: join(root, 'npm-cli.js'),
      })
      if (process.getuid?.() !== 0) {
        chmodSync(join(root, 'lib', 'node_modules'), 0o555)
        expect(findNpmInstall(dist, node)).toBeNull()
        chmodSync(join(root, 'lib', 'node_modules'), 0o755)
      }
      const npx = join(root, '_npx', 'abc', 'node_modules', '@akalstack', 'ramu', 'dist')
      mkdirSync(npx, { recursive: true })
      writeFileSync(join(npx, '..', 'package.json'), JSON.stringify({ name: '@akalstack/ramu' }))
      expect(findNpmInstall(npx, node)).toBeNull()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
