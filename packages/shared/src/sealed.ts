// A channel sealed to a host's own key, run inside whatever carries it (Ramu Link, another tunnel, a LAN), so whoever
// carries it sees ciphertext only. The device knows the host's public key beforehand; each connection adds fresh keys on
// both sides, so recorded traffic stays closed even if that key leaks later. Only the holder of the host's secret can
// read the first thing the device says, which is where it names itself, so no token ever reaches anyone in between.
// The device is authenticated inside the channel, as on any connection.
//
// Version 2 adds ML-KEM-768 to the X25519 of version 1: the device's hello carries a fresh ML-KEM key and the host's
// answer a secret for it, so traffic recorded today stays closed to a quantum computer that breaks X25519 later. Who
// the host is still rests on its X25519 key alone, which only matters to someone who can break that key during the
// connection. Hosts keep answering version 1 for older devices; `@ramu/client-runtime/sealed` decides when a device may
// use it.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
// The browser build on every runtime: the Node one declares its own `require`, which a bundle that has one rejects.
import { inflateSync } from 'fflate/browser'
import { KEM_CIPHERTEXT_BYTES, KEM_PUBLIC_BYTES, kemDecapsulate, kemEncapsulate, kemKeys } from '@ramu/shared/kem'

/** The WebSocket upgrade that carries the sealed channel. */
export const SEALED_PATH = '/sealed'
/** The newest version this code speaks. A host names it in every answer, inside the channel, whatever version that is. */
export const SEALED_VERSION = 2
export type SealedVersion = 1 | 2
/** The version byte and an X25519 key; version 2 adds the device's ML-KEM key, or the host's ciphertext for it. */
const X25519_END = 33

/** Bits of a frame's kind. Its payload is raw deflate, after the plain length as four bytes. */
export const SEALED_DEFLATE = 1
/** Its payload is a part of one message, and the next frame carries more of it. Sent only to a device that asked. */
export const SEALED_MORE = 2
/**
 * How much of a long message one frame carries, before it is compressed. A phone opens and inflates a frame on the
 * thread that also answers taps, so a long thread in one frame kept every tap waiting until all of it was read.
 */
export const SEALED_PART_BYTES = 96 * 1024

export function frameBytes(length: number, compressed: Uint8Array): Uint8Array {
  const framed = new Uint8Array(4 + compressed.length)
  new DataView(framed.buffer).setUint32(0, length)
  framed.set(compressed, 4)
  return framed
}

/**
 * Fewer bytes than this in a part that more follow are refused, so a message is never held as countless tiny ones.
 * Released apps refuse them, so `SEALED_PART_BYTES` never goes below it.
 */
const PART_MIN_BYTES = 1024

/** The bytes of a `SEALED_DEFLATE` payload, refusing one larger than `limit` or shorter than it states. */
export function inflateFrame(payload: Uint8Array, limit: number): Uint8Array {
  const length = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0)
  if (length > limit) throw new Error('A sealed message is too large')
  const bytes = inflateSync(payload.subarray(4), { out: new Uint8Array(length) })
  // Room was made for the stated length: a shorter one would hold memory that no limit counts.
  if (bytes.length !== length) throw new Error('A sealed message is not as long as it states')
  return bytes
}

/**
 * Puts messages back together from the frames of one connection, whose order the channel has proved. Takes each
 * frame's kind and payload and gives the message's bytes with its last frame, refusing one larger than `limit`.
 */
export function messageJoiner(limit: number): (kind: number, payload: Uint8Array) => Uint8Array | null {
  let parts: Uint8Array[] = []
  let length = 0
  return (kind, payload) => {
    const bytes = kind & SEALED_DEFLATE ? inflateFrame(payload, limit - length) : payload
    length += bytes.length
    if (length > limit) throw new Error('A sealed message is too large')
    if (kind & SEALED_MORE) {
      if (bytes.length < PART_MIN_BYTES) throw new Error('A part of a sealed message is too small')
      parts.push(bytes)
      return null
    }
    const before = parts
    const total = length
    parts = []
    length = 0
    if (!before.length) return bytes
    const whole = new Uint8Array(total)
    let at = 0
    for (const part of [...before, bytes]) {
      whole.set(part, at)
      at += part.length
    }
    return whole
  }
}

/** Whether a value can be a host's sealing key: 32 bytes as lower-case hex. */
export const isSealKey = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

/** One side of an open channel. Frames must be opened in the order they were sealed, as a WebSocket delivers them. */
export interface SealedChannel {
  /** `kind` is one byte the other side reads back, to tell how the payload is carried. */
  seal(payload: Uint8Array, kind?: number): Uint8Array
  /**
   * Throws for anything changed, replayed, reordered or not from the other side. The connection is then over: every
   * later frame is refused too, or whoever carries it could take one frame out and have the rest read as if whole.
   */
  open(frame: Uint8Array): { kind: number; payload: Uint8Array }
}

type Random = (bytes: number) => Uint8Array

function secretKey(random: Random): Uint8Array {
  const secret = random(32)
  if (secret.length !== 32) throw new Error('Secure random bytes are unavailable')
  return secret
}

export const sealPublicKey = (secret: Uint8Array): string => bytesToHex(x25519.getPublicKey(secret))

function agree(secret: Uint8Array, peer: Uint8Array): Uint8Array {
  const shared = x25519.getSharedSecret(secret, peer)
  if (shared.every((byte) => byte === 0)) throw new Error('Invalid sealing key')
  return shared
}

function direction(key: Uint8Array) {
  let count = 0
  return () => {
    const nonce = new Uint8Array(24)
    new DataView(nonce.buffer).setUint32(20, count)
    // Far past anything a connection carries; a repeated nonce must never happen.
    if (++count > 0xffff_fffe) throw new Error('The sealed connection has carried too much; reconnect')
    return xchacha20poly1305(key, nonce)
  }
}

