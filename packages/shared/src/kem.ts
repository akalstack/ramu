// ML-KEM-768 (FIPS 203), the post-quantum half of Ramu's key exchanges. It is always used beside X25519, never alone:
// both secrets go into one HKDF, as TLS 1.3 does in X25519MLKEM768, so a flaw in either leaves the other's strength.
// Every ML-KEM key is made for one exchange and dropped with it.
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js'

type Random = (bytes: number) => Uint8Array

export const KEM_PUBLIC_BYTES = 1184
export const KEM_CIPHERTEXT_BYTES = 1088

export interface KemKeys {
  secret: Uint8Array
  publicKey: Uint8Array
}

function secure(random: Random, length: number): Uint8Array {
  const bytes = random(length)
  if (bytes.length !== length) throw new Error('Secure random bytes are unavailable')
  return bytes
}

export function kemKeys(random: Random): KemKeys {
  const { secretKey, publicKey } = ml_kem768.keygen(secure(random, 64))
  return { secret: secretKey, publicKey }
}

/** A fresh secret for the holder of `publicKey`, and the ciphertext that carries it. Throws for a malformed key. */
export function kemEncapsulate(publicKey: Uint8Array, random: Random): { ciphertext: Uint8Array; shared: Uint8Array } {
  if (publicKey.length !== KEM_PUBLIC_BYTES) throw new Error('Invalid ML-KEM key')
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(publicKey, secure(random, 32))
  return { ciphertext: cipherText, shared: sharedSecret }
}

/**
 * The secret in a ciphertext. A changed ciphertext of the right length gives a different secret rather than an error
 * (ML-KEM's implicit rejection), so callers must check something sealed or signed with what they derive from it.
 */
export function kemDecapsulate(ciphertext: Uint8Array, secret: Uint8Array): Uint8Array {
  if (ciphertext.length !== KEM_CIPHERTEXT_BYTES) throw new Error('Invalid ML-KEM ciphertext')
  return ml_kem768.decapsulate(ciphertext, secret)
}
