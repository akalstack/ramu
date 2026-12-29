import { describe, expect, it } from 'vitest'
import { followHostName, looksAutoNamed, rowHostName, shortHostName } from '../src/hostLabel'

describe('shortHostName', () => {
  it('keeps the first label of a network name', () => {
    expect(shortHostName('ip-10-10-198-76.ap-southeast-1.compute.internal')).toBe('ip-10-10-198-76')
    expect(shortHostName('Ahmads-mini-m4.local')).toBe('Ahmads-mini-m4')
  })
  it('leaves a typed name or an address as it is', () => {
    expect(shortHostName('Mac mini')).toBe('Mac mini')
    expect(shortHostName('Build box v2.1 (office)')).toBe('Build box v2.1 (office)')
    expect(shortHostName('127.0.0.1')).toBe('127.0.0.1')
    expect(shortHostName('studio')).toBe('studio')
    expect(shortHostName('v1.2')).toBe('v1.2')
    expect(shortHostName('box.tailnet.ts.net')).toBe('box')
  })
})

describe('looksAutoNamed', () => {
  it('spots names nobody chose', () => {
    for (const name of ['ip-172-31-5-9', 'ip-10-0-0-12.ec2.internal', '10.0.0.5', 'fe80::1', 'localhost', ' '])
      expect(looksAutoNamed(name)).toBe(true)
    for (const name of ['Build box', 'studio', 'ip-box', 'v1.2']) expect(looksAutoNamed(name)).toBe(false)
  })
})

it('names a host in a mixed list by what it is called, else by what the device lists it as', () => {
  expect(rowHostName({ name: 'This host', ownName: 'studio.local' })).toBe('studio')
  expect(rowHostName({ name: 'This host', ownName: ' ' })).toBe('This host')
  expect(rowHostName({ name: 'build-box.example.internal' })).toBe('build-box')
})

describe('followHostName', () => {
  it('takes the account listing over the host’s own name unless renamed on this device', () => {
    expect(followHostName({ name: 'ip-172-31-5-9', named: false }, { own: 'box', listed: 'Build box' })).toEqual({
      name: 'Build box',
      named: false,
    })
    expect(followHostName({ name: 'old', named: false }, { own: 'Build box' })).toEqual({
      name: 'Build box',
      named: false,
    })
    expect(followHostName({ name: 'Mine', named: true }, { own: 'Build box', listed: 'Build box' })).toEqual({
      name: 'Mine',
      named: true,
    })
  })

  it('leaves a save alone while neither name is known', () => {
    const saved = { name: 'Studio' }
    expect(followHostName(saved, { copies: ['studio.local'] })).toBe(saved)
  })

  it('reads an older save as renamed only when its name is none the host went by', () => {
    // Copied at pairing: the host's own name then, the address's hostname, or a generated name.
    expect(followHostName({ name: 'studio' }, { own: 'studio' })).toEqual({ name: 'studio', named: false })
    expect(followHostName({ name: '100.64.0.2' }, { own: 'Studio', copies: ['100.64.0.2'] })).toEqual({
      name: 'Studio',
      named: false,
    })
    expect(followHostName({ name: 'ip-172-31-5-9' }, { own: 'Build box' })).toEqual({
      name: 'Build box',
      named: false,
    })
    expect(followHostName({ name: 'My server' }, { own: 'Build box', copies: ['10.0.0.5'] })).toEqual({
      name: 'My server',
      named: true,
    })
  })
})
