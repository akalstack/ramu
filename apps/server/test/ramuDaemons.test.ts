import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  describeOwner,
  describePortHolder,
  developmentCheckout,
  environmentValue,
  ownerOf,
  programName,
  ramuDaemonOf,
  readOwnerRecord,
  staleReason,
  stopStaleDaemons,
  type RamuDaemon,
} from '../src/ramuDaemons'

const profile = '/Users/me/Library/Application Support/Ramu'
const version = () => '2.0.0-alpha.1'

/** A checkout on disk, so a development build is recognised by what really sits beside it. */
function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), 'ramu-checkout-'))
  writeFileSync(join(root, 'pnpm-workspace.yaml'), '')
  mkdirSync(join(root, 'apps/server'), { recursive: true })
  writeFileSync(join(root, 'apps/server/package.json'), '{}')
  mkdirSync(join(root, 'apps/desktop/out/main'), { recursive: true })
  return root
}

// As macOS `ps -Eww` prints them: the command, then the environment, all separated by spaces.
const installed = `${profile}/background-runtimes/c66/Ramu.app/Contents/MacOS/Ramu ${profile}/background-runtimes/c66/Ramu.app/Contents/Resources/app/out/main/daemon.js USER=me ELECTRON_RUN_AS_NODE=1 RAMU_APP_VERSION=2.0.0-alpha.6 RAMU_USER_DATA=${profile} RAMU_SOCKET=/tmp/ramu-501-a.sock`
const development = (root: string, env = '') =>
  `${root}/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ${root}/apps/desktop/out/main/daemon.js RAMU_SUPERVISOR=1 RAMU_USER_DATA=${profile} RAMU_SOCKET=/tmp/own.sock${env}`

describe('ramuDaemonOf', () => {
  it('reads the installed runtime: its daemon path, profile and version, with spaces in its paths', () => {
    expect(ramuDaemonOf(74803, 1, installed, version)).toEqual({
      pid: 74803,
      ppid: 1,
      daemonPath: `${profile}/background-runtimes/c66/Ramu.app/Contents/Resources/app/out/main/daemon.js`,
      userData: profile,
      version: '2.0.0-alpha.6',
      checkout: null,
      e2e: false,
      supervised: false,
    })
  })

  it('knows a development copy by its checkout, and a test run by RAMU_E2E_HEADLESS', () => {
    const root = checkout()
    const daemon = ramuDaemonOf(20689, 1, development(root, ' RAMU_E2E_HEADLESS=1 RAMU_FAKE_AGENT=1'), version)
    expect(daemon).toMatchObject({ checkout: root, e2e: true, version: '2.0.0-alpha.1', userData: profile })
  })

  it('reads a Linux command line and environment, separated by NUL', () => {
    const text = `/usr/lib/ramu/ramu\0/usr/lib/ramu/resources/app/out/main/daemon.js\0\0HOME=/home/me\0RAMU_USER_DATA=/home/me/.config/Ramu\0RAMU_APP_VERSION=2.0.0\0`
    expect(ramuDaemonOf(5, 1, text, version)).toMatchObject({
      daemonPath: '/usr/lib/ramu/resources/app/out/main/daemon.js',
      userData: '/home/me/.config/Ramu',
      version: '2.0.0',
    })
  })

  it('ignores another program’s daemon.js running under Ramu’s executable', () => {
    const simlock = `${profile}/background-runtimes/c66/Ramu.app/Contents/MacOS/Ramu /Users/me/.ramu/tools/simlock/node_modules/agent-device/dist/src/internal/daemon.js RAMU_USER_DATA=${profile}`
    expect(ramuDaemonOf(1117, 1083, simlock, version)).toBeNull()
  })
})

it('reads one environment variable whose value holds spaces', () => {
  expect(environmentValue(installed, 'RAMU_USER_DATA')).toBe(profile)
  expect(environmentValue(installed, 'RAMU_OWNER')).toBeNull()
})

it('finds the checkout a development build runs from, and nothing for an installed app', () => {
  const root = checkout()
  expect(developmentCheckout(join(root, 'apps/desktop/out/main/daemon.js'))).toBe(root)
  expect(developmentCheckout('/Applications/Ramu.app/Contents/Resources/app/out/main/daemon.js')).toBeNull()
})

