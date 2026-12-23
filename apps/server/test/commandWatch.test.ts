import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentEvent } from '@ramu/shared/types'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CommandQueue } from '../src/background/commandQueue'
import { CommandWatch, parseWatched, WATCH_EVERY_MS, type WatchedProcess } from '../src/background/commandWatch'
import { HeavyRecognition, LIGHT_RUNS_TO_FORGET, type LearnedCommands } from '../src/background/heavyRecognition'

const MB = 1024 ** 2
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-watch-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function host(limit = 1) {
  let at = 1_000_000
  const now = () => at
  const queue = new CommandQueue(() => limit, undefined, now)
  let saved: LearnedCommands = {}
  const recognition = new HeavyRecognition(
    {
      projectOf: () => 'project',
      scratchOf: () => null,
      load: () => structuredClone(saved),
      save: (learned) => (saved = structuredClone(learned)),
    },
    now,
  )
  /** Each running command's process: its line, and what it uses of a core and of memory. */
  const processes = new Map<number, { parent: number; line: string; cpu: number; bytes: number; used: number }>()
  const terminals: { id: string; taskId: string; command: string; pid: number }[] = []
  const suspended = new Set<number>()
  const watch = new CommandWatch(
    {
      queue,
      recognition,
      cores: 8,
      processes: async () =>
        [...processes].map(([pid, { parent, bytes, used }]): WatchedProcess => ({
          pid,
          ppid: parent,
          rssBytes: bytes,
          cpuMs: used,
        })),
      commandLines: async (pids) => new Map(pids.map((pid) => [pid, processes.get(pid)?.line ?? ''])),
      roots: () => [
        { pid: 100, taskId: 'task-a', item: { kind: 'agent', id: 'a', name: 'a' } },
        { pid: 200, taskId: 'task-b', item: { kind: 'agent', id: 'b', name: 'b' } },
        ...terminals.map(({ id, taskId, command, pid }) => ({
          pid,
          taskId,
          item: { kind: 'command' as const, id, name: command },
        })),
      ],
      terminals: () => terminals,
      folderOf: () => root,
      taskOf: (sessionId) => `task-${sessionId}`,
      suspended: () => suspended,
    },
    now,
  )
  processes.set(100, { parent: 1, line: 'agent', cpu: 0, bytes: 0, used: 0 })
  processes.set(200, { parent: 1, line: 'agent', cpu: 0, bytes: 0, used: 0 })
  /** Lets so many readings pass. */
  const pass = async (readings: number) => {
    for (let index = 0; index < readings; index += 1) {
      at += WATCH_EVERY_MS
      for (const process of processes.values()) process.used += (process.cpu * WATCH_EVERY_MS) / 100
      await watch.check()
    }
  }
  const call = (sessionId: string, id: string, command: string, extra: Partial<AgentEvent> = {}) =>
    watch.heard(sessionId, { kind: 'tool-use', toolUseId: id, name: 'Bash', summary: command, ...extra } as AgentEvent)
  const answer = (sessionId: string, id: string, isError = false) =>
    watch.heard(sessionId, { kind: 'tool-result', toolUseId: id, isError, summary: '' } as AgentEvent)
  const spawn = (pid: number, parent: number, line: string, cpu: number, bytes = 50 * MB) =>
    processes.set(pid, { parent, line, cpu, bytes, used: 0 })
  const kindOf = (command: string) => recognition.kindOf({ command, taskId: 'task-a', root })
  return {
    queue,
    recognition,
    processes,
    terminals,
    suspended,
    watch,
    pass,
    call,
    answer,
    spawn,
    kindOf,
    saved: () => saved,
  }
}

const shell = (command: string) => `/bin/zsh -c source /tmp/snapshot.sh && eval '${command}' < /dev/null`

