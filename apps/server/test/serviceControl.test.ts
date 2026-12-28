import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { stillRunning, type RunningService } from '../src/background/runningService'
import { appBundle, openServiceArgs } from '../src/cli/server'
import { dockEnvironment } from '../src/openDesktop'
import { controlService, startService, type ControlDeps } from '../src/cli/serviceControl'
import { installedUserService, launchAgent, systemdUnit } from '../src/userService'

const old: RunningService = { socketPath: '/var/folders/T/ramu.sock', pid: 4242, version: '1.1.0-rc.2', answers: false }

function harness(options: {
  running: RunningService | null
  bundled?: string | null
  /** A version some other starter (the open app) brings up on its own after this many checks. */
  comesBack?: { version: string; after: number } | null
}) {
  const lines: string[] = []
  const events: string[] = []
  let now = 0,
    up: string | null = options.running?.answers ? options.running.version : null,
    checks = 0,
    stopped = false
  const deps: ControlDeps = {
    find: async () => options.running,
    stop: async (service, action) => {
      events.push(`${action} ${service.pid}`)
      stopped = true
      up = null
    },
    start:
      options.bundled === null || options.bundled === undefined
        ? null
        : (socketPath) => {
            events.push(`start ${socketPath}`)
            up = options.bundled!
          },
    answering: async () => {
      checks++
      if (!up && stopped && options.comesBack && checks > options.comesBack.after) up = options.comesBack.version
      return up ? { version: up } : null
    },
    defaultSocket: '/var/folders/T/default.sock',
    say: (line) => lines.push(line),
    sleep: async (ms) => void (now += ms),
    now: () => now,
    notRunning: 'Ramu is not running.',
  }
  return { deps, lines, events }
}

describe('ramu restart', () => {
  it("moves an older service that refuses this command onto the app's bundled version, and says so", async () => {
    const { deps, lines, events } = harness({ running: old, bundled: '1.1.0-rc.3' })
    await controlService('restart', deps)
    expect(events).toEqual(['restart 4242', `start ${old.socketPath}`])
    expect(lines).toEqual(['restarting  1.1.0-rc.2', 'restarted  1.1.0-rc.2 -> 1.1.0-rc.3'])
  })

  it('leaves the start to the open app when it brought the service back first', async () => {
    const { deps, events, lines } = harness({
      running: old,
      bundled: '1.1.0-rc.3',
      comesBack: { version: '1.1.0-rc.3', after: 0 },
    })
    await controlService('restart', deps)
    expect(events).toEqual(['restart 4242'])
    expect(lines.at(-1)).toBe('restarted  1.1.0-rc.2 -> 1.1.0-rc.3')
  })

  it('starts the bundled service when none was running', async () => {
    const { deps, lines, events } = harness({ running: null, bundled: '1.1.0-rc.3' })
    await controlService('restart', deps)
    expect(events).toEqual(['start /var/folders/T/default.sock'])
    expect(lines).toEqual(['started  1.1.0-rc.3'])
  })

  it('reports a command installed apart from the app when nothing starts the service again', async () => {
    const { deps } = harness({ running: old })
    await expect(controlService('restart', deps, { start: 1000, comeBack: 1000 })).rejects.toThrow(/Nothing started it/)
  })

  it('reports what came back for a command installed apart from the app', async () => {
    const { deps, lines } = harness({ running: old, comesBack: { version: '1.1.0-rc.3', after: 2 } })
    await controlService('restart', deps)
    expect(lines.at(-1)).toBe('restarted  1.1.0-rc.2 -> 1.1.0-rc.3')
  })

  it('says the service is not running when there is nothing to restart or start', async () => {
    const { deps } = harness({ running: null })
    await expect(controlService('restart', deps)).rejects.toThrow('Ramu is not running.')
  })
})

describe('ramu stop', () => {
  it.skipIf(process.platform === 'win32')('counts an exited process its parent has not collected as gone', async () => {
    // The shell starts a short sleep and becomes a long one, which never collects it.
    const parent = spawn('/bin/sh', ['-c', 'sleep 0.1 & echo $!; exec sleep 10'])
    try {
      const pid = await new Promise<number>((resolve) => parent.stdout.once('data', (data) => resolve(Number(data))))
      await expect.poll(() => stillRunning(pid), { timeout: 5000 }).toBe(false)
      expect(() => process.kill(pid, 0)).not.toThrow()
      expect(stillRunning(parent.pid!)).toBe(true)
    } finally {
      parent.kill('SIGKILL')
    }
  })

  it('stops a service of any release and waits for it', async () => {
    const { deps, lines, events } = harness({ running: old, bundled: '1.1.0-rc.3' })
    await controlService('stop', deps)
    expect(events).toEqual(['stop 4242'])
    expect(lines).toEqual(['stopping', 'stopped'])
  })

  it('says the service is not running when none is', async () => {
    const { deps } = harness({ running: null, bundled: '1.1.0-rc.3' })
    await expect(controlService('stop', deps)).rejects.toThrow('Ramu is not running.')
  })
})

