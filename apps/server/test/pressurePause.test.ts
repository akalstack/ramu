import { expect, it } from 'vitest'
import type { HostPressure, ProcessRoot } from '@ramu/shared/resources'
import {
  commandTrees,
  LONGEST_PAUSE_MS,
  NOTIFY_AFTER_MS,
  PAUSE_AFTER_MS,
  PAUSE_SPACING_MS,
  PressurePauser,
  RESUME_AFTER_MS,
  RESUME_SPACING_MS,
  type PausableWork,
  type PausedWork,
} from '../src/background/pressurePause'

const MINUTE = 60_000
const busy: HostPressure = { memory: false, cpu: true }
const low: HostPressure = { memory: true, cpu: false }

const work = (pid: number, priority: PausableWork['priority'], extra: Partial<PausableWork> = {}): PausableWork => ({
  pid,
  taskId: `t${pid}`,
  priority,
  pids: [pid, pid + 1],
  cpu: 100,
  rssBytes: 1000,
  ...extra,
})

function host(initial: PausableWork[]) {
  const state = {
    clock: 0,
    pressure: null as HostPressure | null,
    work: initial,
    signals: [] as string[],
    changed: 0,
    notified: [] as PausedWork[][],
  }
  const pauser = new PressurePauser(
    {
      pressure: () => state.pressure,
      work: async () => state.work,
      signal: (pid, signal) => {
        state.signals.push(`${signal}:${pid}`)
        return true
      },
      changed: () => state.changed++,
      notify: (paused) => state.notified.push([...paused]),
    },
    () => state.clock,
  )
  /** One check a minute, as the resource service makes them. */
  const minutes = async (count: number) => {
    for (let index = 0; index < count; index++) {
      state.clock += MINUTE
      await pauser.check()
    }
  }
  return { state, pauser, minutes }
}

it('pauses nothing while the host is calm, or before pressure has lasted', async () => {
  const { state, pauser, minutes } = host([work(10, 'unattended')])
  await minutes(5)
  state.pressure = busy
  await pauser.check()
  // Holding starts and stopping idle agents get their two minutes first.
  await minutes(PAUSE_AFTER_MS / MINUTE - 1)
  expect(state.signals).toEqual([])
  await minutes(1)
  expect(state.signals).toEqual(['SIGSTOP:10', 'SIGSTOP:11'])
  expect(pauser.holdOf('t10')).toEqual({ commands: 1, why: 'processor', since: state.clock })
})

it('pauses unattended work before delegated, the heaviest first, one at a time, and never the person’s', async () => {
  const { state, pauser, minutes } = host([
    work(10, 'person', { cpu: 900 }),
    work(20, 'delegated', { cpu: 800 }),
    work(30, 'unattended', { cpu: 100 }),
    work(40, 'unattended', { cpu: 300 }),
  ])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE)
  expect(pauser.all().map((entry) => entry.pid)).toEqual([40])
  // The next one only after the spacing, so the first pause has time to show whether it was enough.
  state.clock += PAUSE_SPACING_MS - 1
  await pauser.check()
  expect(pauser.all().map((entry) => entry.pid)).toEqual([40])
  state.clock += 1
  await pauser.check()
  await minutes(1)
  expect(pauser.all().map((entry) => entry.pid)).toEqual([40, 30, 20])
  // Only the person's own command is left, and it keeps running however long the pressure lasts.
  await minutes(2)
  expect(pauser.holdOf('t10')).toBeNull()
  expect(state.signals.filter((signal) => signal.startsWith('SIGSTOP')).some((signal) => signal.endsWith(':10'))).toBe(
    false,
  )
})

it('weighs by memory when memory is what is short', async () => {
  const { state, pauser, minutes } = host([
    work(10, 'unattended', { cpu: 900, rssBytes: 10 }),
    work(20, 'unattended', { cpu: 10, rssBytes: 9000 }),
  ])
  state.pressure = low
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE)
  expect(pauser.all()).toMatchObject([{ pid: 20, why: 'memory' }])
})

it('resumes only after the host stayed calm, one at a time, the more important first, children before parents', async () => {
  const { state, pauser, minutes } = host([work(20, 'delegated'), work(30, 'unattended')])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE + 1)
  expect(pauser.all().map((entry) => entry.pid)).toEqual([30, 20])
  state.signals.length = 0
  // Calm for a moment, then busy again: nothing flaps.
  state.pressure = null
  state.clock += MINUTE / 2
  await pauser.check()
  state.pressure = busy
  state.clock += MINUTE / 2
  await pauser.check()
  state.pressure = null
  await pauser.check()
  await minutes(RESUME_AFTER_MS / MINUTE - 1)
  expect(state.signals).toEqual([])
  await minutes(1)
  expect(state.signals).toEqual(['SIGCONT:21', 'SIGCONT:20'])
  state.clock += RESUME_SPACING_MS - 1
  await pauser.check()
  expect(pauser.all().map((entry) => entry.pid)).toEqual([30])
  state.clock += 1
  await pauser.check()
  expect(pauser.all()).toEqual([])
  expect(state.signals.slice(2)).toEqual(['SIGCONT:31', 'SIGCONT:30'])
})

