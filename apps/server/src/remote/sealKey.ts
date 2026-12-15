// This host's key for sealed connections. Its public half is what a paired device pins; the secret stays in the
// credential store, so a copy of the host's settings alone cannot pose as it.
import { randomBytes } from 'node:crypto'
import { sealPublicKey } from '@ramu/shared/sealed'
import { SavedCredential } from '../workspace/forge/savedCredential'

type Saved = ConstructorParameters<typeof SavedCredential<{ token: string; publicKey: string }>>

export function hostSealKey(getState: Saved[1], setState: Saved[2], credentials?: Saved[3]) {
  const saved = new SavedCredential<{ token: string; publicKey: string }>(
    { key: 'host-seal-key', connectionId: 'host-seal-key', shown: 'publicKey' },
    getState,
    setState,
    credentials,
  )
  let publicKey: string | null = null
  let loading: Promise<Uint8Array> | null = null

  async function load(): Promise<Uint8Array> {
    let held = await saved.read()
    if (!held) {
      const secret = new Uint8Array(randomBytes(32))
      held = { token: Buffer.from(secret).toString('hex'), publicKey: sealPublicKey(secret) }
      await saved.save(held)
    }
    publicKey = held.publicKey
    return new Uint8Array(Buffer.from(held.token, 'hex'))
  }

  /** The secret, made on first use. A failed read is tried again the next time. */
  const secret = () =>
    (loading ??= load().catch((error: unknown) => {
      loading = null
      throw error
    }))

  return {
    secret,
    /** The public half once the key has been read; null before that. */
    publicKey: () => publicKey,
  }
}
