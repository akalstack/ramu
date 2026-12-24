// The cryptography behind settings backups that only the person's own devices can read. A host keeps a random 256-bit
// backup key; each backup is sealed with XChaCha20-Poly1305 under it before upload, so the account service stores
// ciphertext only. A new device gets the key from a device that has it through an exchange the service relays: the new
// device commits to its keys first, both screens show the same six-digit number, and only then is the key sent, sealed
// to the new device. A recovery code opens a copy of the key kept on the service sealed under the code.
//
// The exchange uses X25519 and ML-KEM-768 together, because whoever records it and later breaks it holds a key that
// opens every backup. There is no older version to fall back to: devices, or a service, that cannot do this are told so,
// and the recovery code, which needs no exchange, still works.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import type { KeyRequestInfo } from './account'
import { KEM_CIPHERTEXT_BYTES, KEM_PUBLIC_BYTES, kemDecapsulate, kemEncapsulate, kemKeys } from '@ramu/shared/kem'

export type Random = (bytes: number) => Uint8Array

const VERSION = 1
/** Flags in a sealed backup's header. */
export const SEALED_DEFLATE = 1

function secure(random: Random, length: number): Uint8Array {
  const bytes = random(length)
  if (bytes.length !== length) throw new Error('Secure random bytes are unavailable')
  return bytes
}

export function newBackupKey(random: Random): Uint8Array {
  return secure(random, 32)
}

/**
 * `[version][flags][24-byte nonce][ciphertext]`. `context` is bound as associated data, so a backup sealed for one
 * slot cannot be passed off as another's.
 */
export function seal(key: Uint8Array, plaintext: Uint8Array, random: Random, context: string, flags = 0): Uint8Array {
  if (key.length !== 32) throw new Error('A backup key is 32 bytes')
  const nonce = secure(random, 24)
  const sealed = xchacha20poly1305(key, nonce, utf8ToBytes(`ramu-backup:${VERSION}:${context}`)).encrypt(plaintext)
  const out = new Uint8Array(2 + 24 + sealed.length)
  out[0] = VERSION
  out[1] = flags
  out.set(nonce, 2)
  out.set(sealed, 26)
  return out
}

export class SealError extends Error {}

/** Opens what `seal` made; a wrong key, another context or a changed byte is refused in plain words. */
export function open(key: Uint8Array, sealed: Uint8Array, context: string): { plaintext: Uint8Array; flags: number } {
  if (sealed.length < 26 + 16 || sealed[0] !== VERSION)
    throw new SealError('This backup was not made by this version of Ramu.')
  try {
    const plaintext = xchacha20poly1305(
      key,
      sealed.slice(2, 26),
      utf8ToBytes(`ramu-backup:${VERSION}:${context}`),
    ).decrypt(sealed.slice(26))
    return { plaintext, flags: sealed[1]! }
  } catch {
    throw new SealError('This backup cannot be opened with this key. It was changed, or the key is another one.')
  }
}

// ---- Recovery codes ----

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A 160-bit code in eight groups of four, such as `7Q4M-…`, written in Crockford's base 32 (no I, L, O or U). */
export function newRecoveryCode(random: Random): string {
  const bytes = secure(random, 20)
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5 && out.length < 32) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return out.match(/.{4}/g)!.join('-')
}

/** The code as typed back: case, spaces and the letters people mistake for digits are forgiven. */
export function normalizeRecoveryCode(input: string): string | null {
  const plain = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return /^[0-9A-HJKMNP-TV-Z]{32}$/.test(plain) ? plain.match(/.{4}/g)!.join('-') : null
}

/** The key a recovery code seals the backup key under. The code carries 160 random bits, so no slow hash is needed. */
export function recoveryKey(code: string): Uint8Array {
  const normalized = normalizeRecoveryCode(code)
  if (!normalized) throw new SealError('That is not a recovery code. Check it and try again.')
  return hkdf(sha256, utf8ToBytes(normalized), undefined, utf8ToBytes('ramu-recovery:1'), 32)
}

// ---- Approving a new device ----

/** The version a request and its answer name to the service. It only chooses words; the keys themselves are checked. */
export const KEY_EXCHANGE_VERSION = 2

