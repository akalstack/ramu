import { describe, expect, it, vi } from 'vitest'
import { parsePairInput } from '@ramu/contracts'
import { linkDirection, linkNamedHost, unlinkDirection, type LinkTransport } from '../src/hostLinkFlow'
import type { AgentHostSummary } from '../src/types'

const link = (over: Partial<AgentHostSummary> = {}): AgentHostSummary => ({
  id: 'link',
  name: 'Mini',
  address: 'http://10.0.0.2:7788',
  deviceId: 'dev',
  expiresAt: null,
  addedAt: 1,
  ...over,
})
const mini = { id: 'mini', name: 'Mini', url: 'http://10.0.0.2:7788', status: 'online' }
const from = { id: 'mac', name: 'MacBook' }
const fail = (message: string) => () => {
  throw new Error(message)
}

/** Answers calls by `host method`; every call is recorded in order. */
function hosts(answers: Record<string, (...args: unknown[]) => unknown>) {
  const calls: string[] = []
  const transport: LinkTransport = {
    call: (async (host: string, method: string, ...args: unknown[]) => {
      calls.push(`${host} ${method}`)
      const answer = answers[`${host} ${method}`]
      if (!answer) throw new Error(`unexpected ${host} ${method}`)
      return answer(...args)
    }) as LinkTransport['call'],
    onLinkCode: () => () => {},
  }
  return { calls, transport }
}
const offer = {
  offerId: 'o',
  code: 'CODE',
  urls: [{ url: 'http://127.0.0.1:7788' }, { url: 'http://192.168.1.5:7788' }],
}

describe('linkDirection', () => {
  it('links only the direction asked for, trying the next address when one does not answer', async () => {
    const add = vi.fn((address: unknown) => {
      if (address === 'http://192.168.1.5:7788') throw new Error('Could not connect')
      return [link()]
    })
    const { calls, transport } = hosts({
      'mac network.agentHosts': () => [],
      'mini network.status': () => ({ devices: [] }),
      'mini network.pair': () => offer,
      'mac network.addAgentHost': add,
    })
    await expect(
      linkDirection({ transport, from, to: { name: 'Mini', computer: mini }, onProgress: () => {} }),
    ).resolves.toHaveLength(1)
    expect(add.mock.calls.map(([address]) => address)).toEqual(['http://192.168.1.5:7788', 'http://10.0.0.2:7788'])
    expect(calls.some((call) => call === 'mini network.addAgentHost')).toBe(false)
  })

  it('keeps a link that works, and makes one again that the other host no longer holds', async () => {
    const answers = {
      'mac network.agentHosts': () => [link()],
      'mini network.status': () => ({ devices: [{ id: 'dev', name: 'MacBook (agents)', kind: 'host' }] }),
      'mini network.pair': () => offer,
      'mac network.addAgentHost': () => [link({ deviceId: 'new' })],
    }
    const options = { from, to: { name: 'Mini', computer: mini }, onProgress: () => {} }
    const works = hosts(answers)
    await linkDirection({ transport: works.transport, ...options })
    expect(works.calls).not.toContain('mini network.pair')

    const gone = hosts({ ...answers, 'mini network.status': () => ({ devices: [] }) })
    const [made] = await linkDirection({ transport: gone.transport, ...options })
    expect(made!.deviceId).toBe('new')
  })

  it('hands over the host’s key with the address, and only the address to a host that reads no links', async () => {
    const key = 'c'.repeat(64)
    const keyed = { ...offer, code: 'ABCDE-FGHJK', expiresAt: Date.now() + 60_000, sealKey: key }
    const run = async (add: (address: unknown) => unknown) => {
      const called = vi.fn(add)
      const { transport } = hosts({
        'mac network.agentHosts': () => [],
        'mini network.status': () => ({ devices: [] }),
        'mini network.pair': () => keyed,
        'mini network.cancelOffer': () => true,
        'mac network.addAgentHost': called,
      })
      const done = linkDirection({ transport, from, to: { name: 'Mini', computer: mini }, onProgress: () => {} })
      await done.catch(() => {})
      return { done, addresses: called.mock.calls.map(([address]) => String(address)) }
    }
    const now = await run(() => [link()])
    expect(parsePairInput(now.addresses[0]!)).toMatchObject({ url: 'http://192.168.1.5:7788', key })

    const older = await run((address) => {
      if (!String(address).startsWith('http'))
        throw new Error('Enter the host’s address, such as http://100.64.0.2:7788.')
      return [link()]
    })
    expect(older.addresses[1]).toBe('http://192.168.1.5:7788')
    // Any other refusal is final: the code is never tried again without the key.
    const refused = await run(() => {
      throw new Error('That pairing code is wrong, already used or expired')
    })
    await expect(refused.done).rejects.toThrow(/wrong/)
    expect(refused.addresses).toHaveLength(1)
  })

  it('names the host that failed and takes back the unused code', async () => {
    const { calls, transport } = hosts({
      'mac network.agentHosts': () => [],
      'mini network.status': fail('needs the settings permission'),
      'mini network.pair': () => offer,
      'mini network.cancelOffer': () => true,
      'mac network.addAgentHost': fail('Could not connect'),
    })
    await expect(
      linkDirection({ transport, from, to: { name: 'Mini', computer: mini }, onProgress: () => {} }),
    ).rejects.toMatchObject({ linkHost: 'Mini' })
    expect(calls.at(-1)).toBe('mini network.cancelOffer')
  })
})

