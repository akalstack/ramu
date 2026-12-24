import { expect, it } from 'vitest'
import {
  deviceProofKey,
  hostProof,
  hostSealProof,
  learnedRoutes,
  MAX_LEARNED_ROUTES,
  verifyHost,
} from '../src/hostProof'

it('keeps a mesh route even when VM interfaces exhaust the route budget', () => {
  const bridges = Array.from({ length: 12 }, (_, i) => `http://192.168.${i}.1:7788`)
  const result = learnedRoutes([...bridges, 'http://100.99.224.30:7788'])
  expect(result).toHaveLength(MAX_LEARNED_ROUTES)
  expect(result[0]).toBe('http://100.99.224.30:7788')
  expect(result).toContain(bridges[0])
})

it('keeps a tunnel’s https address first, ahead of mesh and local routes', () => {
  const bridges = Array.from({ length: 12 }, (_, i) => `http://192.168.${i}.1:7788`)
  const result = learnedRoutes([...bridges, 'http://100.99.224.30:7788', 'https://ramu.example.com'])
  expect(result.slice(0, 2)).toEqual(['https://ramu.example.com', 'http://100.99.224.30:7788'])
})

it('stores only canonical HTTP origins without credentials, paths, queries or fragments', () => {
  expect(
    learnedRoutes([
      'https://HOST:443/',
      'https://host',
      'http://user:secret@host',
      'http://host/path',
      'https://host?token=x',
      'ftp://host',
      'http://[fd00::1]:7788',
      null,
    ]),
  ).toEqual(['https://host', 'http://[fd00::1]:7788'])
})

const answer = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body })
const ask = (token: string, body: (challenge: string) => unknown) => {
  const challenge = 'c'.repeat(24)
  return verifyHost({ fetch: answer(body(challenge)), baseUrl: 'http://host', deviceId: 'd', token, challenge })
}

it('verifies a host that answers for the renewed token this device holds, not only for the current one', async () => {
  const current = deviceProofKey('current-token')
  const renewed = deviceProofKey('renewed-token')
  const body = (challenge: string) => ({
    hostId: 'h',
    proof: hostProof(current, 'h', challenge),
    alternates: [hostProof(renewed, 'h', challenge)],
  })
  expect((await ask('current-token', body)).state).toBe('verified')
  expect((await ask('renewed-token', body)).state).toBe('verified')
  expect((await ask('another-token', body)).state).toBe('mismatch')
})

it('believes a sealing key only with the host’s own proof of it, so a relay cannot put in another', async () => {
  const sealKey = 'a'.repeat(64)
  const planted = 'b'.repeat(64)
  const current = deviceProofKey('current-token')
  const renewed = deviceProofKey('renewed-token')
  const told =
    (key: string, proven = true) =>
    async (token: string) => {
      const result = await ask(token, (challenge) => ({
        hostId: 'h',
        proof: hostProof(current, 'h', challenge),
        alternates: [hostProof(renewed, 'h', challenge)],
        sealKey: key,
        ...(proven
          ? { sealProofs: [current, renewed].map((held) => hostSealProof(held, 'h', challenge, sealKey)) }
          : {}),
      }))
      return result.state === 'verified' ? result.sealKey : result.state
    }
  expect(await told(sealKey)('current-token')).toBe(sealKey)
  expect(await told(sealKey)('renewed-token')).toBe(sealKey)
  expect(await told(planted)('current-token')).toBeUndefined()
  expect(await told(sealKey, false)('current-token')).toBeUndefined()
})

it('ignores malformed alternates and never reads more than a few', async () => {
  const key = deviceProofKey('mine')
  const many = (challenge: string) => ({
    hostId: 'h',
    proof: 'nope',
    alternates: [1, null, 'x', 'y', hostProof(key, 'h', challenge)],
  })
  expect((await ask('mine', many)).state).toBe('mismatch')
  expect((await ask('mine', () => ({ hostId: 'h', proof: 'nope', alternates: 'oops' }))).state).toBe('mismatch')
})

it('tells a host that no longer has this device paired apart from one that cannot be reached', async () => {
  const status = (code: number) => async () => ({ ok: false, status: code, json: async () => ({}) })
  const check = (code: number) =>
    verifyHost({ fetch: status(code), baseUrl: 'http://host', deviceId: 'd', token: 't', challenge: 'c' })
  expect((await check(401)).state).toBe('forgotten')
  expect((await check(429)).state).toBe('unreachable')
  expect((await check(502)).state).toBe('unreachable')
})