const SERVICE_BEHIND =
  'The Ramu account service can’t pass the backup key on with this version’s encryption yet. Nothing was sent. Use your recovery code, or try again later.'
const REQUESTER_BEHIND =
  'The new device’s Ramu can’t receive the backup key with this version’s encryption. Update Ramu there and ask again, or use your recovery code on it.'
const CHANGED = 'The request changed after it was made. Ask again from the new device.'

interface ExchangeKeys {
  secret: Uint8Array
  /** X25519, as hex. */
  publicKey: string
}
interface RequesterKeys extends ExchangeKeys {
  kemSecret: Uint8Array
  /** ML-KEM-768, as hex. */
  kemKey: string
}

function exchangeKeys(random: Random): ExchangeKeys {
  const secret = secure(random, 32)
  return { secret, publicKey: bytesToHex(x25519.getPublicKey(secret)) }
}

const isKey = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && value.length === bytes * 2 && /^[0-9a-f]+$/.test(value)

const exchangeCommit = (publicKey: string, kemKey: string): string =>
  bytesToHex(sha256(utf8ToBytes(`ramu-key-commit:2:${publicKey}:${kemKey}`)))

function agree(secret: Uint8Array, peerKey: string): Uint8Array {
  let shared: Uint8Array
  try {
    shared = x25519.getSharedSecret(secret, hexToBytes(peerKey))
  } catch {
    throw new SealError('Invalid key')
  }
  if (shared.every((byte) => byte === 0)) throw new SealError('Invalid key')
  return shared
}

/** Everything both sides know when the number shows, hashed. */
interface Agreed {
  shared: Uint8Array
  said: string
}

function agreed(
  secret: Uint8Array,
  peerKey: string,
  said: { requestId: string; commit: string; requesterKey: string; kemKey: string; approverKey: string },
): Agreed {
  const { requestId, commit, requesterKey, kemKey, approverKey } = said
  return {
    shared: agree(secret, peerKey),
    said: bytesToHex(sha256(utf8ToBytes(JSON.stringify([requestId, commit, requesterKey, kemKey, approverKey])))),
  }
}

/** The six-digit number both screens show. */
function numberOf({ shared, said }: Agreed): string {
  const okm = hkdf(sha256, shared, undefined, utf8ToBytes(`ramu-key-code:2:${said}`), 4)
  const digits = String(new DataView(okm.buffer, okm.byteOffset, 4).getUint32(0) % 1_000_000).padStart(6, '0')
  return `${digits.slice(0, 3)} ${digits.slice(3)}`
}

/**
 * The key the backup key travels under. The ciphertext is made after the number shows, so it is bound here and not in
 * the number: the service could otherwise try ciphertexts until its number agreed.
 */
const envelopeKey = ({ shared, said }: Agreed, ciphertext: Uint8Array, kemShared: Uint8Array): Uint8Array =>
  hkdf(
    sha256,
    new Uint8Array([...kemShared, ...shared]),
    undefined,
    utf8ToBytes(`ramu-key-envelope:2:${said}:${bytesToHex(sha256(ciphertext))}`),
    32,
  )

/**
 * Each side holds on to what the account service said first. The number the person compares is made from those values,
 * so the key must be sealed or opened with the same ones: a service that answered differently the second time would
 * otherwise swap its own key in after the person had looked.
 */
export class KeyRequester {
  private readonly keys: RequesterKeys
  readonly commit: string
  private requestId: string | null = null
  private agreed: Agreed | null = null
  code: string | null = null

  constructor(random: Random) {
    const kem = kemKeys(random)
    this.keys = { ...exchangeKeys(random), kemSecret: kem.secret, kemKey: bytesToHex(kem.publicKey) }
    this.commit = exchangeCommit(this.keys.publicKey, this.keys.kemKey)
  }

  /** Takes the service's answer to the request, and refuses to go on through one that would drop half of the keys. */
  begun(answer: { id: string; version?: number }): string {
    if (answer.version !== KEY_EXCHANGE_VERSION) throw new SealError(SERVICE_BEHIND)
    return (this.requestId = answer.id)
  }

