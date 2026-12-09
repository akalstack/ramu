import { describe, expect, it } from 'vitest'
import type { Computer } from '@ramu/shared/types'
import { moveHost, ramuHosts } from '../src/navigation/hostGroups'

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

describe('ramuHosts with a saved order', () => {
  it('follows the order the person dragged the hosts into', () => {
    const hosts = ramuHosts([computer('local'), computer('b'), computer('c')], 'local', ['c', 'local', 'b'])
    expect(hosts.map((host) => host.id)).toEqual(['c', 'local', 'b'])
  })

  it('puts a host the order does not name yet at the end', () => {
    const hosts = ramuHosts([computer('local'), computer('b'), computer('new')], 'local', ['b', 'local'])
    expect(hosts.map((host) => host.id)).toEqual(['b', 'local', 'new'])
  })

  it('skips a host in the order that is no longer paired', () => {
    const hosts = ramuHosts([computer('local'), computer('b')], 'local', ['gone', 'b', 'local'])
    expect(hosts.map((host) => host.id)).toEqual(['b', 'local'])
  })
})

describe('moveHost', () => {
  it('moves a host to the place of the one it was dropped on', () => {
    expect(moveHost(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
    expect(moveHost(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
  })

  it('leaves the order alone when dropped on itself or an unknown host', () => {
    expect(moveHost(['a', 'b'], 'a', 'a')).toEqual(['a', 'b'])
    expect(moveHost(['a', 'b'], 'a', 'x')).toEqual(['a', 'b'])
  })
})
