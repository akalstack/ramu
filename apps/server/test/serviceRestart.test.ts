import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  installedRuntime,
  prepareRestart,
  replacementEnv,
  restartPlan,
  retargetLaunchAgent,
  type RestartFacts,
} from '../src/background/serviceRestart'

const pinned = '/Users/me/Library/Application Support/Ramu/background-runtimes/old/Ramu.app'
const installedApp = '/Applications/Ramu.app'
const daemon = 'Contents/Resources/app.asar/out/main/daemon.js'

const facts = (overrides: Partial<RestartFacts> = {}): RestartFacts => ({
  managed: false,
  build: 'old',
  installed: null,
  self: { executable: '/usr/bin/node', execArgv: ['--enable-source-maps'], argv: ['/srv/ramu/dist/cli.js', 'serve'] },
  ...overrides,
})

describe('installedRuntime', () => {
  it('finds the installed app’s service beside the copy this service runs', () => {
    const entry = installedRuntime(
      { RAMU_DESKTOP_APP: `${installedApp}/Contents/MacOS/Ramu` },
      `${pinned}/Contents/MacOS/Ramu`,
      `${pinned}/${daemon}`,
      'darwin',
      () => true,
    )
    expect(entry).toEqual({
      executable: `${installedApp}/Contents/MacOS/Ramu`,
      daemonPath: `${installedApp}/${daemon}`,
    })
  })

  it('finds none for an AppImage, Windows, a server outside an app, or an app that is gone', () => {
    expect(
      installedRuntime(
        { RAMU_DESKTOP_APP: '/home/me/Ramu.AppImage' },
        '/tmp/.mount/ramu',
        '/tmp/.mount/ramu/d.js',
        'linux',
        () => true,
      ),
    ).toBeNull()
    expect(
      installedRuntime(
        { RAMU_DESKTOP_APP: 'C:\\Ramu\\Ramu.exe' },
        'C:\\x\\Ramu.exe',
        'C:\\x\\d.js',
        'win32',
        () => true,
      ),
    ).toBeNull()
    expect(installedRuntime({}, '/usr/bin/node', '/srv/ramu/dist/cli.js', 'darwin', () => true)).toBeNull()
    expect(
      installedRuntime(
        { RAMU_DESKTOP_APP: `${installedApp}/Contents/MacOS/Ramu` },
        `${pinned}/Contents/MacOS/Ramu`,
        `${pinned}/${daemon}`,
        'darwin',
        () => false,
      ),
    ).toBeNull()
  })
})

describe('restartPlan', () => {
  const installed = {
    executable: `${installedApp}/Contents/MacOS/Ramu`,
    daemonPath: `${installedApp}/${daemon}`,
    build: 'new',
    version: '2.0.0-alpha.8',
  }

  it('starts the newer installed app even under a service manager, whose definition names the old copy', () => {
    for (const managed of [false, true])
      expect(restartPlan(facts({ managed, installed }))).toEqual({
        kind: 'respawn',
        entry: { executable: installed.executable, daemonPath: installed.daemonPath },
        nodeArgs: [],
        args: [],
        version: '2.0.0-alpha.8',
      })
  })

  it('leaves a current service to its service manager', () => {
    expect(restartPlan(facts({ managed: true, installed: { ...installed, build: 'old' } }))).toEqual({
      kind: 'manager',
    })
  })

  it('starts a copy of itself, with the same flags and arguments, when nothing else would bring it back', () => {
    expect(restartPlan(facts())).toEqual({
      kind: 'respawn',
      entry: { executable: '/usr/bin/node', daemonPath: '/srv/ramu/dist/cli.js' },
      nodeArgs: ['--enable-source-maps'],
      args: ['serve'],
    })
    expect(restartPlan(facts({ self: { executable: '/usr/bin/node', execArgv: [], argv: [] } }))).toBeNull()
  })
})

it('a replacement is not marked as started by launchd or systemd, and names its release', () => {
  const env = replacementEnv(
    { XPC_SERVICE_NAME: 'app.ramu.background.abc', INVOCATION_ID: 'x', RAMU_SUPERVISOR: '1', RAMU_USER_DATA: '/d' },
    '2.0.0-alpha.8',
  )
  expect(env).toEqual({ RAMU_USER_DATA: '/d', RAMU_APP_VERSION: '2.0.0-alpha.8' })
})

it('points a LaunchAgent at the new copy so the next login starts it, and leaves a job naming other paths alone', () => {
  const from = { executable: `${pinned}/Contents/MacOS/Ramu`, daemonPath: `${pinned}/${daemon}` }
  const to = {
    executable: '/data/background-runtimes/new/Ramu.app/Contents/MacOS/Ramu',
    daemonPath: `/data/new/${daemon}`,
  }
  const plist = `<array><string>${from.executable}</string><string>${from.daemonPath}</string></array><dict><key>RAMU_APP_VERSION</key><string>2.0.0-alpha.7</string></dict>`
  expect(retargetLaunchAgent(plist, from, to, '2.0.0-alpha.8')).toBe(
    `<array><string>${to.executable}</string><string>${to.daemonPath}</string></array><dict><key>RAMU_APP_VERSION</key><string>2.0.0-alpha.8</string></dict>`,
  )
  const other = '<array><string>/opt/other</string></array><key>RAMU_APP_VERSION</key><string>1</string>'
  expect(retargetLaunchAgent(other, from, to, '2.0.0-alpha.8')).toBe(other)
})

describe('prepareRestart', () => {
  it('exits with the restart code under a service manager', async () => {
    const prepared = await prepareRestart(
      {
        userData: '/nowhere',
        env: {},
        facts: () => facts({ managed: true }),
        current: { executable: '/usr/bin/node', daemonPath: '/srv/cli.js' },
        home: '/nowhere',
        platform: 'linux',
      },
      75,
    )
    expect(prepared).toEqual({ exitCode: 75 })
  })

  it('refuses when nothing would bring the service back', async () => {
    await expect(
      prepareRestart(
        {
          userData: '/nowhere',
          env: {},
          facts: () => facts({ self: { executable: 'node', execArgv: [], argv: [] } }),
          current: { executable: 'node', daemonPath: '' },
          home: '/nowhere',
          platform: 'linux',
        },
        75,
      ),
    ).rejects.toThrow('would not start again on its own')
  })

  it('exits as finished and starts the replacement only as it exits', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ramu-restart-'))
    try {
      const script = join(root, 'replacement.mjs'),
        marker = join(root, 'started')
      writeFileSync(
        script,
        `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(' '))\n`,
      )
      mkdirSync(join(root, 'data'))
      const prepared = await prepareRestart(
        {
          userData: join(root, 'data'),
          env: { PATH: process.env.PATH },
          facts: () => facts({ self: { executable: process.execPath, execArgv: [], argv: [script, 'serve'] } }),
          current: { executable: process.execPath, daemonPath: script },
          home: root,
          platform: 'linux',
        },
        75,
      )
      expect(prepared.exitCode).toBe(0)
      expect(() => readFileSync(marker)).toThrow()
      prepared.beforeExit?.()
      for (let i = 0; i < 100; i++) {
        try {
          if (readFileSync(marker, 'utf8') === 'serve') break
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(readFileSync(marker, 'utf8')).toBe('serve')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
