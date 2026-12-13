import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runtimeSocket } from '@ramu/client-runtime'
import {
  findRunningService,
  liveOwner,
  resolveServiceSocket,
  serviceSockets,
  socketFolders,
  stopRunningService,
  type Probe,
  type RunningService,
} from '../src/background/runningService'
import type { OwnerRecord } from '../src/ramuDaemons'

const userData = '/Users/someone/Library/Application Support/Ramu'
const appTemp = '/var/folders/ab/xyz/T'
const shellTemp = '/tmp/agent-shell'
const appSocket = runtimeSocket(userData, 'darwin', appTemp)
const shellSocket = runtimeSocket(userData, 'darwin', shellTemp)
const owner = (overrides: Partial<OwnerRecord> = {}): OwnerRecord => ({
  pid: 4242,
  startedAt: 1,
  version: '1.1.0-rc.2',
  daemonPath: '/rt/old/daemon.js',
  socketPath: appSocket,
  development: false,
  ...overrides,
})

describe('finding the socket without asking the service', () => {
  it('follows the owner lock to the socket the app made in its own temp folder', () => {
    const found = resolveServiceSocket(userData, shellSocket, {
      platform: 'darwin',
      owner: () => owner(),
      folders: () => [shellTemp, appTemp],
      present: (path) => path === appSocket,
    })
    expect(found).toBe(appSocket)
  })

  it('finds a socket an older release left in another temp folder when no lock names it', () => {
    const found = resolveServiceSocket(userData, shellSocket, {
      platform: 'darwin',
      owner: () => null,
      folders: () => [shellTemp, appTemp, '/tmp'],
      present: (path) => path === appSocket,
    })
    expect(found).toBe(appSocket)
  })

  it("keeps this profile's own socket when nothing is anywhere", () => {
    const found = resolveServiceSocket(userData, shellSocket, {
      platform: 'linux',
      owner: () => null,
      folders: () => ['/tmp'],
      present: () => false,
    })
    expect(found).toBe(shellSocket)
  })

  it('uses the pipe the owner names on Windows, whose pipe names ignore the temp folder', () => {
    const pipe = runtimeSocket(userData, 'win32')
    expect(resolveServiceSocket(userData, pipe, { platform: 'win32', owner: () => null })).toBe(pipe)
    expect(
      resolveServiceSocket(userData, pipe, { platform: 'win32', owner: () => owner({ socketPath: '\\\\.\\pipe\\x' }) }),
    ).toBe('\\\\.\\pipe\\x')
  })

  it('looks in the macOS per-user temp folder and /tmp as well as its own, without trailing slashes', () => {
    expect(socketFolders('darwin', '/tmp/agent-shell/', () => `${appTemp}/`)).toEqual([shellTemp, appTemp, '/tmp'])
    expect(socketFolders('linux', '/tmp', () => appTemp)).toEqual(['/tmp'])
    expect(socketFolders('win32')).toEqual([])
  })

  it('tries the owner lock first and never the same socket twice', () => {
    expect(serviceSockets(userData, shellSocket, owner(), [shellTemp, appTemp], 'darwin')).toEqual([
      appSocket,
      shellSocket,
    ])
  })
})

describe('finding the running service', () => {
  const probes =
    (answers: Record<string, Probe>) =>
    async (path: string): Promise<Probe> =>
      answers[path] ?? { kind: 'absent' }

  it('finds one answering on a socket from another temp folder, with its version', async () => {
    const found = await findRunningService(userData, shellSocket, {
      platform: 'darwin',
      owner: () => null,
      folders: () => [shellTemp, appTemp],
      probe: probes({ [appSocket]: { kind: 'answers', pid: 9, version: '1.1.0-rc.2' } }),
    })
    expect(found).toEqual({ socketPath: appSocket, pid: 9, version: '1.1.0-rc.2', answers: true })
  })

  it('finds an older release that turns this client away, through its owner lock', async () => {
    const found = await findRunningService(userData, shellSocket, {
      platform: 'darwin',
      owner: () => owner(),
      folders: () => [shellTemp],
      probe: probes({ [appSocket]: { kind: 'refuses' } }),
    })
    expect(found).toEqual({ socketPath: appSocket, pid: 4242, version: '1.1.0-rc.2', answers: false })
  })

  it('finds nothing when no socket answers and no live lock remains', async () => {
    const found = await findRunningService(userData, shellSocket, {
      platform: 'darwin',
      owner: () => null,
      folders: () => [shellTemp, appTemp],
      probe: probes({}),
    })
    expect(found).toBeNull()
  })
})

