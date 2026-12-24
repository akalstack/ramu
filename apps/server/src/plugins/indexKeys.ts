// The keys that may sign Ramu's plugin index, and how an installed copy learns that they changed. A copy starts from
// the list built into it and follows numbered lists kept in the index (`keys/2.json`, `keys/3.json`, …), as TUF clients
// follow root metadata: each list counts only when a key allowed to change the previous one signed it, none is skipped,
// and none is ever gone back on. How to replace a key: docs/contributing/signing-keys.md.
//
// Nothing here imports from the app, so scripts/release/index-keys.mjs runs the very check installed copies make.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'

/** `index` signs the index's commits; `keys` signs the next list. */
type KeyUse = 'index' | 'keys'

interface TrustedKey {
  /** The key's SHA-256 fingerprint, as `ssh-keygen -l` prints it. */
  id: string
  algorithm: string
  /** The base64 part of the SSH public key line. */
  key: string
  uses: KeyUse[]
}

/** A list as this copy reads it: only the keys of a kind it can check. */
export interface TrustedKeys {
  version: number
  keys: TrustedKey[]
}

/** A list's exact text and the armored SSH signatures over it, one after another. */
export interface SignedKeyList {
  list: string
  signatures: string
}

/**
 * The list this version of Ramu starts from. Only the offline key may change the list, and the index's key only signs
 * commits, so that a leak of it can be undone.
 */
export const BUILT_IN_INDEX_KEYS = {
  format: 1,
  version: 1,
  keys: [
    {
      name: 'Akalstack plugin index',
      id: 'SHA256:edFaUtDhuD/e4SSWk6IYqHumdrMvqQm96M/TguSKwZI',
      algorithm: 'ssh-ed25519',
      key: 'AAAAC3NzaC1lZDI1NTE5AAAAIIS8gQ2jWc3cC2dgOV8KqFHnU1WQcSEdVddHVpx6uwQ3',
      uses: ['index'],
    },
    {
      name: 'Akalstack offline key',
      id: 'SHA256:7L/oEszdovzcXECvdb6R265cglyI7B0ZMsCLrrbnheY',
      algorithm: 'ssh-ed25519',
      key: 'AAAAC3NzaC1lZDI1NTE5AAAAIEZd98npjt52EQM2rIKemT/pKQncs+j5WeJ6qpXk/QJH',
      uses: ['keys'],
    },
  ],
}

/** Separates these signatures from every other use of the same key, such as signing a commit. */
export const KEY_LIST_NAMESPACE = 'ramu-index-keys'
const MAX_LIST = 256 * 1024
/** Lists followed in one read, so an index cannot keep a host busy. The next read goes on from there. */
const MAX_STEPS = 100
const MAX_SIGNATURES = 20

export const UNKNOWN_INDEX_KEYS =
  'The Ramu plugin index is signed in a way this version of Ramu can’t check. Nothing from it was read. Update Ramu.'

// ---- Signatures ----

/** Reads the length-prefixed fields SSH keys and signatures are made of. */
function fields(bytes: Buffer, count: number): Buffer[] | null {
  const found: Buffer[] = []
  let at = 0
  while (found.length < count) {
    if (at + 4 > bytes.length) return null
    const end = at + 4 + bytes.readUInt32BE(at)
    if (end > bytes.length) return null
    found.push(bytes.subarray(at + 4, end))
    at = end
  }
  return at === bytes.length ? found : null
}

function field(value: Buffer | string): Buffer {
  const bytes = Buffer.from(value)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(bytes.length)
  return Buffer.concat([length, bytes])
}

interface Kind {
  /** Whether a public key's bytes are a whole key of this kind. */
  fits(blob: Buffer): boolean
  verify(blob: Buffer, data: Buffer, signature: Buffer): boolean
}

/** The raw key in an `ssh-ed25519` public key. */
function ed25519Key(blob: Buffer): Buffer | null {
  const parts = fields(blob, 2)
  return parts && parts[0]!.toString() === 'ssh-ed25519' && parts[1]!.length === 32 ? parts[1]! : null
}

/**
 * Every kind of key this copy can check. A key of another kind is ignored and its signature is never valid. The kind
 * is the trusted key's own, never one a signature asks for, so a signature cannot choose a weaker check.
 */
const KINDS = new Map<string, Kind>([
  [
    'ssh-ed25519',
    {
      fits: (blob) => !!ed25519Key(blob),
      verify: (blob, data, signature) => {
        const raw = ed25519Key(blob)
        if (!raw || signature.length !== 64) return false
        const key = createPublicKey({
          key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
          format: 'jwk',
        })
        return verify(null, data, key, signature)
      },
    },
  ],
])

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const ARMORED = /-----BEGIN SSH SIGNATURE-----([A-Za-z0-9+/=\s]+)-----END SSH SIGNATURE-----/g
const MAGIC = Buffer.from('SSHSIG')
const HASHES = ['sha256', 'sha512']

/** Whether `key` made this armored signature over `text`, as `ssh-keygen -Y verify` checks it (PROTOCOL.sshsig). */
function signedBy(key: TrustedKey, text: string, armored: string): boolean {
  const bytes = Buffer.from(armored, 'base64')
  if (bytes.length < 10 || !bytes.subarray(0, 6).equals(MAGIC) || bytes.readUInt32BE(6) !== 1) return false
  const parts = fields(bytes.subarray(10), 5)
  if (!parts) return false
  const [publicKey, namespace, reserved, hash, signature] = parts as [Buffer, Buffer, Buffer, Buffer, Buffer]
  const blob = Buffer.from(key.key, 'base64')
  if (!publicKey.equals(blob) || namespace.toString() !== KEY_LIST_NAMESPACE) return false
  if (!HASHES.includes(hash.toString())) return false
  const made = fields(signature, 2)
  if (!made || made[0]!.toString() !== key.algorithm) return false
  const digest = createHash(hash.toString()).update(text).digest()
  const data = Buffer.concat([MAGIC, field(namespace), field(reserved), field(hash), field(digest)])
  return KINDS.get(key.algorithm)?.verify(blob, data, made[1]!) ?? false
}

