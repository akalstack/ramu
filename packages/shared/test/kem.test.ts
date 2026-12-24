import { createHash, createPrivateKey, decapsulate, encapsulate, generateKeyPairSync, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { KEM_CIPHERTEXT_BYTES, KEM_PUBLIC_BYTES, kemDecapsulate, kemEncapsulate, kemKeys } from '../src/kem'
import vectors from './fixtures/ml-kem-768.json'

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')
const from = (text: string) => new Uint8Array(Buffer.from(text, 'hex'))
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
/** A random source that gives exactly these bytes. */
const given = (text: string) => (length: number) => {
  expect(text).toHaveLength(length * 2)
  return from(text)
}

describe('ML-KEM-768 against NIST’s own vectors', () => {
  it.each(vectors.keyGen)('makes the keys of case $tcId', ({ d, z, ek, dk }) => {
    const keys = kemKeys(given(d + z))
    expect([sha256(keys.publicKey), sha256(keys.secret)]).toEqual([ek, dk])
  })

  it.each(vectors.encapsulation)('encapsulates case $tcId', ({ ek, m, c, k }) => {
    const { ciphertext, shared } = kemEncapsulate(from(ek), given(m))
    expect([sha256(ciphertext), hex(shared)]).toEqual([c, k])
  })

  it.each(vectors.decapsulation)('decapsulates case $tcId: $reason', ({ dk, c, k }) => {
    expect(hex(kemDecapsulate(from(c), from(dk)))).toBe(k)
  })

  it.each(vectors.encapsulationKeyCheck)('checks the public key of case $tcId', ({ ek, testPassed }) => {
    const run = () => kemEncapsulate(from(ek), random)
    if (testPassed) expect(run).not.toThrow()
    else expect(run).toThrow()
  })
})

it('agrees with Node’s own ML-KEM in both directions', () => {
  const seed = random(64)
  const mine = kemKeys(() => seed)
  const theirs = createPrivateKey({
    key: Buffer.concat([Buffer.from('3054020100300b0609608648016503040402044280 40'.replace(' ', ''), 'hex'), seed]),
    format: 'der',
    type: 'pkcs8',
  })
  const sent = kemEncapsulate(mine.publicKey, random)
  expect(hex(decapsulate(theirs, sent.ciphertext))).toBe(hex(sent.shared))

  const node = generateKeyPairSync('ml-kem-768')
  const raw = new Uint8Array(node.publicKey.export({ format: 'der', type: 'spki' }).subarray(-KEM_PUBLIC_BYTES))
  const back = kemEncapsulate(raw, random)
  expect(hex(decapsulate(node.privateKey, back.ciphertext))).toBe(hex(back.shared))
  const { sharedKey, ciphertext } = encapsulate(theirs)
  expect(hex(kemDecapsulate(new Uint8Array(ciphertext), mine.secret))).toBe(hex(new Uint8Array(sharedKey)))
})

it('refuses keys and ciphertexts of another size, and a random source that gives too little', () => {
  const keys = kemKeys(random)
  for (const bytes of [0, KEM_PUBLIC_BYTES - 1, KEM_PUBLIC_BYTES + 1, 1568])
    expect(() => kemEncapsulate(new Uint8Array(bytes), random)).toThrow('Invalid ML-KEM key')
  for (const bytes of [0, KEM_CIPHERTEXT_BYTES - 1, KEM_CIPHERTEXT_BYTES + 1])
    expect(() => kemDecapsulate(new Uint8Array(bytes), keys.secret)).toThrow('Invalid ML-KEM ciphertext')
  expect(() => kemKeys(() => new Uint8Array(4))).toThrow('Secure random')
  expect(() => kemEncapsulate(keys.publicKey, () => new Uint8Array(4))).toThrow('Secure random')
})