describe('a command nothing said was heavy', () => {
  it('takes room once it works hard for a while, and waits its turn from the next run on', async () => {
    const { queue, watch, pass, call, answer, spawn, processes, kindOf } = host()
    const command = 'python3 checks/run.py "all of it" 2>&1 | tail -3'
    call('a', 'one', command)
    spawn(101, 100, shell(command), 1)
    spawn(102, 101, 'python3 checks/run.py all of it', 60)
    spawn(103, 102, 'worker', 200)
    await pass(2)
    expect(queue.runningCount()).toBe(0)
    await pass(1)
    expect(queue.runningCommands()).toMatchObject([{ taskId: 'task-a', command, app: false }])
    expect([...watch.found()]).toEqual([101])
    // The next heavy command sees that the room is taken.
    let started = false
    void queue.acquire({ taskId: 'task-b', sessionId: 'b', command: 'make build' }).then(() => (started = true))
    await pass(1)
    expect(started).toBe(false)
    // The end of the turn does not free what still runs; its own end does.
    queue.turnEnded('a', () => false)
    expect(queue.runningCount()).toBe(1)
    answer('a', 'one')
    for (const pid of [101, 102, 103]) processes.delete(pid)
    await pass(1)
    expect(started).toBe(true)
    expect(kindOf('cd sub; CI=1 python3 checks/run.py > log')).toBe('project')
    expect(kindOf('python3 checks/other.py')).toBeNull()
  })

  it('is followed on into the background, for any provider', async () => {
    const { queue, pass, call, answer, spawn, processes } = host()
    // Codex names the shell in the command itself; the shell then becomes the script.
    call('a', 'one', "/bin/zsh -lc './simulate world'", {
      input: "/bin/zsh -lc './simulate world'",
    } as Partial<AgentEvent>)
    spawn(101, 100, 'codex-runtime', 0)
    spawn(102, 101, './simulate world', 400)
    await pass(1)
    answer('a', 'one')
    await pass(3)
    expect(queue.runningCount()).toBe(1)
    processes.delete(102)
    await pass(1)
    expect(queue.runningCount()).toBe(0)
  })

  it('is measured as one of Ramu’s background commands too, but a development server is not', async () => {
    const { queue, terminals, pass, spawn, kindOf } = host()
    terminals.push({ id: 't1', taskId: 'task-a', command: './simulate', pid: 300 })
    terminals.push({ id: 't2', taskId: 'task-a', command: 'pnpm dev', pid: 400 })
    spawn(300, 1, './simulate', 300)
    spawn(400, 1, 'pnpm dev', 300)
    await pass(4)
    expect(queue.runningCommands().map((entry) => entry.command)).toEqual(['./simulate'])
    expect(kindOf('./simulate')).toBe('project')
    expect(kindOf('pnpm dev')).toBeNull()
    terminals.splice(0)
    await pass(1)
    expect(queue.runningCount()).toBe(0)
  })

  it('is not learned from one that only waited, held memory while idle, or was busy for a moment', async () => {
    const { queue, pass, call, spawn, processes, saved } = host()
    call('a', 'wait', './wait-for-lock')
    call('a', 'hold', './hold-memory')
    call('a', 'burst', './burst')
    spawn(101, 100, shell('./wait-for-lock'), 1)
    spawn(102, 100, shell('./hold-memory'), 2, 3000 * MB)
    spawn(103, 100, shell('./burst'), 400)
    await pass(2)
    processes.get(103)!.cpu = 5
    await pass(20)
    expect(queue.runningCount()).toBe(0)
    expect(saved()).toEqual({})
  })

  it('never makes one test file or an everyday program wait', async () => {
    const { pass, call, spawn, kindOf, saved } = host()
    call('a', 'one', 'npx vitest run test/a.test.ts')
    call('a', 'two', 'rg pattern /')
    spawn(101, 100, shell('npx vitest run test/a.test.ts'), 300)
    spawn(102, 100, shell('rg pattern /'), 700)
    await pass(4)
    expect(kindOf('npx vitest run test/a.test.ts')).toBeNull()
    expect(kindOf('rg pattern /')).toBeNull()
    expect(saved()).toEqual({})
  })
})

