import { describe, expect, it, vi } from 'vitest'
import { deletedThread, findThreadHost } from '../src/threadHosts'

const hosts = [
  { id: 'here', reachable: true },
  { id: 'linked', reachable: true },
]

const no = async () => false

describe('findThreadHost', () => {
  it('takes the message’s own host without asking the others', async () => {
    const has = vi.fn(async () => true)
    expect(await findThreadHost(hosts, has, no)).toEqual({ host: 'here' })
    expect(has).toHaveBeenCalledTimes(1)
  })

  it('finds a thread an agent started on a linked host', async () => {
    expect(await findThreadHost(hosts, async (host) => host === 'linked', no)).toEqual({ host: 'linked' })
  })

  it('says deleted only when every host answered and its own says it deleted it', async () => {
    expect(await findThreadHost(hosts, no, async () => true)).toBe('deleted')
    // No host has it, and none says that it deleted it.
    expect(await findThreadHost(hosts, no, no)).toBe('missing')
    expect(await findThreadHost(hosts, no, () => Promise.reject(new Error('offline')))).toBe('missing')
    expect(await findThreadHost([hosts[0]!, { id: 'off', reachable: false }], no, no)).toBe('unreachable')
    expect(
      await findThreadHost(
        hosts,
        async (host) => {
          if (host === 'linked') throw new Error('offline')
          return false
        },
        no,
      ),
    ).toBe('unreachable')
  })
})

describe('deletedThread', () => {
  it('goes by the host’s own record, and knows nothing on a host from before it kept one', async () => {
    expect(await deletedThread(async () => ({ project: true }), 't')).toEqual({ project: true })
    expect(await deletedThread(async () => null, 't')).toBe(null)
    expect(await deletedThread(() => Promise.reject(new Error('Unknown method tasks.deleted')), 't')).toBe(null)
    await expect(deletedThread(() => Promise.reject(new Error('offline')), 't')).rejects.toThrow('offline')
  })
})