// ---- Lists ----

const listShape = z.object({
  format: z.literal(1),
  version: z.number().int().positive().max(1_000_000),
  // Left open, so a later kind of key may be described in a way this copy has never seen.
  keys: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
})
const keyShape = z.object({
  id: z.string(),
  algorithm: z.string(),
  key: z.string().max(20_000).regex(BASE64),
  uses: z.array(z.string()),
})
const uses = (key: Record<string, unknown>, use: KeyUse) => Array.isArray(key.uses) && key.uses.includes(use)

/** Reads a list, leaving out keys of a kind this copy doesn't know. Throws for one nobody could have meant. */
export function readKeyList(value: unknown): TrustedKeys {
  const list = listShape.parse(value)
  // A list without either would leave every copy with nothing to trust, or no way to ever change it.
  for (const use of ['index', 'keys'] as const)
    if (!list.keys.some((key) => uses(key, use))) throw new Error(`No key in the list may sign: ${use}.`)
  const keys: TrustedKey[] = []
  for (const raw of list.keys) {
    const kind = typeof raw.algorithm === 'string' ? KINDS.get(raw.algorithm) : undefined
    if (!kind) continue
    const key = keyShape.parse(raw)
    const blob = Buffer.from(key.key, 'base64')
    const id = `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`
    if (!kind.fits(blob) || key.id !== id) throw new Error(`${key.id} does not name the key beside it.`)
    keys.push({ ...key, uses: (['index', 'keys'] as const).filter((use) => key.uses.includes(use)) })
  }
  return { version: list.version, keys }
}

/**
 * The list after `current`, or null when no key allowed to change `current` signed it. Throws when one did but this
 * copy can't use the list: going on with the old one could trust a key that was just retired.
 */
export function nextKeyList(current: TrustedKeys, next: SignedKeyList): TrustedKeys | null {
  const signatures = [...next.signatures.matchAll(ARMORED)].slice(0, MAX_SIGNATURES).map((match) => match[1]!)
  const signers = current.keys.filter((key) => key.uses.includes('keys'))
  if (!signatures.some((armored) => signers.some((key) => signedBy(key, next.list, armored)))) return null
  let list: TrustedKeys
  try {
    list = readKeyList(JSON.parse(next.list))
  } catch (cause) {
    throw new Error(UNKNOWN_INDEX_KEYS, { cause })
  }
  // An older list handed out again under a newer number.
  if (list.version !== current.version + 1) throw new Error(UNKNOWN_INDEX_KEYS)
  return list
}

/** Reads one file of the index, or null when it isn't there or is larger than `limit`. */
export type ReadIndexFile = (path: string, limit: number) => Promise<string | null>

/** Follows the index's lists from `start`, handing each accepted one to `accepted` before the next is read. */
export async function followKeyLists(
  start: TrustedKeys,
  read: ReadIndexFile,
  accepted: (next: SignedKeyList, list: TrustedKeys) => void = () => {},
): Promise<TrustedKeys> {
  let current = start
  for (let step = 0; step < MAX_STEPS; step++) {
    const name = `keys/${current.version + 1}.json`
    const list = await read(name, MAX_LIST)
    const signatures = list === null ? null : await read(`${name}.sig`, MAX_LIST)
    if (list === null || signatures === null) break
    const next = nextKeyList(current, { list, signatures })
    if (!next) break
    current = next
    accepted({ list, signatures }, next)
  }
  return current
}

// ---- What this host has accepted ----

const savedShape = z.array(z.object({ list: z.string(), signatures: z.string() }))

/**
 * The keys this host trusts now. What it accepted is saved as the signed lists themselves and checked again from the
 * built-in list on every start, so a release of Ramu with a newer built-in list wins over lists that don't follow from
 * it: that is how a host an attacker had moved to their own keys comes back.
 */
export class IndexKeys {
  private list: TrustedKeys
  private accepted: SignedKeyList[] = []
  private readonly save: (lists: SignedKeyList[]) => void

  constructor(builtIn: unknown, saved: unknown, save: (lists: SignedKeyList[]) => void) {
    this.list = readKeyList(builtIn)
    this.save = save
    const lists = savedShape.safeParse(saved)
    for (const entry of lists.success ? lists.data : []) {
      try {
        const next = nextKeyList(this.list, entry)
        if (!next) continue
        this.list = next
        this.accepted.push(entry)
      } catch {
        // Older than the built-in list, or not usable by this version.
      }
    }
  }

  get version(): number {
    return this.list.version
  }

  /** The SSH public key lines that may sign the index. */
  signers(): string[] {
    return this.list.keys.filter((key) => key.uses.includes('index')).map((key) => `${key.algorithm} ${key.key}`)
  }

  /** Takes in newer lists. Each is saved at once: a retired key stays retired even when the rest of the read fails. */
  async follow(read: ReadIndexFile): Promise<void> {
    await followKeyLists(this.list, read, (entry, list) => {
      this.list = list
      this.accepted.push(entry)
      this.save(this.accepted)
    })
  }
}
