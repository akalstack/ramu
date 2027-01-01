import { describe, expect, it } from 'vitest'
import type { ProcessRoot } from '@ramu/shared/resources'
import { ServerService, sharedRead } from '../src/background/servers'

const command: ProcessRoot = { pid: 20, taskId: 't1', item: { kind: 'command', id: 'c1', name: 'npm run dev' } }

function service(roots: () => ProcessRoot[]) {
  return new ServerService(roots, {
    listening: async () => [
      { pid: 21, port: 5173, process: 'node', host: '127.0.0.1' },
      { pid: 77, port: 5037, process: 'adb', host: '127.0.0.1' },
    ],
    processes: async () => [
      { pid: 20, ppid: 1, rssBytes: 0, cpu: 0 },
      { pid: 21, ppid: 20, rssBytes: 0, cpu: 0 },
      { pid: 77, ppid: 1, rssBytes: 0, cpu: 0 },
    ],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async ({ port }) => port === 5173,
    daemons: async () => [],
    cpuTimes: async () => [],
    leftovers: async () => [],
    sampleMs: 0,
  })
}

it('lists a thread’s servers with whether they serve pages, and ignores servers nobody in Ramu started', async () => {
  const servers = await service(() => [command]).list('t1')
  expect(servers).toEqual([
    {
      taskId: 't1',
      port: 5173,
      pid: 21,
      host: '127.0.0.1',
      process: 'node',
      owner: command.item,
      orphaned: false,
      web: true,
      name: 'npm run dev',
    },
  ])
  expect(await service(() => [command]).list('other')).toEqual([])
})

it('names a server by its page title, else the package script that started it, else its program', async () => {
  const root: ProcessRoot = { pid: 20, taskId: 't1', item: { kind: 'command', id: 'c1', name: 'cd web && pnpm dev' } }
  const sockets = [
    { pid: 21, port: 5173, process: 'node', host: '127.0.0.1' as const },
    { pid: 22, port: 6006, process: 'node', host: '127.0.0.1' as const },
    { pid: 23, port: 8213, process: 'node', host: '127.0.0.1' as const },
  ]
  let titles = 0
  let reads = 0
  const servers = new ServerService(() => [root], {
    listening: async () => sockets,
    processes: async () => [
      { pid: 20, ppid: 1, rssBytes: 0, cpu: 0 },
      ...sockets.map(({ pid }) => ({ pid, ppid: 20, rssBytes: 0, cpu: 0 })),
    ],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async ({ port }) => port !== 8213,
    commands: async (pids) => {
      reads += pids.length
      return new Map([
        [21, { argv: ['node', '/w/node_modules/vite/bin/vite.js'], environment: '' }],
        [
          22,
          {
            argv: ['node', '/w/node_modules/.bin/storybook', 'dev'],
            environment: 'npm_package_name=@acme/ui npm_lifecycle_event=storybook',
          },
        ],
        [23, { argv: ['/usr/bin/node', 'shot.mjs'], environment: '' }],
      ])
    },
    pageTitle: async ({ port }) => {
      titles++
      return port === 5173 ? 'Acme dashboard' : null
    },
    daemons: async () => [],
    cpuTimes: async () => [],
    leftovers: async () => [],
    sampleMs: 0,
  })
  const names = (await servers.list('t1')).map((server) => server.name)
  expect(names).toEqual(['Acme dashboard', 'ui · storybook', 'node shot.mjs'])
  // A second look reads neither command lines nor a title it already has.
  await new Promise((resolve) => setTimeout(resolve, 1600))
  await servers.list('t1')
  expect(reads).toBe(3)
  expect(titles).toBe(2)
})