describe('linkNamedHost', () => {
  const run = async (alsoBack: boolean) => {
    const { calls, transport } = hosts({
      'mac account.hosts': () => [],
      'mac network.agentHosts': () => [],
      'mac network.status': () => ({ devices: [] }),
      'mini network.status': () => ({ devices: [] }),
      'mini network.pair': () => offer,
      'mac network.addAgentHost': () => [link()],
      'mini network.agentHosts': fail('needs the settings permission'),
    })
    const failed = vi.fn()
    await linkNamedHost({
      transport,
      from: { ...from, status: 'online' },
      name: 'mini',
      hosts: [mini, { ...from, status: 'online' }],
      alsoBack,
      onBackFailed: failed,
      onProgress: () => {},
    })
    return { calls, failed }
  }

  it('never links the other direction on its own', async () => {
    const { calls } = await run(false)
    expect(calls).toContain('mac network.addAgentHost')
    expect(calls).not.toContain('mini network.agentHosts')
  })

  it('still succeeds when only the chosen way back fails, and says which one did', async () => {
    const { failed } = await run(true)
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ linkHost: 'Mini' }), 'Mini')
  })
})

describe('unlinkDirection', () => {
  it('ends the side being viewed even when the other host refuses', async () => {
    const sender = hosts({ 'mac network.forgetAgentHost': () => [], 'mini network.revoke': fail('offline') })
    await unlinkDirection({ transport: sender.transport, viewed: 'from', from: 'mac', to: 'mini', link: link() })
    const receiver = hosts({
      'mini network.revokeAgentHost': () => ({}),
      'mac network.forgetAgentHost': fail('refused'),
    })
    await unlinkDirection({
      transport: receiver.transport,
      viewed: 'to',
      from: 'mac',
      to: 'mini',
      link: link(),
      devices: [{ id: 'dev', name: 'MacBook', kind: 'host' } as never],
    })
    expect(receiver.calls[0]).toBe('mini network.revokeAgentHost')
  })

  it('fails when the side being viewed could not end it', async () => {
    const { transport } = hosts({ 'mac network.forgetAgentHost': fail('busy') })
    await expect(unlinkDirection({ transport, viewed: 'from', from: 'mac', link: link() })).rejects.toThrow('busy')
  })
})
