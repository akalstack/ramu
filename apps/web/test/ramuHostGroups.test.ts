import { describe, expect, it } from 'vitest'
import type { Computer } from '@ramu/shared/types'
import { hostGroupKeys, hostGroupOpen, keepHostGroupsOpen, ramuHosts } from '../src/ramu/hostGroups'

const computer = (id: string, status: Computer['status'] = 'connected'): Computer =>
  ({ id, name: id, local: id === 'local', url: null, status }) as Computer

describe('ramuHosts', () => {
  it('lists the window’s own host first, then the other connected hosts in their order', () => {
    const hosts = ramuHosts([computer('b'), computer('local'), computer('c')], 'local', 'b')
    expect(hosts.map((host) => host.id)).toEqual(['local', 'b', 'c'])
  })

  it('leaves out hosts that are not connected, but keeps the host on screen', () => {
    const hosts = ramuHosts(
      [computer('local'), computer('away', 'offline'), computer('shown', 'connecting')],
      'local',
      'shown',
    )
    expect(hosts.map((host) => host.id)).toEqual(['local', 'shown'])
  })

  it('gives one group when only one host is reachable, so the list keeps its single-host form', () => {
    expect(ramuHosts([computer('local'), computer('b', 'offline')], 'local', 'local')).toHaveLength(1)
  })
})

describe('hostGroupOpen', () => {
  const quiet = { shown: false, needsYou: false }
  it('opens the host on screen and any host that needs the person, and closes a quiet other host', () => {
    expect(hostGroupOpen([], 'a', { shown: true, needsYou: false })).toBe(true)
    expect(hostGroupOpen([], 'a', { shown: false, needsYou: true })).toBe(true)
    expect(hostGroupOpen([], 'a', quiet)).toBe(false)
  })

  it('keeps the person’s own choice per host over the default', () => {
    const { opened, closed } = hostGroupKeys('a')
    expect(hostGroupOpen([opened], 'a', quiet)).toBe(true)
    expect(hostGroupOpen([closed], 'a', { shown: true, needsYou: true })).toBe(false)
    expect(hostGroupOpen([hostGroupKeys('b').opened], 'a', quiet)).toBe(false)
  })
})

describe('keepHostGroupsOpen', () => {
  it('pins open the hosts the person has not chosen for, leaving their own choices alone', () => {
    const { closed } = hostGroupKeys('b')
    const added = keepHostGroupsOpen([closed], ['a', 'b'])
    expect(added).toEqual([hostGroupKeys('a').opened])
    expect(hostGroupOpen(added, 'a', { shown: false, needsYou: false })).toBe(true)
  })
})
