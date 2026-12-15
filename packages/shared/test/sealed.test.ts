import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { onOwnNetwork, sealedDevice, sealedHost, sealPublicKey } from '../src/sealed'

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const bytes = (value: string) => new TextEncoder().encode(value)

function open() {
  const secret = random(32)
  const device = sealedDevice(sealPublicKey(secret), random)
  const host = sealedHost(secret, device.hello, random)
  return { device: device.finish(host.hello), host: host.channel }
}

describe('a channel sealed to a host key', () => {
  it('carries each side’s words to the other, and nothing readable in between', () => {
    const { device, host } = open()
    const frame = device.seal(bytes('Bearer secret-token'))
    expect(text(frame)).not.toContain('secret-token')
    expect(text(host.open(frame).payload)).toBe('Bearer secret-token')
    const answer = host.open(device.seal(bytes('again'), 1))
    expect([answer.kind, text(answer.payload)]).toEqual([1, 'again'])
    expect(text(device.open(host.seal(bytes('hello'))).payload)).toBe('hello')
  })

  it('opens nothing for a host that does not hold the key the device knows', () => {
    const device = sealedDevice(sealPublicKey(random(32)), random)
    const impostor = sealedHost(random(32), device.hello, random)
    const channel = device.finish(impostor.hello)
    expect(() => impostor.channel.open(channel.seal(bytes('token')))).toThrow()
    expect(() => channel.open(impostor.channel.seal(bytes('hi')))).toThrow()
  })

  it('refuses a changed, replayed or reordered frame, and its own words sent back', () => {
    const changed = open()
    const frame = changed.device.seal(bytes('run it'))
    frame[0]! ^= 1
    expect(() => changed.host.open(frame)).toThrow()

    const replayed = open()
    const once = replayed.device.seal(bytes('run it'))
    replayed.host.open(once)
    expect(() => replayed.host.open(once)).toThrow()

    const reordered = open()
    reordered.device.seal(bytes('first'))
    expect(() => reordered.host.open(reordered.device.seal(bytes('second')))).toThrow()

    const reflected = open()
    expect(() => reflected.device.open(reflected.device.seal(bytes('mine')))).toThrow()
  })

  it('refuses a hello it does not understand', () => {
    expect(() => sealedHost(random(32), new Uint8Array(33), random)).toThrow('Unsupported')
    expect(() => sealedHost(random(32), new Uint8Array(5), random)).toThrow('Unsupported')
    expect(() => sealedDevice('not a key', random)).toThrow('Invalid sealing key')
  })
})

it('learns a host key only from the person’s own network, never through a public address', () => {
  for (const near of [
    'http://192.168.1.5:7788',
    'http://10.0.0.2:7788',
    'http://172.20.0.2',
    'http://100.100.1.1:7788',
    'http://127.0.0.1:7788',
    'http://[fd7a:115c:a1e0::1]:7788',
    'http://[::1]',
    'http://studio.local:7788',
    'https://studio.tail1234.ts.net',
  ])
    expect(onOwnNetwork(near), near).toBe(true)
  for (const far of [
    'https://ramu-abc.akalstack.com',
    'https://studio.example.net',
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://100.128.0.1',
    'https://10.example.com',
    'http://[2606:4700::1]',
    'not an address',
  ])
    expect(onOwnNetwork(far), far).toBe(false)
})
