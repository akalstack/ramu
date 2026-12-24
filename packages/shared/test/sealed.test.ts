import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { onOwnNetwork, sealedDevice, sealedHost, sealPublicKey, type SealedVersion } from '../src/sealed'

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const bytes = (value: string) => new TextEncoder().encode(value)

function open(version: SealedVersion = 2) {
  const secret = random(32)
  const device = sealedDevice(sealPublicKey(secret), random, version)
  const host = sealedHost(secret, device.hello, random)
  return { device: device.finish(host.hello), host: host.channel }
}

describe.each([1, 2] as const)('a channel sealed to a host key, version %i', (version) => {
  it('carries each side’s words to the other, and nothing readable in between', () => {
    const { device, host } = open(version)
    const frame = device.seal(bytes('Bearer secret-token'))
    expect(text(frame)).not.toContain('secret-token')
    expect(text(host.open(frame).payload)).toBe('Bearer secret-token')
    const answer = host.open(device.seal(bytes('again'), 1))
    expect([answer.kind, text(answer.payload)]).toEqual([1, 'again'])
    expect(text(device.open(host.seal(bytes('hello'))).payload)).toBe('hello')
  })

  it('opens nothing for a host that does not hold the key the device knows', () => {
    const device = sealedDevice(sealPublicKey(random(32)), random, version)
    const impostor = sealedHost(random(32), device.hello, random)
    const channel = device.finish(impostor.hello)
    expect(() => impostor.channel.open(channel.seal(bytes('token')))).toThrow()
    expect(() => channel.open(impostor.channel.seal(bytes('hi')))).toThrow()
  })

  it('refuses a changed, replayed or reordered frame, and its own words sent back', () => {
    const changed = open(version)
    const frame = changed.device.seal(bytes('run it'))
    frame[0]! ^= 1
    expect(() => changed.host.open(frame)).toThrow()

    const replayed = open(version)
    const once = replayed.device.seal(bytes('run it'))
    replayed.host.open(once)
    expect(() => replayed.host.open(once)).toThrow()

    const reordered = open(version)
    reordered.device.seal(bytes('first'))
    expect(() => reordered.host.open(reordered.device.seal(bytes('second')))).toThrow()

    const reflected = open(version)
    expect(() => reflected.device.open(reflected.device.seal(bytes('mine')))).toThrow()
  })

  it('stays closed after a refused frame, so no frame can be taken out from between the others', () => {
    const { device, host } = open(version)
    const [first, second, third] = ['do ', 'not ', 'delete it'].map((part) => host.seal(bytes(part)))
    expect(text(device.open(first!).payload)).toBe('do ')
    expect(() => device.open(flip(second!, 0))).toThrow()
    expect(() => device.open(second!)).toThrow('over')
    expect(() => device.open(third!)).toThrow('over')
  })

  it('refuses a hello it does not understand', () => {
    expect(() => sealedHost(random(32), new Uint8Array(33), random)).toThrow('Unsupported')
    expect(() => sealedHost(random(32), new Uint8Array(5), random)).toThrow('Unsupported')
    expect(() => sealedDevice('not a key', random)).toThrow('Invalid sealing key')
  })
})

/** Changes one bit of a copy. */
const flip = (from: Uint8Array, at: number) => {
  const copy = from.slice()
  copy[at]! ^= 1
  return copy
}

