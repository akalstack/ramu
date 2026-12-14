import { describe, expect, it, vi } from 'vitest'
import { findThreadHost } from '../src/threadHosts'

const hosts = [
  { id: 'here', reachable: true },
  { id: 'linked', reachable: true },
]

describe('findThreadHost', () => {
  it('takes the message’s own host without asking the others', async () => {
    const has = vi.fn(async () => true)
    expect(await findThreadHost(hosts, has)).toEqual({ host: 'here' })
    expect(has).toHaveBeenCalledTimes(1)
  })

  it('finds a thread an agent started on a linked host', async () => {
    expect(await findThreadHost(hosts, async (host) => host === 'linked')).toEqual({ host: 'linked' })
  })

  it('says deleted only when every host answered', async () => {
    expect(await findThreadHost(hosts, async () => false)).toBe('deleted')
    expect(await findThreadHost([hosts[0]!, { id: 'off', reachable: false }], async () => false)).toBe('unreachable')
    expect(
      await findThreadHost(hosts, async (host) => {
        if (host === 'linked') throw new Error('offline')
        return false
      }),
    ).toBe('unreachable')
  })
})
