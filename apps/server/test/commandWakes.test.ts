import { expect, it, vi } from 'vitest'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import { CommandWakes, withHeld } from '../src/agent/commandWakes'

const command = (
  id: string,
  startedAt: number,
  patch: Partial<BackgroundTerminalInfo> = {},
): BackgroundTerminalInfo => ({
  id,
  taskId: 't',
  repoId: null,
  cwd: '/repo',
  command: `pnpm ${id}`,
  state: 'running',
  startedAt,
  endedAt: null,
  exitCode: null,
  cursor: 0,
  capabilities: { inspect: true, stop: true, forceStop: false, input: false },
  ...patch,
})

function fixture() {
  const commands = [
    command('dev', 50),
    command('test', 150),
    command('helper', 160, { startedBy: 'helper' }),
    command('lint', 170),
    command('done', 120, { state: 'exited', exitCode: 0 }),
  ]
  const host = { commands: vi.fn(() => commands), mark: vi.fn(), wake: vi.fn() }
  return { host, wakes: new CommandWakes(host) }
}

it('holds only the running commands the turn launched itself, and only when the turn said it waits', () => {
  const { host, wakes } = fixture()
  wakes.turnStarted('s', 100)
  expect(wakes.turnEnded('s', 't', false)).toEqual([])
  expect(wakes.summary({ taskId: 't' })).toBeNull()

  wakes.turnStarted('s', 100)
  // A later state of the same turn does not move its start.
  wakes.turnStarted('s', 165)
  expect(wakes.turnEnded('s', 't', true)).toEqual(['test', 'lint'])
  expect(host.mark).toHaveBeenCalledWith('test', true)
  expect(wakes.summary({ taskId: 't' })).toEqual({
    active: 2,
    waiting: 0,
    commands: 2,
    commandNames: ['pnpm test', 'pnpm lint'],
  })
  expect(wakes.summary({ sessionId: 'other' })).toBeNull()
  expect(wakes.tasks()).toEqual(['t'])
})

it('wakes the session once, when the last held command ends, saying how each ended', () => {
  const { host, wakes } = fixture()
  wakes.turnStarted('s', 100)
  wakes.turnEnded('s', 't', true)
  wakes.exited('test', 0)
  expect(host.wake).not.toHaveBeenCalled()
  expect(wakes.summary({ sessionId: 's' })?.commandNames).toEqual(['pnpm lint'])
  wakes.exited('lint', 1)
  wakes.exited('dev', 0)
  expect(host.wake).toHaveBeenCalledTimes(1)
  const [sessionId, text, from] = host.wake.mock.calls[0]!
  expect(sessionId).toBe('s')
  expect(text).toContain('pnpm test: passed (exit code 0)')
  expect(text).toContain('pnpm lint: failed (exit code 1)')
  expect(from).toMatchObject({ kind: 'ramu', title: 'Background commands ended: {0} failed', values: { 0: '1' } })
  expect(host.mark).toHaveBeenCalledWith('lint', false)
  expect(wakes.summary({ taskId: 't' })).toBeNull()
})

it('lets go without waking when the person stops the turn, and holds nothing without a known turn start', () => {
  const { host, wakes } = fixture()
  expect(wakes.turnEnded('s', 't', true)).toEqual([])
  wakes.turnStarted('s', 100)
  wakes.turnEnded('s', 't', true)
  wakes.release('s')
  expect(host.mark).toHaveBeenCalledWith('test', false)
  wakes.exited('test', 0)
  wakes.exited('lint', 0)
  expect(host.wake).not.toHaveBeenCalled()
  expect(wakes.summary({ taskId: 't' })).toBeNull()
})

it('adds held commands to the helpers read from the transcript', () => {
  const held = { active: 1, waiting: 0, commands: 1, commandNames: ['pnpm test'] }
  expect(withHeld(null, held)).toEqual(held)
  expect(withHeld({ active: 0, waiting: 0, commands: 0 }, held)).toEqual(held)
  expect(withHeld({ active: 2, waiting: 1, commands: 1, commandNames: ['pnpm build'] }, held)).toEqual({
    active: 3,
    waiting: 1,
    commands: 2,
    commandNames: ['pnpm build', 'pnpm test'],
  })
  expect(withHeld({ active: 1, waiting: 0, commands: 0 }, null)).toEqual({ active: 1, waiting: 0, commands: 0 })
})

it('holds a command the agent names with background_wait, and lets it go when asked', () => {
  const { host, wakes } = fixture()
  expect(wakes.wait('s', 't', ['dev', 'done', 'unknown'], true)).toEqual(['dev'])
  expect(wakes.summary({ sessionId: 's' })).toMatchObject({ commandNames: ['pnpm dev'] })
  expect(wakes.wait('s', 't', ['dev'], false)).toEqual(['dev'])
  expect(wakes.summary({ sessionId: 's' })).toBeNull()
  expect(host.mark).toHaveBeenLastCalledWith('dev', false)
})

it('sends no message for a command whose end the agent’s own wait call reports', () => {
  const { host, wakes } = fixture()
  wakes.turnStarted('s', 100)
  wakes.turnEnded('s', 't', true)
  const seen = wakes.watch(['test', 'lint'])
  wakes.exited('test', 0)
  wakes.exited('lint', 0)
  seen(['test', 'lint'])
  expect(host.wake).not.toHaveBeenCalled()
  expect(wakes.summary({ sessionId: 's' })).toBeNull()
})

it('still wakes for a command that ended during a wait that did not report it', () => {
  const { host, wakes } = fixture()
  wakes.turnStarted('s', 100)
  wakes.turnEnded('s', 't', true)
  const seen = wakes.watch(['test'])
  wakes.exited('test', 1)
  wakes.exited('lint', 0)
  seen([])
  expect(host.wake).toHaveBeenCalledOnce()
  expect(host.wake.mock.calls[0]![1]).toContain('pnpm test: failed (exit code 1)')
})