it('tells a build’s own processes from the servers it starts, by what they are and what they run under', async () => {
  const build: ProcessRoot = { pid: 20, taskId: 't1', item: { kind: 'command', id: 'c1', name: './gradlew build' } }
  const agent: ProcessRoot = { pid: 10, taskId: 't1', item: { kind: 'agent', id: 's1', name: 'Agent' } }
  const row = (pid: number, ppid: number) => ({ pid, ppid, rssBytes: 0, cpu: 0 })
  const socket = (pid: number, port: number, process = 'java') => ({ pid, port, process, host: '127.0.0.1' as const })
  const gradle = 'org.gradle.launcher.daemon.bootstrap.GradleDaemon'
  const argv = (...words: string[]) => ({ argv: words, environment: '' })
  const servers = new ServerService(() => [build, agent], {
    listening: async () => [
      socket(21, 51001),
      socket(21, 51002),
      socket(22, 51003, 'node'),
      socket(23, 51004, 'helper'),
      socket(24, 8081, 'node'),
      socket(12, 5173, 'node'),
    ],
    processes: async () => [
      row(20, 1),
      row(21, 20),
      row(22, 21),
      row(23, 20),
      row(24, 20),
      row(10, 1),
      row(11, 10),
      row(12, 11),
    ],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async ({ port }) => port === 8081 || port === 5173,
    commands: async () =>
      new Map([
        [21, argv('java', '-cp', 'gradle.jar', gradle)],
        [22, argv('node', 'compile.js')],
        [23, argv('/opt/helper')],
        [24, argv('node', 'metro.js')],
        // A shell that names a build tool in its line runs a development server.
        [11, argv('/bin/zsh', '-c', `pkill -f ${gradle}; vite`)],
        [12, argv('node', '/w/node_modules/vite/bin/vite.js')],
        // An agent's own arguments are never read as what its servers are.
        [10, argv('claude', gradle)],
      ]),
    daemons: async () => [],
    cpuTimes: async () => [],
    leftovers: async () => [],
    sampleMs: 0,
  })
  const listed = await servers.list('t1')
  expect(listed.map((server) => [server.port, server.daemon ?? null, server.web])).toEqual([
    [5173, null, true],
    [8081, null, true],
    [51001, 'Gradle daemon', false],
    [51002, 'Gradle daemon', false],
    [51003, 'Gradle daemon', false],
    [51004, 'Build tool', false],
  ])
})

it('refuses to stop a process that is not one of the thread’s servers', async () => {
  const servers = service(() => [command])
  await expect(servers.stop('t1', 77, 5037)).rejects.toThrow('not one this thread started')
  await expect(servers.stop('t2', 21, 5173)).rejects.toThrow('not one this thread started')
})

it('stops only idle build daemons, listening or not, and leaves one in the middle of a build for the next look', async () => {
  const { spawn } = await import('node:child_process')
  // Real processes, so stopping them is real: a Gradle daemon on a port, an Nx daemon on a local socket, and a Kotlin
  // daemon that is compiling.
  const gradle = spawn('sleep', ['30'])
  const nx = spawn('sleep', ['30'])
  const kotlin = spawn('sleep', ['30'])
  const devServer = spawn('sleep', ['30'])
  const agent: ProcessRoot = { pid: 10, taskId: 't1', item: { kind: 'agent', id: 's1', name: 'Agent' } }
  let compiled = 0
  const servers = new ServerService(() => [agent], {
    listening: async () =>
      [gradle, devServer]
        .filter((child) => child.exitCode === null && child.signalCode === null)
        .map((child) => ({
          pid: child.pid!,
          port: child === gradle ? 17038 : 3000,
          process: child === gradle ? 'java' : 'node',
          host: '127.0.0.1' as const,
        })),
    processes: async () => [{ pid: 10, ppid: 1, rssBytes: 0, cpu: 0 }],
    detached: async (pids) => ({
      owners: new Map(pids.map((pid) => [pid, 's1'])),
      daemons: new Map([[gradle.pid!, 'Gradle daemon']]),
    }),
    answersHttp: async () => true,
    daemons: async () => [
      { pid: gradle.pid!, daemon: 'Gradle daemon', owner: 's1' },
      { pid: nx.pid!, daemon: 'Nx daemon', owner: 's1' },
      { pid: kotlin.pid!, daemon: 'Kotlin daemon', owner: 's1' },
      // Another thread's, which this one never touches.
      { pid: process.pid, daemon: 'Gradle daemon', owner: 'other' },
    ],
    // The Kotlin daemon keeps compiling while it is watched.
    cpuTimes: async () => [
      { pid: gradle.pid!, ppid: 1, cpu: 5 },
      { pid: nx.pid!, ppid: 1, cpu: 1 },
      { pid: kotlin.pid!, ppid: 1, cpu: 40 + ++compiled * 3 },
    ],
    leftovers: async () => [],
    sampleMs: 10,
  })
  const listed = await servers.list('t1')
  expect(listed.find((server) => server.pid === gradle.pid)).toMatchObject({ daemon: 'Gradle daemon', web: false })
  // While a command of the thread runs they may be what it waits for, however quiet.
  servers.commandRuns = (taskId) => taskId === 't1'
  expect(await servers.stopDaemons('t1')).toEqual({ stopped: 0, busy: 3 })
  servers.commandRuns = () => false
  expect(await servers.stopDaemons('t1')).toEqual({ stopped: 2, busy: 1 })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect([gradle.signalCode, nx.signalCode]).toEqual(['SIGTERM', 'SIGTERM'])
  expect(kotlin.signalCode).toBeNull()
  // The dev server may be open in a browser: only marking the thread done stops it, with the busy daemon.
  expect(devServer.signalCode).toBeNull()
  await servers.release('t1')
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect([devServer.signalCode, kotlin.signalCode]).toEqual(['SIGTERM', 'SIGTERM'])
})

