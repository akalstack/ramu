import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  KeyApprover,
  KeyRequester,
  SealError,
  newBackupKey,
  newRecoveryCode,
  normalizeRecoveryCode,
  open,
  recoveryKey,
  seal,
} from '../src/accountCrypto'

const random = (n: number) => new Uint8Array(randomBytes(n))
const text = (value: string) => new TextEncoder().encode(value)

describe('sealed backups', () => {
  it('round-trips, and refuses another key, another slot or a changed byte', () => {
    const key = newBackupKey(random)
    const sealed = seal(key, text('{"accent":"teal"}'), random, 'slot-1')
    expect(new TextDecoder().decode(open(key, sealed, 'slot-1').plaintext)).toBe('{"accent":"teal"}')
    expect(() => open(newBackupKey(random), sealed, 'slot-1')).toThrow(SealError)
    expect(() => open(key, sealed, 'slot-2')).toThrow(SealError)
    const tampered = sealed.slice()
    tampered[40] = tampered[40]! ^ 1
    expect(() => open(key, tampered, 'slot-1')).toThrow(SealError)
    // The service sees no setting name or value.
    expect(Buffer.from(sealed).toString('latin1')).not.toContain('accent')
  })
})

describe('recovery codes', () => {
  it('reads a code back however it is typed, and refuses a wrong one', () => {
    const code = newRecoveryCode(random)
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' '))).toBe(code)
    expect(recoveryKey(code)).toEqual(recoveryKey(code.toLowerCase()))
    expect(() => recoveryKey('not a code')).toThrow(SealError)
    const key = newBackupKey(random)
    const kept = seal(recoveryKey(code), key, random, 'recovery')
    expect(open(recoveryKey(code), kept, 'recovery').plaintext).toEqual(key)
    expect(() => open(recoveryKey(newRecoveryCode(random)), kept, 'recovery')).toThrow(SealError)
  })
})

describe('approving a new device', () => {
  const backup = newBackupKey(random)
  /** Both sides after the reveal, with what the service passed between them. */
  function exchange() {
    const requester = new KeyRequester(random)
    requester.begun({ id: 'r1', version: 2 })
    const approver = new KeyApprover({ id: 'r1', commit: requester.commit, version: 2 }, random)
    return { requester, approver, revealed: requester.reveal(approver.publicKey) }
  }

  it('shows the same number on both sides and hands over the key', () => {
    const { requester, approver, revealed } = exchange()
    expect(approver.code({ requesterKey: null })).toBeNull()
    expect(() => approver.seal(backup, random)).toThrow(/not shown its number/)
    const code = approver.code(revealed)
    expect(code).toMatch(/^\d{3} \d{3}$/)
    expect(requester.show()).toBe(code)
    const envelope = approver.seal(backup, random)
    expect(requester.open(envelope)).toEqual(backup)
    expect(Buffer.from(envelope).includes(Buffer.from(backup))).toBe(false)
  })

  it('refuses either key when it was not the one committed to, or is missing', () => {
    const other = exchange()
    for (const change of [
      { requesterKey: other.revealed.requesterKey },
      { requesterKem: other.revealed.requesterKem },
      other.revealed,
    ]) {
      const { approver, revealed } = exchange()
      expect(() => approver.code({ ...revealed, ...change })).toThrow(/changed after it was made/)
      expect(() => approver.seal(backup, random)).toThrow(/not shown its number/)
    }
    for (const requesterKem of [null, undefined, '', 'zz', other.revealed.requesterKem.slice(2)]) {
      const { approver, revealed } = exchange()
      expect(() => approver.code({ ...revealed, requesterKem })).toThrow('Invalid key')
    }
  })

  it('shows different numbers when the service puts itself in between', () => {
    const { requester, approver } = exchange()
    const service = new KeyRequester(random)
    service.begun({ id: 'r1', version: 2 })
    const tricked = new KeyApprover({ id: 'r1', commit: service.commit, version: 2 }, random)
    const code = tricked.code(service.reveal(tricked.publicKey))
    requester.reveal(approver.publicKey)
    expect(requester.show()).not.toBe(code)
  })

  it('keeps the first keys it saw, whatever the service says later', () => {
    const { requester, approver, revealed } = exchange()
    const code = approver.code(revealed)
    expect(approver.code(exchange().revealed)).toBe(code)
    requester.reveal(exchange().approver.publicKey)
    expect(requester.show()).toBe(code)
    expect(requester.open(approver.seal(backup, random))).toEqual(backup)
  })

  it('opens nothing from a changed, cut or older envelope', () => {
    const { requester, approver, revealed } = exchange()
    approver.code(revealed)
    const envelope = approver.seal(backup, random)
    // In the ciphertext, at its end, in the nonce and in the sealed key.
    for (const at of [1, 700, 1088, 1095, envelope.length - 1]) {
      const changed = envelope.slice()
      changed[at]! ^= 1
      expect(() => requester.open(changed), String(at)).toThrow(SealError)
    }
    for (const wrong of [new Uint8Array(), envelope.slice(1089), envelope.slice(0, 1088), envelope.slice(0, 1100)])
      expect(() => requester.open(wrong)).toThrow(SealError)
  })

  it('never goes on in the older exchange, and says whose turn it is to update', () => {
    // A service that does not know the new exchange yet: this app is not the old one.
    expect(() => new KeyRequester(random).begun({ id: 'r1' })).toThrow(/account service can’t.*recovery code/)
    expect(() => new KeyRequester(random).begun({ id: 'r1', version: 1 })).toThrow(/account service can’t/)
    expect(() => new KeyApprover({ id: 'r1', commit: 'c' }, random)).toThrow(/account service can’t/)
    // A service that does, passing on a request from an older app.
    expect(() => new KeyApprover({ id: 'r1', commit: 'c', version: 1 }, random)).toThrow(/new device’s Ramu can’t/)
    // Nothing can be revealed before the service took the request.
    expect(() => new KeyRequester(random).reveal(exchange().approver.publicKey)).toThrow('Invalid key')
  })
})
