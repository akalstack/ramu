import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentEvent } from '@ramu/shared/types'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commandGate, whenRoom } from '../src/agent/commandGate'
import { CommandQueue } from '../src/background/commandQueue'
import { CommandWatch, WATCH_EVERY_MS, worksHard, type HostSize } from '../src/background/commandWatch'
import {
  HeavyRecognition,
  LIGHT_RUNS_TO_FORGET,
  LIGHT_RUNS_TO_TRUST,
  type LearnedCommands,
} from '../src/background/heavyRecognition'
import type { ProcessUse } from '../src/background/processUse'
import { crowdedRoom, testRoom } from './testRoom'

const MB = 1024 ** 2
const GB = 1024 ** 3
const LAPTOP: HostSize = { cores: 10, totalBytes: 16 * GB }
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-watch-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function host(room = crowdedRoom(), size = LAPTOP) {
  let at = 1_000_000
  const now = () => at
  const queue = new CommandQueue(room, undefined, now)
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
  /** Each process: its line, what it uses of a core, of memory and of the disk each second, and what it has used. */
  interface Fake extends ProcessUse {
    cpu: number
    disk: number
    line: string
  }
  const processes = new Map<number, Fake>()
  const terminals: { id: string; taskId: string; command: string; pid: number }[] = []
  const suspended = new Set<number>()
  const watch = new CommandWatch(
    {
      queue,
      recognition,
      size,
      processes: {
        all: async () => [...processes.values()].map((row) => ({ ...row, diskBytes: undefined })),
        detail: async (rows) => rows.map((row) => ({ ...processes.get(row.pid)! })),
        lines: async (rows) => new Map(rows.map((row) => [row.pid, processes.get(row.pid)?.line ?? ''])),
      },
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
  const spawn = (pid: number, ppid: number, line: string, cpu: number, bytes = 50 * MB, disk = 0) =>
    processes.set(pid, {
      ...{ pid, ppid, line, cpu, disk, rssBytes: bytes, cpuMs: 0, endedMs: 0, diskBytes: 0 },
      name: line.split(' ')[0]!.split('/').at(-1)!,
    })
  spawn(100, 1, 'agent', 0, 0)
  spawn(200, 1, 'agent', 0, 0)
  /** Lets so many readings pass. */
  const pass = async (readings: number) => {
    for (let index = 0; index < readings; index += 1) {
      at += WATCH_EVERY_MS
      for (const process of processes.values()) {
        process.cpuMs += (process.cpu * WATCH_EVERY_MS) / 100
        process.diskBytes! += (process.disk * WATCH_EVERY_MS) / 1000
      }
      await watch.check()
    }
  }
  const call = (sessionId: string, id: string, command: string, extra: Partial<AgentEvent> = {}) =>
    watch.heard(sessionId, { kind: 'tool-use', toolUseId: id, name: 'Bash', summary: command, ...extra } as AgentEvent)
  const answer = (sessionId: string, id: string, isError = false) =>
    watch.heard(sessionId, { kind: 'tool-result', toolUseId: id, isError, summary: '' } as AgentEvent)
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
    expect(kindOf('cd checks; CI=1 python3 run.py > log')).toBe('project')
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
    const { queue, pass, call, spawn, suspended } = host(testRoom())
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

describe('any work, in any project', () => {
  it.each([
    ['python3 tools/import.py --day 2026-12-01', 'python3 tools/import.py --day 2026-12-02'],
    ['node tools/generate.mjs', 'cd tools && node generate.mjs | tail'],
    ['go run ./cmd/index a.csv', 'go run ./cmd/index b.csv'],
    ['cargo run --release', 'cargo run --release > log'],
    ['swift run Encoder', '(swift run Encoder)'],
    ['java -jar tools/report.jar', 'nice java -jar tools/report.jar 2>&1'],
    ['dotnet run --project Tools', 'dotnet run --project Tools > log'],
    ['php artisan import', 'php artisan import -v'],
    ['ruby tools/crunch.rb 7', 'bundle exec ruby tools/crunch.rb 8'],
    ['eslint .', 'npx eslint . 2>&1 | tail'],
    ['tar xf /tmp/a.tar', 'tar xf /tmp/b.tar'],
    ['./manage migrate', 'if true; then ./manage migrate; fi'],
    ['zorkify world 4711', 'for i in 1 2; do zorkify world $i; done'],
  ])('learns `%s` from its first run, so `%s` waits', async (first, next) => {
    const { queue, pass, call, answer, spawn, processes, kindOf, recognition, watch } = host()
    expect(kindOf(first)).toBeNull()
    call('a', 'one', first)
    spawn(101, 100, shell(first), 0)
    spawn(102, 101, 'worker', 300)
    await pass(3)
    expect(queue.runningCount()).toBe(1)
    expect([...watch.found()]).toEqual([101])
    answer('a', 'one')
    processes.delete(101)
    processes.delete(102)
    await pass(1)
    // The next run waits its turn behind another project's heavy command.
    const other = await queue.acquire({ taskId: 'task-b', sessionId: 'b', command: 'make build' })
    let ran = false
    whenRoom(
      commandGate(queue, { taskId: 'task-a', sessionId: 'a' }, (command) =>
        recognition.kindOf({ command, taskId: 'task-a', root }),
      ),
      next,
      'two',
      () => (ran = true),
    )
    await new Promise((done) => setTimeout(done, 0))
    expect(ran).toBe(false)
    queue.release(other.id)
    await new Promise((done) => setTimeout(done, 0))
    expect(ran).toBe(true)
  })

  it('counts a disk kept busy, and memory that is worked in', async () => {
    const { pass, call, spawn, kindOf } = host(testRoom())
    call('a', 'one', './unpack')
    call('a', 'two', './model')
    spawn(101, 100, shell('./unpack'), 20, 50 * MB, 120 * MB)
    spawn(102, 100, shell('./model'), 30, 3 * GB)
    await pass(3)
    expect(kindOf('./unpack')).toBe('project')
    expect(kindOf('./model')).toBe('project')
  })

  it('counts many short processes, each gone before it is read', async () => {
    const { processes, pass, call, spawn, kindOf } = host()
    call('a', 'one', './many')
    spawn(101, 100, shell('./many'), 0)
    for (let reading = 0; reading < 3; reading += 1) {
      processes.get(101)!.endedMs += 4 * WATCH_EVERY_MS
      await pass(1)
    }
    expect(kindOf('./many')).toBe('project')
  })

  it('does not count a child twice, once running and once ended', async () => {
    const { processes, pass, call, spawn, kindOf } = host()
    call('a', 'one', './steps')
    spawn(101, 100, shell('./steps'), 0)
    for (let step = 0; step < 6; step += 1) {
      spawn(110 + step, 101, 'step', 80)
      await pass(1)
      processes.get(101)!.endedMs += processes.get(110 + step)!.cpuMs
      processes.delete(110 + step)
    }
    expect(kindOf('./steps')).toBeNull()
  })

  it('counts what a container engine, a database or a build daemon does for a command, and only then', async () => {
    const { pass, call, spawn, kindOf, queue } = host(testRoom())
    spawn(900, 1, '/usr/local/bin/dockerd', 0)
    spawn(901, 900, 'anything-in-a-container', 500)
    spawn(910, 1, 'postgres', 300)
    call('a', 'one', 'docker run --rm tools/seed')
    call('a', 'two', './load.sh')
    call('a', 'three', './idle')
    spawn(101, 100, shell('docker run --rm tools/seed'), 0)
    spawn(102, 100, shell('./load.sh'), 0)
    spawn(103, 102, 'psql', 0)
    spawn(104, 100, shell('./idle'), 0)
    await pass(5)
    expect(kindOf('docker run --rm tools/seed')).toBe('project')
    expect(kindOf('./load.sh')).toBe('project')
    expect(kindOf('./idle')).toBeNull()
    expect(queue.runningCount()).toBe(2)
  })

  it('never takes waiting for work, however long it takes', async () => {
    const { pass, call, spawn, saved, queue } = host()
    const waits: [string, number, number, number][] = [
      ['./poll-remote-build', 2, 60 * MB, 0],
      ['./download slow', 6, 80 * MB, 3 * MB],
      ['./ask-person', 0, 4 * GB, 0],
    ]
    for (const [index, [command, cpu, bytes, disk]] of waits.entries()) {
      call('a', `${index}`, command)
      spawn(101 + index, 100, shell(command), cpu, bytes, disk)
    }
    await pass(120)
    expect(queue.runningCount()).toBe(0)
    expect(saved()).toEqual({})
  })

  it('is judged by the size of the host', async () => {
    const use = { cpu: 200, bytes: 1.5 * GB, disk: 0 }
    expect(worksHard(use, { cores: 4, totalBytes: 8 * GB })).toBe(true)
    expect(worksHard(use, LAPTOP)).toBe(true)
    expect(worksHard(use, { cores: 32, totalBytes: 128 * GB })).toBe(false)
    const big = host(crowdedRoom(), { cores: 32, totalBytes: 128 * GB })
    big.call('a', 'one', './job')
    big.spawn(101, 100, shell('./job'), 200, 1.5 * GB)
    await big.pass(6)
    expect(big.kindOf('./job')).toBeNull()
  })
})

describe('a command that is heavy by its name', () => {
  const run = async (made: ReturnType<typeof host>, id: string, command: string) => {
    made.call('a', id, command)
    made.answer('a', id)
  }

  it('no longer waits once it was light many times in a row, until it is heavy again', async () => {
    const made = host()
    for (let index = 0; index < LIGHT_RUNS_TO_TRUST; index += 1) {
      expect(made.kindOf('pnpm build')).toBe('build')
      await run(made, `run-${index}`, 'pnpm build')
    }
    expect(made.kindOf('pnpm build 2>&1 | tail')).toBeNull()
    expect(made.kindOf('pnpm build && pnpm test')).toBe('build')
    made.recognition.measured({ command: 'pnpm build', taskId: 'task-a', root }, true)
    expect(made.kindOf('pnpm build')).toBe('build')
  })

  it('goes on waiting when someone marked it in ramu.json, or it opens an app', async () => {
    writeFileSync(
      join(root, 'ramu.json'),
      JSON.stringify({ heavyCommands: ['make bundle'], stack: { build: 'make it' } }),
    )
    const made = host()
    for (const command of ['make bundle', 'make it', 'npx playwright test'])
      for (let index = 0; index < LIGHT_RUNS_TO_TRUST; index += 1) await run(made, `${command}-${index}`, command)
    expect(made.kindOf('make bundle')).toBe('project')
    expect(made.kindOf('make it')).toBeNull()
    expect(made.kindOf('npx playwright test')).toBe('app')
  })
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
