import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentPointer } from '@ramu/shared/agentPointer'
import { DOING_MIN_MS, type AgentDoing } from '@ramu/shared/control/doing'
import { AGENT_POINTER_MS } from '@ramu/shared/agentPointer'
import {
  ComputerNotRun,
  type ComputerBackend,
  type ComputerCapture,
  type ComputerTarget,
} from '@ramu/shared/computerBridge'
import type { OutlineNode } from '@ramu/shared/screenOutline'
import { ComputerService } from '../src/computer/service'

const app: ComputerTarget = { id: 'app:Notes', kind: 'app', name: 'Notes' }
const display: ComputerTarget = { id: 'display:main', kind: 'display', name: 'Main display' }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setup(
  target: ComputerTarget,
  options: { device?: boolean; width?: number; height?: number; outline?: OutlineNode[] } = {},
) {
  const picture = { width: options.width ?? 400, height: options.height ?? 300 }
  const perform = vi.fn<ComputerBackend['perform']>(async () => {})
  const backend: ComputerBackend = {
    status: () => ({ available: true, computer: { id: 'local', name: 'Mac' } }),
    capture: async (): Promise<ComputerCapture> => ({
      mimeType: 'image/png',
      data: 'AA==',
      scale: 1,
      ...picture,
      ...(options.outline ? { outline: options.outline } : {}),
    }),
    perform,
    releaseInput: () => {},
  }
  const service = new ComputerService(backend)
  const sent: (AgentPointer | null)[] = []
  const said: (AgentDoing | null)[] = []
  service.pointerChanged = (threadId, pointer, doing) => {
    expect(threadId).toBe('thread')
    if (pointer !== (sent.at(-1) ?? null)) sent.push(pointer)
    if (doing !== (said.at(-1) ?? null)) said.push(doing)
  }
  const session = service.grant(
    'thread',
    { target, observe: true, input: true },
    options.device ? { id: 'test-device:thread', name: 'iPhone', backend } : undefined,
  )
  session.open('run')
  const act = async (action: Parameters<typeof session.act>[2]) =>
    session.act('run', (await session.observe('run')).id, action)
  return { service, session, perform, picture, sent, said, act, last: () => sent.at(-1) }
}

it.each([
  [400, 300],
  [800, 600],
  [1600, 1200],
])('shows where the agent clicks in an app’s window, at %i×%i', async (width, height) => {
  const { act, perform, last } = setup(app, { width, height })
  let before: AgentPointer | null | undefined
  perform.mockImplementationOnce(async () => void (before = last()))
  await act({ kind: 'click', x: width / 4, y: height / 2 })
  // It is there as the click goes out, not once the app has answered.
  expect(before).toMatchObject({ x: 0.25, y: 0.5, press: true })
  expect(before).not.toHaveProperty('inPicture')
})

it('only marks the click on the whole display, whose picture has the real pointer in it', async () => {
  const { act, last } = setup(display)
  await act({ kind: 'click', x: 100, y: 150 })
  expect(last()).toMatchObject({ x: 0.25, y: 0.5, press: true, inPicture: true })
})

it('follows drags and scrolls, and stays in place while the agent types', async () => {
  const { act, last, sent } = setup(display)
  await act({ kind: 'drag', fromX: 0, fromY: 0, toX: 200, toY: 300 - 75 })
  expect(last()).toMatchObject({ from: { x: 0, y: 0 }, x: 0.5, y: 0.75, press: true })
  await act({ kind: 'scroll', x: 40, y: 30, dx: 0, dy: 100 })
  expect(last()).toMatchObject({ x: 0.1, y: 0.1 })
  expect(last()).not.toHaveProperty('press')
  const count = sent.length
  await act({ kind: 'type', text: 'hello' })
  expect(sent).toHaveLength(count)
})

it('does not claim a place for a scroll in an app, which goes to the app’s own scroll area', async () => {
  const { act, sent } = setup(app)
  await act({ kind: 'scroll', x: 40, y: 30, dx: 0, dy: 100 })
  expect(sent).toEqual([])
})

it('marks a tap on a named element where the device says it landed, and nowhere when it does not say', async () => {
  const { act, perform, last } = setup({ ...display, id: 'test-device:thread' }, { device: true })
  perform.mockImplementationOnce(async (_target, _action, options) => options?.landed?.({ x: 300, y: 30 }))
  await act({ kind: 'click', ref: 'e4' })
  expect(last()).toMatchObject({ x: 0.75, y: 0.1, press: true })
  expect(last()).not.toHaveProperty('inPicture')
  await act({ kind: 'click', ref: 'e5' })
  expect(last()).toBeNull()
})

it.each<[string, (setup_: ReturnType<typeof setup>) => unknown]>([
  ['the person takes control', ({ session }) => session.takeControl('phone')],
  ['the run stops', ({ session }) => session.stop('run')],
  ['the session ends', ({ service }) => service.end('thread')],
  ['another app is granted', ({ service }) => service.grant('thread', { target: app, observe: true, input: true })],
  ['the agent has not acted for a while', () => vi.advanceTimersByTimeAsync(AGENT_POINTER_MS)],
  ['the agent turns to another window', ({ session }) => session.observe('run', undefined, 7)],
  [
    'the picture changes shape',
    ({ session, picture }) => {
      picture.width = 300
      picture.height = 400
      return session.observe('run')
    },
  ],
])('goes away when %s', async (_when, happens) => {
  const all = setup(app)
  await all.act({ kind: 'click', x: 10, y: 10 })
  expect(all.last()).not.toBeNull()
  await happens(all)
  expect(all.last()).toBeNull()
})

it('goes away when the action did not run', async () => {
  const { act, perform, last } = setup(app)
  perform.mockRejectedValueOnce(new ComputerNotRun('The Mac is locked.'))
  await expect(act({ kind: 'click', x: 10, y: 10 })).rejects.toThrow('locked')
  expect(last()).toBeNull()
})

it('does not show the person’s own clicks as the agent’s', async () => {
  const { session, sent } = setup(app)
  session.takeControl('phone')
  await session.humanInput('phone', session.state.generation, { kind: 'click', x: 10, y: 10 })
  expect(sent).toEqual([])
})

it('says what the agent does as it is sent, by the control’s name and never by what is typed', async () => {
  const outline: OutlineNode[] = [
    { depth: 0, role: 'button', name: 'Sign in', ref: 1 },
    { depth: 0, role: 'text field', name: 'my secret', ref: 2 },
  ]
  const { act, said, session } = setup(app, { outline })
  await act({ kind: 'click', ref: '1' })
  expect(said).toEqual([{ kind: 'press', name: 'Sign in' }])
  await act({ kind: 'click', ref: '2' })
  await vi.advanceTimersByTimeAsync(DOING_MIN_MS)
  expect(said.at(-1)).toEqual({ kind: 'press' })
  await act({ kind: 'type', text: 'my secret', ref: '2' })
  await vi.advanceTimersByTimeAsync(DOING_MIN_MS)
  await act({ kind: 'key', key: 'x' })
  await vi.advanceTimersByTimeAsync(DOING_MIN_MS)
  expect(said.slice(-2)).toEqual([{ kind: 'type' }, { kind: 'key' }])
  expect(JSON.stringify(said)).not.toContain('secret')
  session.takeControl('phone')
  expect(said.at(-1)).toBeNull()
})