describe('ramu start', () => {
  const starting = (options: Parameters<typeof harness>[0]) => {
    const { deps, lines, events } = harness(options)
    return { deps: { ...deps, start: deps.start ?? (() => {}), log: '/profile/background.log' }, lines, events }
  }

  it('starts the service in the background and says which version answers', async () => {
    const { deps, lines, events } = starting({ running: null, bundled: '1.1.0-rc.3' })
    await startService(deps)
    expect(events).toEqual(['start /var/folders/T/default.sock'])
    expect(lines).toEqual(['started  1.1.0-rc.3'])
  })

  it('leaves a running service alone and succeeds', async () => {
    const { deps, lines, events } = starting({ running: { ...old, answers: true }, bundled: '1.1.0-rc.3' })
    await startService(deps)
    expect(events).toEqual([])
    expect(lines).toEqual(['already running  1.1.0-rc.2'])
  })

  it('points at restart for a running service of an older release', async () => {
    const { deps, lines, events } = starting({ running: old, bundled: '1.1.0-rc.3' })
    await startService(deps)
    expect(events).toEqual([])
    expect(lines[0]).toMatch(/^already running {2}1\.1\.0-rc\.2 {2}\(not answering this command; ramu restart/)
  })

  it('names the log when the service does not come up', async () => {
    const { deps } = starting({ running: null })
    await expect(startService(deps, 1000)).rejects.toThrow('Ramu did not start. See /profile/background.log.')
  })

  it("starts the app's service through macOS itself, so it runs in the login session", () => {
    const bundle = '/Applications/Ramu.app'
    expect(appBundle(`${bundle}/Contents/MacOS/Ramu`, `${bundle}/Contents/Resources/app/out/main/daemon.js`)).toBe(
      bundle,
    )
    // A development build runs a bare Electron on a checkout: there is no app to open.
    expect(
      appBundle('/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron', '/repo/out/daemon.js'),
    ).toBeNull()
    expect(appBundle('/opt/Ramu/ramu', '/opt/Ramu/resources/app/out/main/daemon.js')).toBeNull()
    // The executable's path is the real one while the command's may go through a link.
    const linked = (path: string) => path.replace(/^\/link\//, '/Applications/')
    expect(
      appBundle(`${bundle}/Contents/MacOS/Ramu`, '/link/Ramu.app/Contents/Resources/app/out/main/daemon.js', linked),
    ).toBe(bundle)
    expect(
      dockEnvironment(
        { HOME: '/Users/me', USER: 'me', SSH_CONNECTION: '1', ELECTRON_RUN_AS_NODE: '1', PATH: '/x' },
        '/var/T',
      ),
    ).toEqual({
      HOME: '/Users/me',
      USER: 'me',
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      TMPDIR: '/var/T',
    })
    expect(openServiceArgs(bundle, '/Users/me/Library/Application Support/Ramu')).toEqual([
      '-n',
      '-g',
      '-j',
      '-a',
      bundle,
      '--env',
      'RAMU_USER_DATA=/Users/me/Library/Application Support/Ramu',
      '--args',
      '--start-service-now',
    ])
  })

  it('uses the service ramu up installed only when it serves the same profile', () => {
    const system = (platform: NodeJS.Platform, file: string | null) => ({
      platform,
      home: '/home/me',
      env: {},
      read: () => {
        if (file === null) throw new Error('ENOENT')
        return file
      },
    })
    const plist = '/home/me/Library/LaunchAgents/app.ramu.server.plist'
    const unit = '/home/me/.config/systemd/user/ramu.service'
    expect(installedUserService(undefined, system('darwin', launchAgent('/n', '/cli', undefined)))).toEqual({
      path: plist,
    })
    expect(installedUserService('/p & "q"', system('darwin', launchAgent('/n', '/cli', '/p & "q"')))).toEqual({
      path: plist,
    })
    expect(installedUserService('/other', system('darwin', launchAgent('/n', '/cli', '/p')))).toBeNull()
    expect(installedUserService('/p', system('darwin', launchAgent('/n', '/cli', undefined)))).toBeNull()
    expect(installedUserService(undefined, system('linux', systemdUnit('/n', '/cli', undefined)))).toEqual({
      path: unit,
    })
    expect(installedUserService('/p "50%"', system('linux', systemdUnit('/n', '/cli', '/p "50%"')))).toEqual({
      path: unit,
    })
    expect(installedUserService(undefined, system('linux', systemdUnit('/n', '/cli', '/p')))).toBeNull()
    expect(installedUserService(undefined, system('linux', null))).toBeNull()
    expect(installedUserService(undefined, system('win32', ''))).toBeNull()
  })
})
