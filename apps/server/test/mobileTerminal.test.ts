import { expect, it, vi } from 'vitest'
const callbacks = vi.hoisted(() => ({ data: (_data: string) => {}, exit: (_value: { exitCode: number }) => {} }))
vi.mock('node-pty', () => ({
  spawn: () => ({
    onData: (cb: typeof callbacks.data) => {
      callbacks.data = cb
    },
    onExit: (cb: typeof callbacks.exit) => {
      callbacks.exit = cb
    },
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    process: 'zsh',
  }),
}))
import { TerminalService } from '../src/workspace/pty'
it('terminals reattach with bounded output and a cursor that includes missed chunks', () => {
  const chunks: number[] = []
  const service = new TerminalService(
    (_id, _data, cursor) => chunks.push(cursor),
    () => {},
  )
  const terminal = service.open('task', null, '/tmp')
  callbacks.data('hello')
  callbacks.data('x'.repeat(300_000))
  expect(chunks).toEqual([5, 300_005])
  expect(service.list('task')).toEqual([terminal])
  expect(service.list('another')).toEqual([])
  expect(service.snapshot(terminal.id)).toEqual({
    output: 'x'.repeat(256_000),
    cursor: 300_005,
    exited: false,
    resume: 'snapshot',
  })
  callbacks.exit({ exitCode: 0 })
  expect(service.snapshot(terminal.id).exited).toBe(true)
  service.close(terminal.id)
  expect(service.list('task')).toEqual([])
})

it('says a folder is gone instead of opening a shell somewhere else', () => {
  const service = new TerminalService(
    () => {},
    () => {},
  )
  expect(() => service.open('task', null, '/tmp/ramu-no-such-folder')).toThrow(
    'The folder /tmp/ramu-no-such-folder is missing',
  )
  expect(service.list('task')).toEqual([])
})

it('returns only the output after a cursor the viewer already shows, or everything when it cannot', () => {
  const service = new TerminalService(
    () => {},
    () => {},
  )
  const terminal = service.open('task', null, '/tmp')
  callbacks.data('one')
  callbacks.data('two')
  callbacks.data('three')
  // cursor is 11: "onetwothree"
  expect(service.snapshot(terminal.id, 3)).toEqual({ output: 'twothree', cursor: 11, exited: false, resume: 'replay' })
  expect(service.snapshot(terminal.id, 11)).toEqual({ output: '', cursor: 11, exited: false, resume: 'live' })
  // A cursor from before the held output, from the future, or none at all gets the whole held output.
  callbacks.data('x'.repeat(300_000))
  for (const since of [5, 999_999, undefined]) {
    const snap = service.snapshot(terminal.id, since)
    expect(snap.output).toHaveLength(256_000)
    expect(snap.resume).toBe('snapshot')
  }
  service.close(terminal.id)
})
