import { describe, expect, it, vi } from 'vitest'
import type { ComputerBackend } from '@ramu/shared/computerBridge'
import { ComputerService } from '../src/computer/service'
import { registerComputerHandlers } from '../src/ipc/handlers/computer'
import type { HandlerContext } from '../src/ipc/types'

const ocu = vi.hoisted(() => ({ install: vi.fn(async () => '1.1.2'), setup: vi.fn(async () => {}) }))
vi.mock('../src/computer/ocu', () => ({
  installOcu: ocu.install,
  setupOcu: ocu.setup,
  ocuPermissions: async () => null,
  ocuUpdateStatus: () => ({ installedVersion: null, supportedVersion: '1.1.2', updateAvailable: false, managed: true }),
}))

vi.mock('../src/computer/lockedUse', () => ({
  LockedUse: class {
    async status() {
      return { enabled: false }
    }
    async disable() {
      return { enabled: false }
    }
  },
}))

function setup(
  deviceId: string | undefined,
  admin: boolean,
  text?: string,
  eligible = () => false,
  local = admin,
  computerUpdates?: unknown,
  simlockUpdates?: unknown,
) {
  const scales: number[] = []
  const backend: ComputerBackend = {
    useScale: (scale) => void scales.push(scale),
    status: () => ({ available: true, computer: { id: 'local', name: 'Mac' } }),
    capture: async () => ({
      mimeType: 'image/png',
      data: 'AAAA',
      width: 100,
      height: 100,
      scale: 1,
      ...(text ? { text } : {}),
    }),
    perform: async () => {},
    releaseInput: () => {},
  }
  const state = new Map<string, unknown>()
  const computer = new ComputerService(backend)
  const methods = registerComputerHandlers({
    computer,
    computerUpdates,
    simlockUpdates,
    testDevices: { status: async () => ({ installed: true }), statusChanged: () => {} },
    host: {
      send: () => {},
      canAdministerIntegrations: () => admin,
      callerIsLocal: () => local,
      browserDevice: () => deviceId,
      browserGrantEligible: eligible,
    },
    workspace: {
      getTask: () => ({}),
      listTaskBasics: () => [{ id: 't1' }],
      getAppState: (key: string, fallback: unknown) => (state.has(key) ? state.get(key) : fallback),
      setAppState: (key: string, value: unknown) => state.set(key, value),
    },
    loadPreferences: () => ({}),
    agents: { list: () => [{ id: 'run1', state: 'running' }] },
    awake: { status: () => ({ active: true }) },
    computerVideo: { answer: async () => ({ id: 'peer', sdp: 'v=0', width: 1600, height: 1000, scale: 1.6 }) },
  } as unknown as HandlerContext)
  const call = (name: string, ...args: unknown[]) =>
    methods[name]!.run(...(methods[name]!.args.parse(args) as unknown[]))
  return { call, computer, scales, state }
}