describe('reading the owner lock', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ramu-owner-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('names the live holder, and nothing once its process is gone', () => {
    mkdirSync(join(dir, 'runtime-owner'))
    writeFileSync(join(dir, 'runtime-owner', 'pid'), '4242')
    writeFileSync(join(dir, 'runtime-owner', 'owner.json'), JSON.stringify(owner()))
    expect(liveOwner(dir, { alive: () => true, bootedAtMs: 0 })?.socketPath).toBe(appSocket)
    expect(liveOwner(dir, { alive: () => false, bootedAtMs: 0 })).toBeNull()
  })

  it('still gives the process of a holder too old to write its record', () => {
    mkdirSync(join(dir, 'runtime-owner'))
    writeFileSync(join(dir, 'runtime-owner', 'pid'), '77')
    expect(liveOwner(dir, { alive: () => true, bootedAtMs: 0 })).toMatchObject({ pid: 77, socketPath: '' })
  })
})

describe('stopping it', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ramu-stop-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const clock = () => {
    let now = 0
    return { now: () => now, sleep: async (ms: number) => void (now += ms) }
  }

  it('asks a service that answers, and waits for its process to exit', async () => {
    const asked: string[] = []
    let checks = 0
    const service: RunningService = { socketPath: appSocket, pid: 9, version: 'x', answers: true }
    const how = await stopRunningService(dir, service, 'restart', 10_000, {
      ...clock(),
      invoke: async (_path, method) => void asked.push(method),
      alive: () => ++checks < 3,
      signal: () => {
        throw new Error('not signalled')
      },
    })
    expect(how).toBe('asked')
    expect(asked).toEqual(['background.restart'])
    expect(checks).toBe(3)
  })

  it('signals the process of one that turns the request away, and records a stop as the person’s', async () => {
    const signalled: number[] = []
    const service: RunningService = { socketPath: appSocket, pid: 4242, version: '1.1.0-rc.2', answers: false }
    const how = await stopRunningService(dir, service, 'stop', 10_000, {
      ...clock(),
      invoke: async () => {
        throw new Error('refused')
      },
      alive: () => signalled.length === 0,
      signal: (pid) => void signalled.push(pid),
    })
    expect(how).toBe('signalled')
    expect(signalled).toEqual([4242])
    expect(existsSync(join(dir, 'background.stopped'))).toBe(true)
  })

  it('does not record a restart as a stop', async () => {
    let signalled = false
    await stopRunningService(dir, { socketPath: null, pid: 5, version: null, answers: false }, 'restart', 1000, {
      ...clock(),
      alive: () => !signalled,
      signal: () => void (signalled = true),
    })
    expect(existsSync(join(dir, 'background.stopped'))).toBe(false)
  })

  it('gives up with a reason while the service is still draining', async () => {
    await expect(
      stopRunningService(dir, { socketPath: appSocket, pid: 9, version: null, answers: true }, 'restart', 1000, {
        ...clock(),
        invoke: async () => undefined,
        alive: () => true,
      }),
    ).rejects.toThrow(/still stopping/)
  })

  it('waits on the socket for a service whose process is unknown', async () => {
    let probes = 0
    await stopRunningService(dir, { socketPath: appSocket, pid: null, version: null, answers: true }, 'restart', 5000, {
      ...clock(),
      invoke: async () => undefined,
      probe: async () => (++probes < 2 ? { kind: 'silent' } : { kind: 'absent' }),
    })
    expect(probes).toBe(2)
  })
})
