import { describe, expect, it } from 'vitest'
import type { Computer } from '@ramu/shared/types'
import { ramuHosts } from '../src/navigation/hostGroups'

const computer = (id: string, status: Computer['status'] = 'connected'): Computer =>
  ({ id, name: id, local: id === 'local', url: null, status }) as Computer

describe('ramuHosts', () => {
  it('lists the window’s own host first, then the other hosts in their order', () => {
    const hosts = ramuHosts([computer('b'), computer('local'), computer('c')], 'local')
    expect(hosts.map((host) => host.id)).toEqual(['local', 'b', 'c'])
  })

  it('keeps an offline host, so its chat can show what it last knew', () => {
    const hosts = ramuHosts([computer('local'), computer('away', 'offline')], 'local')
    expect(hosts.map((host) => host.id)).toEqual(['local', 'away'])
  })
})