describe('computer handlers', () => {
  it('shows and changes the test device update only for a device that may change settings', async () => {
    const updates = { status: () => ({ automatic: true }), update: vi.fn(), rollBack: vi.fn(), start: vi.fn() }
    const host = setup('local', true, undefined, undefined, true, undefined, updates)
    expect(await host.call('testDevices.status')).toEqual({ installed: true, update: { automatic: true } })
    host.call('testDevices.setAutoUpdate', false)
    expect(host.state.get('test-devices:autoUpdate')).toBe(false)
    expect(updates.start).not.toHaveBeenCalled()
    host.call('testDevices.update')
    host.call('testDevices.rollBack')
    expect(updates.update).toHaveBeenCalledWith(true)
    expect(updates.rollBack).toHaveBeenCalledOnce()
    const other = setup('phone', false, undefined, undefined, false, undefined, updates)
    for (const method of ['testDevices.update', 'testDevices.rollBack'])
      expect(() => other.call(method)).toThrow(/Change settings/)
  })

  it('maps input from display video at the scale the video reports', async () => {
    const host = setup('local', true)
    await host.call('computer.grant', 't1', { observe: true, input: true })
    await host.call('computer.rtcOffer', 't1', 'v=0 '.repeat(10))
    expect(host.scales).toEqual([1.6])
  })

  it('lets a paired owner device read Locked Use, turn it off with Change settings, and turn it on only on the host', async () => {
    const paired = setup('laptop', false, undefined, () => true)
    expect(await paired.call('computer.lockedUse')).toEqual({ enabled: false })
    expect(() => paired.call('computer.lockedUseDisable')).toThrow(/Change settings over an encrypted connection/)
    expect(() => setup('phone', false).call('computer.lockedUse')).toThrow(/owner device/)
    // A device that may change settings turns it off from anywhere; turning it on asks macOS on the host itself.
    const settings = setup('laptop', true, undefined, () => true, false)
    await settings.call('computer.lockedUseDisable')
    expect(() => settings.call('computer.lockedUseEnable')).toThrow(/on the host itself/)
    await settings.call('computer.setGlobalPointer', true)
  })
  it('grants on the owning host with no setting to turn on, and refuses an unpaired device', async () => {
    const owner = setup('local', true)
    expect(await owner.call('computer.grant', 't1', { observe: true, input: true })).toMatchObject({
      target: { id: 'display:main' },
    })
    const remote = setup('phone', false)
    await expect(remote.call('computer.grant', 't1', { observe: true, input: true })).rejects.toThrow(/owner device/)
  })

  it('resets pointer defaults and revokes active sessions', async () => {
    const owner = setup('local', true)
    owner.call('computer.setGlobalPointer', true)
    await owner.call('computer.grant', 't1', { observe: true, input: true })
    await owner.call('computer.resetDefaults')
    expect(await owner.call('computer.status')).toMatchObject({ globalPointer: false })
    expect(owner.computer.session('t1')).toBeUndefined()
    const remote = setup('phone', false)
    await expect(remote.call('computer.resetDefaults')).rejects.toThrow(/Change settings over an encrypted connection/)
  })

  it('refuses to install over an active computer session', async () => {
    const owner = setup('local', true)
    await owner.call('computer.grant', 't1', { observe: true, input: true })
    await expect(owner.call('computer.installApps')).rejects.toThrow(/Stop computer use/)
  })

  it('lets a paired owner phone share a target, view it, take control, and stop without a second device grant', async () => {
    let paired = true
    const phone = setup('phone', false, undefined, () => paired)
    await phone.call('computer.grant', 't1', { observe: true, input: true })
    expect(await phone.call('computer.frame', 't1')).toMatchObject({ width: 100 })
    expect(phone.call('computer.takeControl', 't1')).toMatchObject({ controller: { kind: 'human', deviceId: 'phone' } })
    paired = false
    await expect(phone.call('computer.frame', 't1')).rejects.toThrow(/not granted/)
    paired = true
    phone.call('computer.revoke', 't1')
    expect(phone.computer.session('t1')).toBeUndefined()
    await expect(phone.call('computer.installApps')).rejects.toThrow(/on the host itself/)
  })

  it('lets a paired owner device watch and drive a thread’s computer, and refuses any other device', async () => {
    const owner = setup('local', true)
    await owner.call('computer.grant', 't1', { observe: true, input: true })
    const methods = (eligible: boolean) =>
      registerComputerHandlers({
        computer: owner.computer,
        host: {
          canAdministerIntegrations: () => false,
          callerIsLocal: () => false,
          browserDevice: () => 'phone',
          browserGrantEligible: () => eligible,
        },
        workspace: { getTask: () => ({}), getAppState: (_: string, fallback: unknown) => fallback },
        agents: { list: () => [{ id: 'run1', state: 'running' }] },
      } as unknown as HandlerContext)
    const call = (eligible: boolean, name: string, ...args: unknown[]) => {
      const handlers = methods(eligible)
      return handlers[name]!.run(...(handlers[name]!.args.parse(args) as unknown[]))
    }
    expect(await call(true, 'computer.frame', 't1')).toMatchObject({ width: 100 })
    expect(call(true, 'computer.takeControl', 't1')).toMatchObject({ controller: { kind: 'human', deviceId: 'phone' } })
    expect(call(true, 'computer.giveToAgent', 't1')).toMatchObject({ controller: { kind: 'agent', runId: 'run1' } })
    await expect(call(false, 'computer.frame', 't1')).rejects.toThrow(/not granted/)
  })

  it('never sends the agent-only accessibility text to a viewer frame', async () => {
    const owner = setup('local', true, 'SECRET-TREE 1 button Pay')
    await owner.call('computer.grant', 't1', { observe: true, input: false })
    const frame = await owner.call('computer.frame', 't1')
    expect(frame).toMatchObject({ width: 100, mimeType: 'image/png' })
    expect(JSON.stringify(frame)).not.toContain('SECRET-TREE')
    expect(frame).not.toHaveProperty('text')
  })
})

