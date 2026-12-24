// The browser's device key, as deviceKey.ts is the phone's. The browser makes it and only signs with it: the secret half
// can never be read, by this page or by anything that copies the page's storage, so a token copied out of here is
// useless on its own. It goes with the browser's data, as a private window's does when it closes.
import { DeviceProver, type Prover } from '@ramu/client-runtime/deviceProver'
import { isDevicePublicKey } from '@ramu/shared/deviceProof'

const PUBLIC = 'ramu.deviceKey'
const DATABASE = 'ramu-keys'
const STORE = 'keys'

const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes))

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE)
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error ?? new Error('The browser gave no storage'))
  })
}

async function stored<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = transaction.onerror = () =>
        reject(transaction.error ?? new Error('The browser kept nothing'))
    })
  } finally {
    db.close()
  }
}

const readSecret = (publicKey: string) =>
  stored<CryptoKey | undefined>('readonly', (store) => store.get(publicKey) as IDBRequest<CryptoKey | undefined>)

const secrets = new Map<string, CryptoKey>()
let held: { publicKey: string; prover: Prover } | null = null

function proverFor(publicKey: string): Prover {
  if (held?.publicKey === publicKey) return held.prover
  const prover = new DeviceProver(
    {
      publicKey,
      sign: async (message) => {
        const secret = secrets.get(publicKey) ?? (await readSecret(publicKey))
        if (!secret) throw new Error('This browser no longer has its key')
        secrets.set(publicKey, secret)
        return new Uint8Array(await crypto.subtle.sign('Ed25519', secret, message as Uint8Array<ArrayBuffer>))
      },
    },
    random,
  )
  held = { publicKey, prover }
  return prover
}

/** The prover for the key this browser holds. Another tab may have made it, so it is looked up each time. */
export function phoneProver(): Prover | null {
  try {
    const publicKey = localStorage.getItem(PUBLIC)
    return isDevicePublicKey(publicKey) ? proverFor(publicKey) : null
  } catch {
    return null
  }
}

async function make(): Promise<Prover | null> {
  const kept = localStorage.getItem(PUBLIC)
  if (isDevicePublicKey(kept) && (await readSecret(kept))) return proverFor(kept)
  const pair = (await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const publicKey = [...raw].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  await stored('readwrite', (store) => store.put(pair.privateKey, publicKey))
  secrets.set(publicKey, pair.privateKey)
  localStorage.setItem(PUBLIC, publicKey)
  return proverFor(publicKey)
}

/** Makes and keeps the key the first time. Null where the browser cannot (an older one): the token then stands alone. */
export async function ensurePhoneProver(): Promise<Prover | null> {
  try {
    // One tab at a time, so two opened together do not each make a key and bind the token to the one that is lost.
    return await navigator.locks.request('ramu-device-key', make)
  } catch {
    return null
  }
}

/** Drops the key, once this browser holds no host. */
export async function forgetDeviceKey(): Promise<void> {
  held = null
  secrets.clear()
  localStorage.removeItem(PUBLIC)
  await stored('readwrite', (store) => store.clear()).catch(() => {})
}