function channel(sendKey: Uint8Array, receiveKey: Uint8Array): SealedChannel {
  const sending = direction(sendKey)
  const receiving = direction(receiveKey)
  let broken = false
  return {
    seal(payload, kind = 0) {
      const plain = new Uint8Array(payload.length + 1)
      plain[0] = kind
      plain.set(payload, 1)
      return sending().encrypt(plain)
    },
    open(frame) {
      if (broken) throw new Error('The sealed connection is over')
      broken = true
      const plain = receiving().decrypt(frame)
      broken = false
      return { kind: plain[0]!, payload: plain.subarray(1) }
    },
  }
}

function split(okm: Uint8Array) {
  return { fromDevice: okm.slice(0, 32), fromHost: okm.slice(32) }
}

function keysV1(es: Uint8Array, ee: Uint8Array, hostKey: string, deviceHello: Uint8Array, hostHello: Uint8Array) {
  const ikm = new Uint8Array([...es, ...ee])
  const info = utf8ToBytes(`ramu-sealed:1:${hostKey}:${bytesToHex(deviceHello)}:${bytesToHex(hostHello)}`)
  return split(hkdf(sha256, ikm, undefined, info, 64))
}

/** Three 32-byte secrets, and a transcript of the host's key and both hellos whole, the ML-KEM parts included. */
function keysV2(
  kem: Uint8Array,
  es: Uint8Array,
  ee: Uint8Array,
  hostKey: string,
  deviceHello: Uint8Array,
  hostHello: Uint8Array,
) {
  const ikm = new Uint8Array([...kem, ...es, ...ee])
  const info = utf8ToBytes(
    `ramu-sealed:2:${hostKey}:${bytesToHex(sha256(deviceHello))}:${bytesToHex(sha256(hostHello))}`,
  )
  return split(hkdf(sha256, ikm, undefined, info, 64))
}

/** The parts of a hello of exactly `version`, whose ML-KEM part is `kemBytes` long. */
function readHello(hello: Uint8Array, version: SealedVersion, kemBytes: number) {
  if (hello[0] !== version || hello.length !== X25519_END + (version === 2 ? kemBytes : 0))
    throw new Error('Unsupported sealed connection')
  return { key: hello.subarray(1, X25519_END), kem: hello.subarray(X25519_END) }
}

const hello = (version: SealedVersion, secret: Uint8Array, kem: Uint8Array = new Uint8Array()) =>
  new Uint8Array([version, ...x25519.getPublicKey(secret), ...kem])

/** The device's side: send `hello`, then `finish` with the host's answer. `random` must be cryptographically secure. */
export function sealedDevice(hostKey: string, random: Random, version: SealedVersion = SEALED_VERSION) {
  if (!isSealKey(hostKey)) throw new Error('Invalid sealing key')
  const secret = secretKey(random)
  const kem = version === 2 ? kemKeys(random) : null
  const mine = hello(version, secret, kem?.publicKey)
  return {
    hello: mine,
    finish(answer: Uint8Array): SealedChannel {
      const theirs = readHello(answer, version, KEM_CIPHERTEXT_BYTES)
      const es = agree(secret, hexToBytes(hostKey))
      const ee = agree(secret, theirs.key)
      const derived = kem
        ? keysV2(kemDecapsulate(theirs.kem, kem.secret), es, ee, hostKey, mine, answer)
        : keysV1(es, ee, hostKey, mine, answer)
      return channel(derived.fromDevice, derived.fromHost)
    },
  }
}

/** The host's side: its answer to a device's hello, in the version the device asked for, and the channel. */
export function sealedHost(hostSecret: Uint8Array, deviceHello: Uint8Array, random: Random) {
  const version: SealedVersion = deviceHello[0] === 2 ? 2 : 1
  const theirs = readHello(deviceHello, version, KEM_PUBLIC_BYTES)
  const secret = secretKey(random)
  const es = agree(hostSecret, theirs.key)
  const ee = agree(secret, theirs.key)
  const hostKey = sealPublicKey(hostSecret)
  if (version === 1) {
    const mine = hello(1, secret)
    const derived = keysV1(es, ee, hostKey, deviceHello, mine)
    return { hello: mine, channel: channel(derived.fromHost, derived.fromDevice) }
  }
  const { ciphertext, shared } = kemEncapsulate(theirs.kem, random)
  const mine = hello(2, secret, ciphertext)
  const derived = keysV2(shared, es, ee, hostKey, deviceHello, mine)
  return { hello: mine, channel: channel(derived.fromHost, derived.fromDevice) }
}

/**
 * Whether an address is on a network of the person's own (this computer, a home or office network, a VPN), where no
 * public tunnel stands in between. A device that paired before it could know a host's key learns it only from such an
 * address: learnt through a tunnel, it could be the tunnel's own. A `.ts.net` name over HTTPS may be a public Tailscale
 * Funnel, which plain HTTP never is.
 */
export function onOwnNetwork(address: string): boolean {
  const [, scheme, name] = /^([a-z]+):\/\/(\[[^\]]*\]|[^/:?#]+)/i.exec(address) ?? []
  const host = name?.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host) return false
  // Names the public internet never resolves: multicast DNS and the ones reserved for private networks.
  if (host === 'localhost' || /\.(local|internal|home\.arpa)$/.test(host)) return true
  if (host.endsWith('.ts.net')) return scheme!.toLowerCase() === 'http'
  if (host.includes(':')) return host === '::1' || /^(f[cd]|fe[89ab])[0-9a-f]*:/.test(host)
  if (!/^[\d.]+$/.test(host)) return !host.includes('.')
  return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
    host,
  )
}