describe('staleReason', () => {
  const current = { version: '2.0.0-alpha.6' }
  const daemon = { version: '2.0.0-alpha.6', checkout: null, e2e: false, ppid: 1, supervised: false }

  it('stops an older version, a test run, and a development copy whose app is gone', () => {
    expect(staleReason({ ...daemon, version: '2.0.0-alpha.1' }, current)).toBe('older')
    expect(staleReason({ ...daemon, e2e: true }, current)).toBe('test')
    expect(staleReason({ ...daemon, checkout: '/src/ramu' }, current)).toBe('development')
  })

  it('leaves the same version, a newer one, and a development copy its app still runs', () => {
    expect(staleReason(daemon, current)).toBeNull()
    expect(staleReason({ ...daemon, version: '2.0.0-beta.1' }, current)).toBeNull()
    expect(staleReason({ ...daemon, checkout: '/src/ramu', ppid: 4242 }, current)).toBeNull()
    // The login service's standby copy, waiting for this one to go.
    expect(staleReason({ ...daemon, version: '2.0.0-alpha.1', supervised: true }, current)).toBeNull()
    // A development copy the login service started is still stopped: it does not belong on this profile.
    expect(staleReason({ ...daemon, checkout: '/src/ramu', supervised: true }, current)).toBe('development')
  })
})

it('stops only stale services on this profile, never itself or another profile’s', async () => {
  const base: RamuDaemon = {
    pid: 0,
    ppid: 1,
    daemonPath: '/x/out/main/daemon.js',
    userData: profile,
    version: '2.0.0-alpha.6',
    checkout: null,
    e2e: false,
    supervised: false,
  }
  const stopped: number[] = []
  const result = await stopStaleDaemons(
    { version: '2.0.0-alpha.6', userData: profile, pid: 10 },
    {
      list: async () => [
        { ...base, pid: 10, version: '2.0.0-alpha.1' },
        { ...base, pid: 11, checkout: '/src/ramu' },
        { ...base, pid: 12, version: '2.0.0-alpha.1', userData: '/tmp/ramu-shots-1/profile' },
        { ...base, pid: 13 },
        { ...base, pid: 14, userData: `${profile}/`, version: '2.0.0-alpha.5' },
      ],
      stop: async (pid) => void stopped.push(pid),
    },
  )
  expect(stopped).toEqual([11, 14])
  expect(result.map((entry) => entry.reason)).toEqual(['development', 'older'])
})

describe('describePortHolder', () => {
  const current = { version: '2.0.0-alpha.6', userData: profile }

  it('names a development copy on this profile and lets Settings stop it', () => {
    const root = checkout()
    expect(describePortHolder(20689, { ppid: 1, text: development(root) }, current, version)).toEqual({
      pid: 20689,
      name: 'Ramu',
      ramu: { version: '2.0.0-alpha.1', path: root, development: true, olderVersion: true, sameProfile: true },
      stoppable: true,
    })
  })

  it('does not offer to stop a current Ramu on another profile, or another program', () => {
    const other = installed.replace(`RAMU_USER_DATA=${profile}`, 'RAMU_USER_DATA=/tmp/other')
    expect(describePortHolder(9, { ppid: 300, text: other }, current, version)).toMatchObject({
      ramu: { sameProfile: false, olderVersion: false },
      stoppable: false,
    })
    expect(
      describePortHolder(8, { ppid: 1, text: '/Applications/Docker.app/Contents/MacOS/com.docker.backend' }, current),
    ).toEqual({ pid: 8, name: 'Docker', ramu: null, stoppable: false })
    expect(describePortHolder(7, null, current)).toEqual({ pid: 7, name: '', ramu: null, stoppable: false })
  })
})

it('names a program by its app bundle or its executable', () => {
  expect(programName('/Applications/Docker.app/Contents/MacOS/com.docker.backend run')).toBe('Docker')
  expect(programName('/usr/local/bin/python3 -m http.server 7788')).toBe('python3')
})

describe('owner record', () => {
  it('names the holder from its lock record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-owner-'))
    const record = {
      pid: process.pid,
      startedAt: 1,
      version: '2.0.0-alpha.1',
      daemonPath: '/src/ramu/apps/desktop/out/main/daemon.js',
      socketPath: '/tmp/own.sock',
      development: true,
    }
    writeFileSync(join(dir, 'owner.json'), JSON.stringify(record))
    expect(readOwnerRecord(dir)).toEqual(record)
    expect(await ownerOf(dir, process.pid)).toEqual(record)
    expect(describeOwner(record, process.pid)).toBe(
      `pid ${process.pid}, a development copy (2.0.0-alpha.1), from /src/ramu/apps/desktop/out/main/daemon.js`,
    )
  })

  it('falls back to the pid alone for a record that belongs to another process or is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-owner-'))
    expect(readOwnerRecord(dir)).toBeNull()
    expect(describeOwner(null, 42)).toBe('pid 42')
  })
})
