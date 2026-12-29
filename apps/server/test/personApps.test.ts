import { spawn, type ChildProcess } from 'node:child_process'
import { afterEach, expect, it } from 'vitest'
import type { ProcessRoot } from '@ramu/shared/resources'
import { parseRestarted } from '@ramu/shared/servers'
import { personApps, type ReadProcess } from '../src/background/personApps'
import { ServerService } from '../src/background/servers'

const children: ChildProcess[] = []
afterEach(() => children.splice(0).forEach((child) => child.kill('SIGKILL')))
/** A harmless process under another name, as `ps` shows it. */
const standIn = (argv0: string) => {
  const child = spawn('sleep', ['30'], { argv0, env: { ...process.env, RAMU_OWNER: 's1' } })
  children.push(child)
  return child
}
const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null

it('follows a process up to the app that started it, and no further than what Ramu started', async () => {
  const table: Record<number, Partial<ReadProcess>> = {
    10: { ppid: 1, command: '/Applications/Ramu.app/Contents/MacOS/Ramu daemon.js' },
    11: { ppid: 10, command: 'claude' },
    12: { ppid: 11, command: 'node vite.js' },
    20: { ppid: 1, command: '/Applications/Editor.app/Contents/MacOS/Editor' },
    21: { ppid: 20, command: '/bin/zsh -l' },
    22: { ppid: 21, command: 'node server.js' },
    // An agent ran the app's program itself, so it is still under the agent.
    30: { ppid: 11, command: '/Applications/Editor.app/Contents/MacOS/Editor' },
    40: { ppid: 1, command: 'node detached.js' },
  }
  const reads: number[][] = []
  const theirs = await personApps([12, 22, 30, 40, 99], new Set([10, 11]), {
    platform: 'darwin',
    installed: async () => [],
    read: async (pids) => {
      reads.push(pids)
      return new Map(
        pids.flatMap((pid) => (table[pid] ? [[pid, { environment: '', ...table[pid] } as ReadProcess] as const] : [])),
      )
    },
  })
  // 99 has ended: its number may be another program's by the time anyone acts on it.
  expect([...theirs].sort()).toEqual([22, 30, 99])
  expect(reads).toEqual([[12, 22, 30, 40, 99], [21], [20]])
})

// Linux tells an app by its executable, which a stand-in cannot borrow; the rule for it has its own test.
it.runIf(process.platform === 'darwin')(
  'neither shows nor stops the person’s app with the thread that opened it, and still stops the thread’s own work',
  async () => {
    const app = standIn('/Applications/Made Up.app/Contents/MacOS/Made Up')
    const other = standIn(
      '/Applications/Made Up.app/Contents/Frameworks/Made Up Helper.app/Contents/MacOS/Made Up Helper',
    )
    const server = standIn('node')
    const job = standIn('nohup')
    const testBrowser = standIn('/w/Chromium.app/Contents/MacOS/Chromium')
    await new Promise((resolve) => setTimeout(resolve, 100))
    const agent: ProcessRoot = { pid: 999_999, taskId: 't1', item: { kind: 'agent', id: 's1', name: 'Agent' } }
    const socket = (child: ChildProcess, port: number) => ({
      pid: child.pid!,
      port,
      process: 'x',
      host: '127.0.0.1' as const,
    })
    const alive = <T extends { pid: number }>(entries: T[]) =>
      entries.filter((entry) => running(children.find((child) => child.pid === entry.pid)!))
    const servers = new ServerService(() => [agent], {
      listening: async () => alive([socket(app, 5432), socket(other, 32222), socket(server, 5173)]),
      processes: async () => [],
      detached: async (pids) => ({ owners: new Map(pids.map((pid) => [pid, 's1'])), daemons: new Map() }),
      answersHttp: async () => false,
      daemons: async () => [],
      cpuTimes: async () => new Map(),
      leftovers: async () =>
        alive(
          [app, other, job, testBrowser].map((child) => ({
            pid: child.pid!,
            owner: 's1',
            command: child.spawnargs[0]!,
          })),
        ),
      personApps,
      sampleMs: 0,
    })
    expect((await servers.list('t1')).map((entry) => entry.port)).toEqual([5173])
    expect((await servers.leftovers()).map((entry) => entry.pid)).toEqual([job.pid, testBrowser.pid])
    await expect(servers.stop('t1', app.pid!, 5432)).rejects.toThrow('not one this thread started')
    await expect(servers.stopLeftover(other.pid!)).rejects.toThrow('not one a thread left running')
    expect(await servers.closeApps('t1')).toBe(1)
    expect(await servers.release('t1')).toBe(2)
    expect([app, other, server, job, testBrowser].map(running)).toEqual([true, true, false, false, false])
  },
)

it('says when another program starts a stopped server again, and nothing when its port stays free', async () => {
  const first = standIn('node')
  const last = standIn('node')
  const agent: ProcessRoot = { pid: 999_999, taskId: 't1', item: { kind: 'agent', id: 's1', name: 'Agent' } }
  const servers = new ServerService(() => [agent], {
    listening: async () => [
      { pid: running(first) ? first.pid! : 424_242, port: 5432, process: 'x', host: '127.0.0.1' },
      ...(running(last) ? [{ pid: last.pid!, port: 3000, process: 'x', host: '127.0.0.1' as const }] : []),
    ],
    processes: async () => [],
    detached: async (pids) => ({ owners: new Map(pids.map((pid) => [pid, 's1'])), daemons: new Map() }),
    answersHttp: async () => false,
    daemons: async () => [],
    cpuTimes: async () => new Map(),
    leftovers: async () => [],
    sampleMs: 0,
  })
  const error = await servers.stop('t1', first.pid!, 5432).catch((reason: Error) => reason)
  expect(parseRestarted((error as Error).message)?.values).toEqual({ 0: '5432' })
  await servers.stop('t1', last.pid!, 3000)
  expect(running(last)).toBe(false)
})
