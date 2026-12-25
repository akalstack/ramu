import { afterEach, expect, it, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { ComputerBackend } from '@ramu/shared/computerBridge'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { computerScreen, testDeviceScreen } from '@ramu/shared/computerStatus'
import { ThreadScreens } from '../src/computer/screens'
import { ComputerService, TEST_DEVICE_GENERATIONS } from '../src/computer/service'
import { registerComputerTools } from '../src/computer/tools'
import { registerComputerHandlers } from '../src/ipc/handlers/computer'
import type { HandlerContext } from '../src/ipc/types'
import { deviceRefusal, registerDeviceActionTools } from '../src/testDevice/actionTools'

vi.mock('../src/computer/lockedUse', () => ({ LockedUse: class {} }))

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

const DEVICE = testDeviceScreen('thread')
const backend = (): ComputerBackend & { perform: ReturnType<typeof vi.fn> } => ({
  status: () => ({ available: true, computer: { id: 'local', name: 'Mac' } }),
  capture: async () => ({ data: 'aGk=', mimeType: 'image/png', width: 800, height: 600, scale: 1 }),
  perform: vi.fn(async () => undefined),
  releaseInput: vi.fn(),
})

async function setup() {
  const mac = backend()
  const phone = backend()
  const computer = new ComputerService(mac)
  const devices = new ComputerService(mac, Date.now, TEST_DEVICE_GENERATIONS)
  const grantComputer = () =>
    computer.grant('thread', {
      target: { id: 'display:main', kind: 'display', name: 'Main display' },
      observe: true,
      input: true,
    })
  const openDevice = () => {
    const session = devices.grant(
      'thread',
      { target: { id: 'phone', kind: 'display', name: 'iPhone 17' }, observe: true, input: true },
      { id: DEVICE, name: 'iPhone 17', backend: phone },
    )
    session.open('run')
    devices.rememberAccessRun('thread', 'run')
    return session
  }
  const run = {
    id: 'run',
    taskId: 'thread',
    provider: 'claude-code',
    state: 'running',
    settings: { access: 'full' },
  } as AgentSessionInfo
  const server = new McpServer({ name: 'ramu', version: 'test' })
  registerComputerTools(
    server,
    computer,
    run,
    () => run,
    () => true,
    { request: async () => true, grant: async () => grantComputer() },
    devices,
  )
  registerDeviceActionTools(server, devices, () => run)
  const client = new Client({ name: 'test', version: 'test' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  const released = vi.fn(async () => {})
  const answer = vi.fn(async () => ({ id: 'peer', sdp: 'v=0', width: 1, height: 1, scale: 1 }))
  const methods = registerComputerHandlers({
    computer,
    testDeviceScreens: devices,
    testDevices: { releaseThread: released, video: () => ({}), useVideoScale() {} },
    host: {
      canAdministerIntegrations: () => true,
      browserDevice: () => undefined,
      browserGrantEligible: () => false,
    },
    workspace: {
      getTask: (id: string) => {
        if (id !== 'thread') throw new Error('No such thread')
        return {}
      },
      listTasks: () => [{ id: 'thread' }],
      getAppState: () => true,
      setAppState() {},
    },
    agents: { list: (id: string) => (id === 'thread' ? [run] : []) },
    computerVideo: { answer },
  } as unknown as HandlerContext)
  const rpc = (name: string, ...args: unknown[]) =>
    methods[name]!.run(...(methods[name]!.args.parse(args) as unknown[])) as never
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args })
  const observe = async (name: string) =>
    JSON.parse(((await call(name)).content as { text: string }[])[0]!.text).observationId as string
  cleanup.push(async () => {
    computer.revoke('thread')
    devices.revoke('thread')
    await client.close()
    await server.close()
  })
  return { mac, phone, computer, devices, grantComputer, openDevice, call, observe, rpc, released, answer }
}

it('lets an agent use the computer and its test device at once, each with its own observations', async () => {
  const s = await setup()
  s.openDevice()
  // Opening the computer opens the computer, though a device is already open.
  expect((await s.call('computer_open')).isError).not.toBe(true)
  expect(s.computer.session('thread')?.target.name).toBe('Main display')
  const onMac = await s.observe('computer_observe')
  const onPhone = await s.observe('test_device_observe')
  expect((await s.call('test_device_tap', { observationId: onMac, x: 1, y: 1 })).isError).toBe(true)
  expect((await s.call('computer_click', { observationId: onMac, x: 1, y: 1 })).isError).not.toBe(true)
  expect((await s.call('test_device_tap', { observationId: onPhone, ref: '@e1~s2' })).isError).not.toBe(true)
  // Subsequent call omitting observationId uses the returned observation automatically.
  expect((await s.call('test_device_tap', { ref: 'e2', longPressMs: 600 })).isError).not.toBe(true)
  expect((await s.call('test_device_type', { ref: 'e3', text: '', clear: true })).isError).not.toBe(true)
  expect(s.mac.perform).toHaveBeenCalledOnce()
  expect(s.phone.perform).toHaveBeenCalledTimes(3)
  // A named element's place is reported back through `landed`.
  const reported = { landed: expect.any(Function) }
  expect(s.phone.perform).toHaveBeenNthCalledWith(1, expect.any(Object), { kind: 'click', ref: '@e1~s2' }, reported)
  expect(s.phone.perform).toHaveBeenNthCalledWith(
    2,
    expect.any(Object),
    {
      kind: 'click',
      ref: 'e2',
      longPressMs: 600,
    },
    reported,
  )
  expect(s.phone.perform).toHaveBeenNthCalledWith(
    3,
    expect.any(Object),
    {
      kind: 'type',
      ref: 'e3',
      text: '',
      clear: true,
    },
    reported,
  )
})

it('keeps computer calls reaching the device while no computer is open, and device calls off the computer', async () => {
  const s = await setup()
  s.openDevice()
  const id = await s.observe('computer_observe')
  expect((await s.call('computer_click', { observationId: id, x: 1, y: 1 })).isError).not.toBe(true)
  expect(s.phone.perform).toHaveBeenCalledOnce()
  s.devices.end('thread')
  s.grantComputer()
  expect((await s.call('test_device_observe')).isError).toBe(true)
})

it('stops one screen without ending or refusing the other', async () => {
  const s = await setup()
  s.openDevice()
  await s.call('computer_open')
  s.rpc('computer.revoke', DEVICE)
  expect(s.released).toHaveBeenCalledWith('thread')
  expect(s.devices.session('thread')).toBeUndefined()
  expect(deviceRefusal(s.devices, 'run')).toMatch(/stopped/)
  expect(s.computer.session('thread')).toBeDefined()
  expect(s.computer.accessRequest('run')).toBeUndefined()
  // The next run may open a device again.
  expect(deviceRefusal(s.devices, 'next run')).toBeNull()

  s.released.mockClear()
  s.openDevice()
  s.rpc('computer.revoke', 'thread')
  expect(s.released).not.toHaveBeenCalled()
  expect(s.computer.session('thread')).toBeUndefined()
  expect(s.devices.session('thread')).toBeDefined()
})

it('controls each screen on its own, and the person in control of one does not stop the agent on the other', async () => {
  const s = await setup()
  s.openDevice()
  await s.call('computer_open')
  s.rpc('computer.takeControl', DEVICE)
  expect(s.devices.session('thread')!.state.controller.kind).toBe('human')
  expect(s.computer.session('thread')!.state.controller).toEqual({ kind: 'agent', runId: 'run' })
  const id = await s.observe('computer_observe')
  expect((await s.call('computer_click', { observationId: id, x: 1, y: 1 })).isError).not.toBe(true)
  expect(s.rpc('computer.giveToAgent', DEVICE)).toMatchObject({ controller: { kind: 'agent', runId: 'run' } })
})

it('never lets a call about a computer that has ended reach the test device', async () => {
  const s = await setup()
  s.openDevice()
  s.grantComputer()
  const { screen } = s.rpc('computer.session', 'thread') as { screen: string }
  expect(screen).toBe(computerScreen('thread'))
  expect(s.rpc('computer.session', screen)).toMatchObject({ runtime: { id: 'local' } })
  s.rpc('computer.takeControl', DEVICE)
  s.computer.revoke('thread')

  // A viewer still open on the computer reads it, closes and is stopped before its next poll.
  expect(s.rpc('computer.session', screen)).toBeNull()
  await expect(s.rpc('computer.frame', screen) as Promise<unknown>).rejects.toThrow(/No computer is granted/)
  for (const action of ['computer.giveToAgent', 'computer.disconnect', 'computer.stop', 'computer.takeControl'])
    expect(() => s.rpc(action, screen)).toThrow(/No computer is granted/)
  s.rpc('computer.revoke', screen)
  expect(s.released).not.toHaveBeenCalled()
  expect(s.devices.session('thread')!.state.controller.kind).toBe('human')
  expect(() => s.rpc('computer.session', computerScreen('elsewhere'))).toThrow(/No such thread/)
})

it('answers released clients with the computer, or the device without one, and refuses a thread that is not there', async () => {
  const s = await setup()
  s.openDevice()
  expect(s.rpc('computer.session', 'thread')).toMatchObject({ runtime: { id: DEVICE } })
  expect(s.rpc('computer.sessions')).toMatchObject([{ threadId: 'thread', runtime: { id: DEVICE } }])
  s.grantComputer()
  expect(s.rpc('computer.session', 'thread')).toMatchObject({ runtime: { id: 'local' } })
  expect(s.rpc('computer.session', DEVICE)).toMatchObject({ runtime: { id: DEVICE } })
  expect(s.rpc('computer.sessions')).toMatchObject([
    { threadId: 'thread', runtime: { id: 'local' }, testDevice: { runtime: { id: DEVICE } } },
  ])
  expect(() => s.rpc('computer.session', testDeviceScreen('elsewhere'))).toThrow(/No such thread/)
})

it("keeps a video on the screen it started on, so a computer's never carries on as the device", async () => {
  const s = await setup()
  const screens = new ThreadScreens(s.computer, s.devices)
  s.openDevice()
  await (s.rpc('computer.rtcOffer', 'thread', 'v=0 '.repeat(10)) as Promise<unknown>)
  expect(s.answer.mock.calls[0]![0 as never]).toBe(DEVICE)
  s.grantComputer()
  expect(screens.exact('thread')).toBe(s.computer.session('thread'))
  s.computer.revoke('thread')
  expect(screens.session('thread')).toBe(s.devices.session('thread'))
  expect(screens.exact('thread')).toBeUndefined()
})

it('ends the run on both screens', async () => {
  const s = await setup()
  s.openDevice()
  await s.call('computer_open')
  new ThreadScreens(s.computer, s.devices).endRun('thread', 'run')
  expect(s.computer.session('thread')!.state.controller.kind).toBe('none')
  expect(s.devices.session('thread')!.state.controller.kind).toBe('none')
})

it('counts Stop while a device is still opening, for the run that asked for it', async () => {
  const s = await setup()
  s.devices.rememberAccessRun('thread', 'run')
  await s.rpc('testDevices.stop', 'thread')
  expect(s.released).toHaveBeenCalledWith('thread')
  expect(deviceRefusal(s.devices, 'run')).toMatch(/stopped/)
  expect(s.computer.accessRequest('run')).toBeUndefined()
})