describe('what was learned', () => {
  const learned = () => {
    const made = host()
    made.recognition.measured({ command: './job', taskId: 'task-a', root }, true)
    return made
  }

  it('fades after light runs in a row, but not after failed ones', async () => {
    const { call, answer, kindOf, saved } = learned()
    for (let run = 0; run < 5; run += 1) {
      call('a', `failed-${run}`, './job')
      answer('a', `failed-${run}`, true)
    }
    expect(kindOf('./job')).toBe('project')
    for (let run = 1; run <= LIGHT_RUNS_TO_FORGET; run += 1) {
      expect(kindOf('./job')).toBe('project')
      call('a', `light-${run}`, './job')
      answer('a', `light-${run}`)
    }
    expect(kindOf('./job')).toBeNull()
    expect(saved()).toEqual({})
  })

  it('starts counting again after a heavy run', () => {
    const { recognition, kindOf } = learned()
    const asked = { command: './job', taskId: 'task-a', root }
    for (const heavy of [false, false, true, false, false]) recognition.measured(asked, heavy)
    expect(kindOf('./job')).toBe('project')
  })

  it('takes a line of several unknown commands as a whole', () => {
    const { recognition, kindOf } = host()
    recognition.measured({ command: './one; ./two', taskId: 'task-a', root }, true)
    expect(kindOf('./two && ./one')).toBe('project')
    expect(kindOf('./one')).toBeNull()
  })

  it('does not blame a command for the known heavy one beside it', () => {
    const { recognition, kindOf } = host()
    recognition.measured({ command: './one; make build', taskId: 'task-a', root }, true)
    expect(kindOf('./one')).toBeNull()
  })
})

describe('a project’s own lock', () => {
  it('never locks up with Ramu’s line: one that waits for it lends its place until it works', async () => {
    const { queue, pass, call, spawn, processes } = host()
    // `a` has the only place and waits for the project's lock, which a command of `b` holds that still has to run.
    const place = await queue.acquire({ taskId: 'task-a', sessionId: 'a', toolUseId: 'one', command: 'make test' })
    call('a', 'one', 'make test')
    spawn(101, 100, shell('make test'), 0)
    let holder: string | null = null
    void queue
      .acquire({ taskId: 'task-b', sessionId: 'b', toolUseId: 'two', command: 'make build' })
      .then((room) => (holder = room.id))
    await pass(5)
    expect(holder).toBeNull()
    await pass(3)
    expect(holder).not.toBeNull()
    expect(queue.runningCount()).toBe(1)
    // `b` ends and lets the lock go; `a` works on at once and counts again.
    queue.release(holder!)
    expect(queue.runningCount()).toBe(0)
    processes.get(101)!.cpu = 300
    await pass(1)
    expect(queue.runningCount()).toBe(1)
    queue.release(place.id)
    expect(queue.runningCount()).toBe(0)
  })

  it('goes on past the limit when it works again while another has its place', async () => {
    const { queue, pass, call, spawn, processes } = host()
    await queue.acquire({ taskId: 'task-a', sessionId: 'a', toolUseId: 'one', command: 'make test' })
    call('a', 'one', 'make test')
    spawn(101, 100, shell('make test'), 0)
    await pass(8)
    await queue.acquire({ taskId: 'task-b', sessionId: 'b', command: 'make build' })
    processes.get(101)!.cpu = 300
    await pass(1)
    expect(queue.runningCount()).toBe(2)
  })

  it('keeps the place of a command Ramu suspended, and longer that of one holding much memory', async () => {
    const { queue, pass, call, spawn, suspended } = host(2)
    for (const id of ['one', 'two']) {
      const command = `make ${id}`
      await queue.acquire({ taskId: 'task-a', sessionId: 'a', toolUseId: id, command })
      call('a', id, command)
    }
    spawn(101, 100, shell('make one'), 0)
    spawn(102, 100, shell('make two'), 0, 2000 * MB)
    suspended.add(101)
    await pass(20)
    expect(queue.runningCount()).toBe(2)
    await pass(15)
    expect(queue.runningCount()).toBe(1)
  })
})

it('reads ps times of macOS and Linux', () => {
  expect(parseWatched('  7 1 2048 3:07.50\n 8 7 1 1-02:03:07\nbad line\n')).toEqual([
    { pid: 7, ppid: 1, rssBytes: 2048 * 1024, cpuMs: 187_500 },
    { pid: 8, ppid: 7, rssBytes: 1024, cpuMs: 93_787_000 },
  ])
})

it('takes the project’s heavyCommands from ramu.json', () => {
  writeFileSync(
    join(root, 'ramu.json'),
    JSON.stringify({ heavyCommands: ['scripts/engine/*.sh'], stack: { test: 'make test-everything' } }),
  )
  const { kindOf } = host()
  expect(kindOf('scripts/engine/pack.sh arm64 2>&1')).toBe('project')
  expect(kindOf('(make test-everything) > log')).toBe('project')
  expect(kindOf('scripts/pack.sh')).toBeNull()
})