it('opens permission setup after installation and can reopen it without reinstalling', async () => {
  ocu.install.mockClear()
  ocu.setup.mockClear()
  const owner = setup('local', true)
  await expect(owner.call('computer.installApps')).resolves.toEqual({ version: '1.1.2' })
  expect(ocu.install).toHaveBeenCalledOnce()
  expect(ocu.setup).toHaveBeenCalledOnce()
  expect(ocu.install.mock.invocationCallOrder[0]).toBeLessThan(ocu.setup.mock.invocationCallOrder[0]!)
  await owner.call('computer.openSetup')
  expect(ocu.install).toHaveBeenCalledOnce()
  expect(ocu.setup).toHaveBeenCalledTimes(2)
  const phone = setup('phone', false)
  await expect(phone.call('computer.openSetup')).rejects.toThrow(/on the host itself/)
  expect(ocu.setup).toHaveBeenCalledTimes(2)
})

it('updates from any device that may change settings, and on the host itself when macOS will ask', async () => {
  ocu.install.mockClear()
  const appUpdate = { installedVersion: '1.1.7', supportedVersion: '1.1.8', updateAvailable: true, automatic: true }
  const updates = {
    swapping: false,
    status: () => appUpdate as Record<string, unknown>,
    update: vi.fn(async () => {}),
    rollBack: vi.fn(async () => {}),
    start: vi.fn(),
  }
  const phone = setup('phone', true, undefined, () => true, false, updates)
  expect(await phone.call('computer.status')).toMatchObject({ appUpdate })
  await phone.call('computer.installApps')
  expect(updates.update).toHaveBeenCalledWith(true)
  expect(ocu.install).not.toHaveBeenCalled()
  await phone.call('computer.rollBackApps')
  expect(updates.rollBack).toHaveBeenCalledOnce()
  updates.status = () => ({ ...appUpdate, approval: 'macOS asks again' })
  await expect(phone.call('computer.installApps')).rejects.toThrow(/on the host itself/)
  phone.call('computer.setAppAutoUpdate', false)
  expect(updates.start).not.toHaveBeenCalled()
  phone.call('computer.setAppAutoUpdate', true)
  expect(updates.start).toHaveBeenCalledOnce()
  expect(() =>
    setup('viewer', false, undefined, undefined, false, updates).call('computer.setAppAutoUpdate', true),
  ).toThrow()
  updates.swapping = true
  await expect(phone.call('computer.grant', 't1', { observe: true, input: true })).rejects.toThrow(/update to finish/)
})

it('lists computer access only for an owner and removes only the revoked thread', async () => {
  const owner = setup('local', true)
  await owner.call('computer.grant', 't1', { observe: true, input: true })
  await owner.call('computer.grant', 't2', { observe: true, input: true })
  expect(owner.call('computer.sessions')).toEqual(
    expect.arrayContaining([expect.objectContaining({ threadId: 't1' }), expect.objectContaining({ threadId: 't2' })]),
  )
  owner.call('computer.revoke', 't1')
  expect(owner.call('computer.sessions')).toEqual([expect.objectContaining({ threadId: 't2' })])
  expect(() => setup('viewer', false).call('computer.sessions')).toThrow(/Pair an owner/)
  expect(setup('phone', false, undefined, () => true).call('computer.sessions')).toEqual([])
})