  /** The keys to reveal, only once the approving device's key is fixed here; the number is then known. */
  reveal(approverKey: string): { requesterKey: string; requesterKem: string } {
    const { secret, publicKey, kemKey } = this.keys
    if (!this.requestId || !isKey(approverKey, 32)) throw new SealError('Invalid key')
    if (!this.agreed) {
      const said = { requestId: this.requestId, commit: this.commit, requesterKey: publicKey, kemKey, approverKey }
      this.agreed = agreed(secret, approverKey, said)
    }
    return { requesterKey: publicKey, requesterKem: kemKey }
  }

  /** The number to show, after the reveal went through. */
  show(): string {
    if (!this.agreed) throw new SealError('The other device has not answered yet.')
    return (this.code = numberOf(this.agreed))
  }

  /** The backup key from the approving device's envelope. */
  open(envelope: Uint8Array): Uint8Array {
    if (!this.agreed || !this.requestId) throw new SealError('The other device has not answered yet.')
    if (envelope[0] !== KEY_EXCHANGE_VERSION || envelope.length < 1 + KEM_CIPHERTEXT_BYTES)
      throw new SealError('The other device sent the backup key in a form this device can’t open. Update Ramu on both.')
    const ciphertext = envelope.slice(1, 1 + KEM_CIPHERTEXT_BYTES)
    const key = envelopeKey(this.agreed, ciphertext, kemDecapsulate(ciphertext, this.keys.kemSecret))
    return open(key, envelope.slice(1 + KEM_CIPHERTEXT_BYTES), `key:${this.requestId}`).plaintext
  }
}

/** The side that has the backup key; see `KeyRequester`. */
export class KeyApprover {
  private readonly keys: ExchangeKeys
  private readonly requestId: string
  private readonly commit: string
  private agreed: Agreed | null = null
  private kemKey: Uint8Array | null = null

  /** Takes the new device's commitment before this side's key exists, so no key can be chosen to fit it. */
  constructor(request: Pick<KeyRequestInfo, 'id' | 'commit' | 'version'>, random: Random) {
    if (request.version === undefined) throw new SealError(SERVICE_BEHIND)
    if (request.version !== KEY_EXCHANGE_VERSION) throw new SealError(REQUESTER_BEHIND)
    this.requestId = request.id
    this.commit = request.commit
    this.keys = exchangeKeys(random)
  }

  get publicKey(): string {
    return this.keys.publicKey
  }

  /** The number to compare once the new device revealed its keys, or null before. The first keys seen are kept. */
  code(request: Pick<KeyRequestInfo, 'requesterKey' | 'requesterKem'>): string | null {
    if (!this.agreed) {
      const { requesterKey, requesterKem: kemKey } = request
      if (!requesterKey) return null
      if (!isKey(requesterKey, 32) || !isKey(kemKey, KEM_PUBLIC_BYTES)) throw new SealError('Invalid key')
      if (exchangeCommit(requesterKey, kemKey) !== this.commit) throw new SealError(CHANGED)
      const { requestId, commit, keys } = this
      this.agreed = agreed(keys.secret, requesterKey, {
        requestId,
        commit,
        requesterKey,
        kemKey,
        approverKey: keys.publicKey,
      })
      this.kemKey = hexToBytes(kemKey)
    }
    return numberOf(this.agreed)
  }

  /** The backup key sealed to the new device, only once its number has been shown. */
  seal(backupKey: Uint8Array, random: Random): Uint8Array {
    if (!this.agreed || !this.kemKey) throw new SealError('The new device has not shown its number yet.')
    const { ciphertext, shared } = kemEncapsulate(this.kemKey, random)
    const sealed = seal(envelopeKey(this.agreed, ciphertext, shared), backupKey, random, `key:${this.requestId}`)
    return new Uint8Array([KEY_EXCHANGE_VERSION, ...ciphertext, ...sealed])
  }
}

export const toBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  // A plain loop: a callback for each byte is many times slower, which whole files read in parts would feel.
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** A theme picture's id: the SHA-256 of its bytes, so the same picture is one file wherever it is kept. */
export const pictureId = (bytes: Uint8Array): string => bytesToHex(sha256(bytes))