describe('the hybrid exchange', () => {
  const secret = random(32)
  const hostKey = sealPublicKey(secret)

  it('sends an ML-KEM key one way and a ciphertext the other, beside the X25519 keys', () => {
    const device = sealedDevice(hostKey, random)
    const host = sealedHost(secret, device.hello, random)
    expect([device.hello[0], device.hello.length]).toEqual([2, 1 + 32 + 1184])
    expect([host.hello[0], host.hello.length]).toEqual([2, 1 + 32 + 1088])
  })

  it('opens nothing once any part of either hello changed on the way', () => {
    // The version byte, the X25519 key, and the start and end of the ML-KEM part.
    for (const at of [1, 20, 33, 600, 1216]) {
      const device = sealedDevice(hostKey, random)
      let host: ReturnType<typeof sealedHost>
      try {
        host = sealedHost(secret, flip(device.hello, at), random)
      } catch {
        continue // No longer a valid ML-KEM key.
      }
      const channel = device.finish(host.hello)
      expect(() => host.channel.open(channel.seal(bytes('token'))), `device hello ${at}`).toThrow()
      expect(() => channel.open(host.channel.seal(bytes('hi'))), `device hello ${at}`).toThrow()
    }
    for (const at of [1, 20, 33, 600, 1120]) {
      const device = sealedDevice(hostKey, random)
      const host = sealedHost(secret, device.hello, random)
      // ML-KEM does not fail on a changed ciphertext, it gives another secret; the channel is what must not open.
      const channel = device.finish(flip(host.hello, at))
      expect(() => host.channel.open(channel.seal(bytes('token'))), `host hello ${at}`).toThrow()
      expect(() => channel.open(host.channel.seal(bytes('hi'))), `host hello ${at}`).toThrow()
    }
  })

  it('refuses hellos cut short, too long or passed off as the other version', () => {
    const device = sealedDevice(hostKey, random)
    const { hello } = device
    const answer = sealedHost(secret, hello, random).hello
    const longer = (from: Uint8Array) => new Uint8Array([...from, 0])
    const as = (version: number, from: Uint8Array) => new Uint8Array([version, ...from.slice(1)])
    for (const wrong of [
      hello.slice(0, 33),
      hello.slice(0, -1),
      longer(hello),
      as(1, hello),
      as(3, hello),
      as(2, sealedDevice(hostKey, random, 1).hello),
    ])
      expect(() => sealedHost(secret, wrong, random)).toThrow('Unsupported')
    for (const wrong of [answer.slice(0, 33), answer.slice(0, -1), longer(answer), as(1, answer.slice(0, 33))])
      expect(() => device.finish(wrong)).toThrow('Unsupported')
    // An older device is not answered in version 2 either.
    expect(() => sealedDevice(hostKey, random, 1).finish(answer)).toThrow('Unsupported')
  })

  it('answers a replayed hello with keys whoever replays it cannot know', () => {
    const device = sealedDevice(hostKey, random)
    const first = sealedHost(secret, device.hello, random)
    const again = sealedHost(secret, device.hello, random)
    const asked = device.finish(first.hello).seal(bytes('Bearer token'))
    expect(text(first.channel.open(asked).payload)).toBe('Bearer token')
    expect(() => again.channel.open(asked)).toThrow()
  })

  it('needs both secrets: neither the X25519 ones nor the ML-KEM one alone opens it', () => {
    // Two exchanges with every X25519 key the same and only the ML-KEM randomness different.
    const fixed = (kem: number) => (length: number) => new Uint8Array(length).fill(length === 32 ? 7 : kem)
    const [one, two] = [sealedDevice(hostKey, fixed(1)), sealedDevice(hostKey, fixed(2))]
    expect(one.hello.slice(0, 33)).toEqual(two.hello.slice(0, 33))
    const host = sealedHost(secret, one.hello, random)
    expect(() => host.channel.open(two.finish(host.hello).seal(bytes('token')))).toThrow()
    // And the same ML-KEM exchange with another host key.
    const other = sealedHost(random(32), one.hello, random)
    expect(() => other.channel.open(one.finish(other.hello).seal(bytes('token')))).toThrow()
  })

  it('opens connections in a few milliseconds and keeps nothing large for them', () => {
    const run = () => {
      const device = sealedDevice(hostKey, random)
      return device.finish(sealedHost(secret, device.hello, random).hello)
    }
    for (let i = 0; i < 20; i++) run()
    const started = performance.now()
    for (let i = 0; i < 50; i++) run()
    // About 3 ms on a laptop for both sides together; the bound only catches something badly wrong.
    expect((performance.now() - started) / 50).toBeLessThan(100)
  })
})

it('speaks version 1 byte for byte as released apps do', () => {
  // Made by v1.1.0-rc.8 with these random sources.
  const hex = (value: Uint8Array) => Buffer.from(value).toString('hex')
  const fixed = (seed: number) => (length: number) => new Uint8Array(length).fill(seed)
  const device = sealedDevice(sealPublicKey(fixed(1)(32)), fixed(2), 1)
  const host = sealedHost(fixed(1)(32), device.hello, fixed(3))
  expect(hex(device.hello)).toBe('01ce8d3ad1ccb633ec7b70c17814a5c76ecd029685050d344745ba05870e587d59')
  expect(hex(host.hello)).toBe('015dfedd3b6bd47f6fa28ee15d969d5bb0ea53774d488bdaf9df1c6e0124b3ef22')
  expect(hex(device.finish(host.hello).seal(bytes('hello')))).toBe('8f64cf8814fc8658add2bd77c76de1628e693e42323a')
  expect(hex(host.channel.seal(bytes('hi'), 1))).toBe('deb8f6b9409f8219937a701af8407fd81d3785')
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
    'http://studio.tail1234.ts.net:7788',
    'http://studio.home.arpa:7788',
  ])
    expect(onOwnNetwork(near), near).toBe(true)
  for (const far of [
    'https://ramu-abc.akalstack.com',
    'https://studio.example.net',
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://100.128.0.1',
    'https://10.example.com',
    // Tailscale Funnel answers here for anyone.
    'https://studio.tail1234.ts.net',
    'http://[2606:4700::1]',
    'not an address',
  ])
    expect(onOwnNetwork(far), far).toBe(false)
})