it('resumes a command at its longest pause although the host is still busy, and leaves it alone afterwards', async () => {
  const { state, pauser, minutes } = host([work(30, 'unattended')])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE)
  expect(pauser.holdOf('t30')).not.toBeNull()
  await minutes(LONGEST_PAUSE_MS / MINUTE)
  expect(pauser.holdOf('t30')).toBeNull()
  expect(state.signals.slice(-2)).toEqual(['SIGCONT:31', 'SIGCONT:30'])
  // Still busy for a long while: it is not paused a second time, so it cannot hold its place in line for good.
  await minutes(10)
  expect(state.signals.filter((signal) => signal === 'SIGSTOP:30')).toHaveLength(1)
})

it('lets the person resume a thread’s commands at once, and does not pause them again', async () => {
  const { state, pauser, minutes } = host([work(30, 'unattended'), work(40, 'unattended', { taskId: 't30' })])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE + 1)
  expect(pauser.holdOf('t30')).toMatchObject({ commands: 2 })
  expect(pauser.resumeNow('t30')).toBe(true)
  expect(pauser.resumeNow('t30')).toBe(false)
  expect(pauser.holdOf('t30')).toBeNull()
  await minutes(5)
  expect(state.signals.filter((signal) => signal.startsWith('SIGSTOP'))).toHaveLength(4)
})

it('tells the person only about a pause that lasted a minute, once', async () => {
  const { state, pauser, minutes } = host([work(30, 'unattended')])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE)
  expect(state.notified).toEqual([])
  await minutes(NOTIFY_AFTER_MS / MINUTE)
  await minutes(2)
  expect(state.notified).toHaveLength(1)
  expect(state.notified[0]).toMatchObject([{ pid: 30, taskId: 't30' }])
})

it('forgets a command that ended while paused, and continues everything when the service stops', async () => {
  const { state, pauser, minutes } = host([work(30, 'unattended'), work(40, 'unattended')])
  state.pressure = busy
  await pauser.check()
  await minutes(PAUSE_AFTER_MS / MINUTE + 1)
  expect(pauser.all()).toHaveLength(2)
  // Its call was stopped: the processes are gone.
  state.work = state.work.filter((entry) => entry.pid !== 30)
  await minutes(1)
  expect(pauser.all().map((entry) => entry.pid)).toEqual([40])
  state.signals.length = 0
  pauser.stop()
  expect(state.signals).toEqual(['SIGCONT:41', 'SIGCONT:40'])
  expect(pauser.all()).toEqual([])
})

it('finds the commands under an agent and Ramu’s background commands, never the agent or its tools’ servers', () => {
  const row = (pid: number, ppid: number, cpu = 0, rssBytes = 1) => ({ pid, ppid, cpu, rssBytes })
  const rows = [
    row(100, 1),
    // The agent's tool server and a helper process: its own.
    row(110, 100, 5),
    row(111, 110),
    // A build the agent runs in a shell, with a compiler below it.
    row(120, 100, 1, 10),
    row(121, 120, 150, 500),
    row(122, 121, 250, 700),
    // A shell with nothing below it: a command about to end.
    row(130, 100),
    // One of Ramu's background commands, nested under the agent's tree and listed for itself.
    row(140, 120, 2, 5),
    row(141, 140, 90, 300),
    // Another thread's agent with nothing running.
    row(200, 1),
  ]
  const roots: ProcessRoot[] = [
    { pid: 100, taskId: 'a', item: { kind: 'agent', id: 's1', name: 'agent' } },
    { pid: 140, taskId: 'a', item: { kind: 'command', id: 'c1', name: 'pnpm test' } },
    { pid: 200, taskId: 'b', item: { kind: 'agent', id: 's2', name: 'agent' } },
  ]
  const programs: Record<number, string> = { 110: 'node', 120: '/bin/zsh', 130: '-zsh', 140: 'zsh' }
  expect(commandTrees(rows, roots, (pid) => programs[pid])).toEqual([
    { pid: 120, taskId: 'a', pids: [120, 121, 122], cpu: 401, rssBytes: 1210 },
    { pid: 140, taskId: 'a', pids: [140, 141], cpu: 92, rssBytes: 305 },
  ])
})