/** A process that `ps` shows as a Gradle daemon this session's work started, which runs `child` as its own. */
async function gradleDaemon(owner: string, child: string) {
  const { spawn } = await import('node:child_process')
  const run = `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' })
process.on('exit', () => c.kill('SIGKILL'))
process.on('SIGTERM', () => process.exit(143))
console.log('ready')
setInterval(() => {}, 1000)`
  const daemon = spawn(process.execPath, ['-e', run, 'org.gradle.launcher.daemon.bootstrap.GradleDaemon'], {
    env: { ...process.env, RAMU_OWNER: owner },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((resolve) => daemon.stdout.once('data', resolve))
  return daemon
}

it.skipIf(process.platform === 'win32')(
  'leaves a Gradle daemon that only waits for the compilers it started, and stops one whose child does nothing',
  async () => {
    const owner = (id: string): ProcessRoot => ({
      pid: 2 ** 30,
      taskId: `thread-${id}`,
      item: { kind: 'agent', id, name: 'Agent' },
    })
    const ids = [`compiling-${process.pid}`, `resting-${process.pid}`]
    const [compiling, resting] = await Promise.all([
      gradleDaemon(ids[0]!, 'for (;;);'),
      gradleDaemon(ids[1]!, 'setInterval(() => {}, 60_000)'),
    ])
    try {
      // What the host itself reads, so this is about real processes and not about what a stand-in says of them.
      const servers = new ServerService(() => ids.map(owner))
      expect(await Promise.all(ids.map((id) => servers.stopDaemons(`thread-${id}`)))).toEqual([
        { stopped: 0, busy: 1 },
        { stopped: 1, busy: 0 },
      ])
      expect([compiling.exitCode, resting.exitCode]).toEqual([null, 143])
    } finally {
      for (const daemon of [compiling, resting]) daemon.kill('SIGTERM')
    }
  },
  20_000,
)

it('leaves the quiet worker of a daemon that builds, and a daemon whose compilers come and go between two looks', async () => {
  const root: ProcessRoot = { pid: 2 ** 30, taskId: 't1', item: { kind: 'agent', id: 's1', name: 'Agent' } }
  let looks = 0
  // No process has these ids, so stopping one would do nothing here; what is asked about is the count.
  const [gradle, worker, other] = [2 ** 30 + 1, 2 ** 30 + 2, 2 ** 30 + 3]
  const servers = new ServerService(() => [root], {
    listening: async () => [],
    processes: async () => [],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: async () => [gradle, worker, other].map((pid) => ({ pid, daemon: 'Gradle daemon', owner: 's1' })),
    cpuTimes: async () => [
      { pid: gradle, ppid: 1, cpu: 9 },
      { pid: worker, ppid: gradle, cpu: 4 },
      { pid: other, ppid: 1, cpu: 7 },
      { pid: 2 ** 30 + 10 + ++looks, ppid: gradle, cpu: 0 },
    ],
    leftovers: async () => [],
    sampleMs: 0,
  })
  expect(await servers.stopDaemons('t1')).toEqual({ stopped: 1, busy: 2 })
})

describe('answersHttp', () => {
  const listen = async (status: number) => {
    const { createServer } = await import('node:http')
    const server = createServer((_req, res) => res.writeHead(status).end())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    return { port, close: () => new Promise((resolve) => server.close(resolve)) }
  }

  it('counts a page, and a dev server that answers 404 at its root', async () => {
    const { answersHttp } = await import('../src/background/servers')
    for (const status of [200, 302, 404]) {
      const server = await listen(status)
      expect(await answersHttp({ port: server.port, host: '127.0.0.1' })).toBe(true)
      await server.close()
    }
  })

  it('does not count a listener that asks for a credential or another protocol, or nothing listening', async () => {
    const { answersHttp } = await import('../src/background/servers')
    for (const status of [401, 403, 426]) {
      const server = await listen(status)
      expect(await answersHttp({ port: server.port, host: '127.0.0.1' })).toBe(false)
      await server.close()
    }
    const gone = await listen(200)
    await gone.close()
    expect(await answersHttp({ port: gone.port, host: '127.0.0.1' })).toBe(false)
  })
})

it('gives an agent’s builds a ten-minute daemon idle timeout, keeping the person’s Gradle options and their own timeout', async () => {
  const { daemonTimeouts, ownedEnvironment } = await import('../src/agent/processOwners')
  expect(daemonTimeouts({})).toEqual({ GRADLE_OPTS: '-Dorg.gradle.daemon.idletimeout=600000' })
  expect(daemonTimeouts({ GRADLE_OPTS: '-Xmx2g' })).toEqual({
    GRADLE_OPTS: '-Xmx2g -Dorg.gradle.daemon.idletimeout=600000',
  })
  expect(daemonTimeouts({ GRADLE_OPTS: '-Dorg.gradle.daemon.idletimeout=60000' })).toEqual({})
  // Only an agent's own environment: one with no session is Ramu's, and stays as it was.
  expect(ownedEnvironment({ PATH: '/bin' }, 's1')).toMatchObject({ RAMU_OWNER: 's1', GRADLE_OPTS: expect.any(String) })
  expect(ownedEnvironment({ PATH: '/bin' }, undefined)).toEqual({ PATH: '/bin' })
})

it('when a thread is finished, stops the orphaned processes its work left, and nothing of anyone else’s', async () => {
  const { spawn } = await import('node:child_process')
  const leftover = spawn('sleep', ['30'])
  const others = spawn('sleep', ['30'])
  const terminal: ProcessRoot = { pid: 30, taskId: 't1', item: { kind: 'command', id: 'term-1', name: 'zsh' } }
  const servers = new ServerService(() => [terminal], {
    listening: async () => [],
    processes: async () => [],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: async () => [],
    cpuTimes: async () => [],
    // A screenshot run's service left from the thread's terminal, and another thread's.
    leftovers: async () => [
      { pid: leftover.pid!, owner: 'term-1' },
      { pid: others.pid!, owner: 'term-9' },
      { pid: process.pid, owner: 'term-1' },
    ],
    sampleMs: 0,
  })
  expect(await servers.release('t1')).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(leftover.signalCode).toBe('SIGTERM')
  expect(others.signalCode).toBeNull()
  others.kill()
})

it('lists what threads left running, closes a thread’s apps and browsers when its turn ends, and keeps its other jobs', async () => {
  const { spawn } = await import('node:child_process')
  const children = [1, 2, 3, 4, 5].map(() => spawn('sleep', ['30']))
  const [app, browser, job, gone, others] = children
  const servers = new ServerService(() => [], {
    listening: async () => [],
    processes: async () => [],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: async () => [],
    cpuTimes: async () => [],
    leftovers: async () => all().filter((entry) => !children.find((child) => child.pid === entry.pid)?.signalCode),
    sampleMs: 0,
  })
  const all = () => [
    // A built app's service a screenshot script left, with its environment after the command as ps prints it.
    {
      pid: app!.pid!,
      owner: 's1',
      command:
        '/w/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /w/apps/desktop/out/main/daemon.js RAMU_OWNER=s1',
    },
    {
      pid: browser!.pid!,
      owner: 's1',
      command:
        '/Users/x/Library/Caches/ms-playwright/chromium-1/chrome-mac/Chromium.app/Contents/MacOS/Chromium --headless',
    },
    // A job that is not an app, whose environment happens to name a browser.
    { pid: job!.pid!, owner: 's1', command: 'node watch.mjs CHROME_PATH=/Applications/Chromium.app RAMU_OWNER=s1' },
    // Its thread's session is gone: still listed, under no thread.
    { pid: gone!.pid!, owner: 'deleted', command: '/w/node_modules/.bin/electron . RAMU_OWNER=deleted' },
    { pid: others!.pid!, owner: 's2', command: '/w/node_modules/.bin/electron .' },
    { pid: process.pid, owner: 's1', command: 'node' },
  ]
  // After a restart the service remembers no process roots; the host's own records name each session's thread.
  servers.taskOf = (owner) => ({ s1: 't1', s2: 't2' })[owner] ?? null
  expect(await servers.leftovers()).toEqual([
    { pid: app!.pid, taskId: 't1', name: 'Ramu app service', app: true },
    { pid: browser!.pid, taskId: 't1', name: 'Browser', app: true },
    { pid: job!.pid, taskId: 't1', name: 'node', app: false },
    { pid: gone!.pid, taskId: null, name: 'Electron app', app: true },
    { pid: others!.pid, taskId: 't2', name: 'Electron app', app: true },
  ])
  expect(await servers.closeApps('t1')).toBe(2)
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect([app!.signalCode, browser!.signalCode]).toEqual(['SIGTERM', 'SIGTERM'])
  expect([job!.signalCode, gone!.signalCode, others!.signalCode]).toEqual([null, null, null])
  // Stop in the panel ends the one named, and refuses a process that is not a leftover.
  await servers.stopLeftover(gone!.pid!)
  await expect(servers.stopLeftover(process.pid)).rejects.toThrow('not one a thread left running')
  // Marking the thread done ends its remaining job too, found through the host's records.
  expect(await servers.release('t1')).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect([gone!.signalCode, job!.signalCode, others!.signalCode]).toEqual(['SIGTERM', 'SIGTERM', null])
  others!.kill()
})

it('lists a thread’s containers with their memory and each leftover’s, stops one, and stops them all when it is done', async () => {
  const stopped: string[] = []
  const running = new Set(['a'.repeat(64), 'c'.repeat(64)])
  const servers = new ServerService(() => [], {
    listening: async () => [],
    processes: async () => [
      { pid: 500, ppid: 1, rssBytes: 100, cpu: 0 },
      { pid: 501, ppid: 500, rssBytes: 50, cpu: 0 },
    ],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: async () => [],
    cpuTimes: async () => [],
    leftovers: async () => [{ pid: 500, owner: 's9', command: '/sdk/emulator/qemu/qemu-system-aarch64 -avd P' }],
    containers: async () =>
      [
        {
          Id: 'a'.repeat(64),
          Name: '/db',
          Mounts: [{ Type: 'bind', Source: '/wt/t1/data' }],
        },
        { Id: 'c'.repeat(64), Name: '/mine', Mounts: [{ Type: 'bind', Source: '/Users/me' }] },
      ].filter((container) => running.has(container.Id)),
    containerMemory: async (ids) => new Map(ids.map((id) => [id, 2048])),
    stopContainer: async (id) => {
      stopped.push(id)
      running.delete(id)
    },
    sampleMs: 0,
  })
  servers.worktrees = () => [{ taskId: 't1', path: '/wt/t1' }]
  servers.taskOf = () => 't9'
  const listed = await servers.leftovers()
  expect(listed).toEqual([
    { pid: 500, taskId: 't9', name: 'Android emulator', app: false, rssBytes: 150 },
    { pid: 0, taskId: 't1', name: 'Container', detail: 'db', app: false, container: 'a'.repeat(64), rssBytes: 2048 },
  ])
  // The person's own container is never offered, nor stopped.
  await expect(servers.stopLeftover(0, 'c'.repeat(64))).rejects.toThrow()
  await expect(servers.stopLeftover(0)).rejects.toThrow()
  await servers.release('t1')
  expect(stopped).toEqual(['a'.repeat(64)])
})

it('lists the host’s processes a few times however many threads finish at once', async () => {
  let lists = 0
  const listed = async () => {
    lists++
    await new Promise((resolve) => setTimeout(resolve, 5))
    return []
  }
  const servers = new ServerService(() => [], {
    listening: async () => [],
    processes: async () => [],
    detached: async () => ({ owners: new Map(), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: listed,
    cpuTimes: async () => [],
    leftovers: listed,
    sampleMs: 0,
  })
  await Promise.all(Array.from({ length: 20 }, (_, at) => servers.release(`t${at}`)))
  expect(lists).toBeLessThanOrEqual(4)
})

it('shares a read only with those who asked before it began, and goes on after one failed', async () => {
  let world = 1
  const waiting: (() => void)[] = []
  const read = sharedRead(async () => {
    const seen = world
    await new Promise<void>((resolve) => waiting.push(resolve))
    if (seen === 1) throw new Error('unreadable')
    return seen
  })
  const step = () => new Promise((resolve) => setImmediate(resolve))
  const first = read()
  first.catch(() => {})
  world = 2
  const later = [read(), read()]
  expect(waiting).toHaveLength(1)
  waiting[0]!()
  await expect(first).rejects.toThrow('unreadable')
  await step()
  expect(waiting).toHaveLength(2)
  waiting[1]!()
  expect(await Promise.all(later)).toEqual([2, 2])
  const after = read()
  expect(waiting).toHaveLength(3)
  waiting[2]!()
  expect(await after).toBe(2)
})
