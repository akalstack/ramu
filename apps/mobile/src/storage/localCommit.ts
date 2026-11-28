/** Two complete slots keep an interrupted native file write from destroying the last committed profile. */
export interface LocalCommitStorage {
  read(slot: 0 | 1): string | null
  write(slot: 0 | 1, value: string): void
}
export class LocalCommitError extends Error {
  readonly code: 'corrupt' | 'version' | 'conflict'
  constructor(code: 'corrupt' | 'version' | 'conflict', message: string) {
    super(message)
    this.code = code
  }
}
type Commit = { version: 1; revision: number; data: Record<string, unknown> }

function latest(storage: LocalCommitStorage): { slot: 0 | 1; commit: Commit } | null {
  let found: { slot: 0 | 1; commit: Commit } | null = null
  let corrupt = false
  for (const slot of [0, 1] as const) {
    const raw = storage.read(slot)
    if (raw === null) continue
    let value: unknown
    try {
      value = JSON.parse(raw)
    } catch {
      corrupt = true
      continue
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      corrupt = true
      continue
    }
    const commit = value as Commit
    if (commit.version !== 1) throw new LocalCommitError('version', 'This phone data needs a newer Ramu version.')
    if (
      !Number.isSafeInteger(commit.revision) ||
      commit.revision < 1 ||
      !commit.data ||
      typeof commit.data !== 'object' ||
      Array.isArray(commit.data)
    ) {
      corrupt = true
      continue
    }
    if (!found || commit.revision > found.commit.revision) found = { slot, commit }
    else if (
      commit.revision === found.commit.revision &&
      JSON.stringify(commit.data) !== JSON.stringify(found.commit.data)
    )
      throw new LocalCommitError('conflict', 'Conflicting phone data. The stored copies have been kept for recovery.')
  }
  if (!found && corrupt)
    throw new LocalCommitError('corrupt', 'Could not read phone data. The stored copies have been kept for recovery.')
  return found
}

export function readLocalCommit(storage: LocalCommitStorage): Record<string, unknown> | null {
  return latest(storage)?.commit.data ?? null
}

export function writeLocalCommit(storage: LocalCommitStorage, data: Record<string, unknown>): void {
  const previous = latest(storage)
  const revision = (previous?.commit.revision ?? 0) + 1
  if (!Number.isSafeInteger(revision)) throw new Error('Phone data revision limit reached.')
  const slot = previous?.slot === 0 ? 1 : 0
  const text = JSON.stringify({ version: 1, revision, data } satisfies Commit)
  storage.write(slot, text)
  if (storage.read(slot) !== text) throw new Error('Could not finish saving phone data. Try again.')
}

export interface AsyncLocalCommitStorage {
  read(slot: 0 | 1): Promise<string | null>
  write(slot: 0 | 1, value: string): Promise<void>
  /** The stored slot's size in bytes, to check a write without reading the whole profile back. */
  size?(slot: 0 | 1): Promise<number | null>
}

/** UTF-8 bytes in `text`, as the file holding it measures. */
function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/**
 * The same recovery protocol with file I/O off the JS thread, for a profile saved often. It reads both slots once to
 * find where the last commit went, then remembers it; each save wraps the profile as it was already serialized and is
 * checked by its size, instead of parsing and serializing everything again and reading it back. A failed save forgets
 * what it remembered, so the next one starts from what is on disk. Callers serialize commits.
 */
export function localCommitWriter(storage: AsyncLocalCommitStorage): (snapshot: string) => Promise<void> {
  let last: { slot: 0 | 1; revision: number } | null = null
  return async (snapshot) => {
    try {
      if (!last) {
        const slots = await Promise.all([storage.read(0), storage.read(1)])
        const found = latest({ read: (slot) => slots[slot]!, write: () => {} })
        last = found ? { slot: found.slot, revision: found.commit.revision } : { slot: 1, revision: 0 }
      }
      const revision = last.revision + 1
      if (!Number.isSafeInteger(revision)) throw new Error('Phone data revision limit reached.')
      const slot: 0 | 1 = last.slot === 0 ? 1 : 0
      const text = `{"version":1,"revision":${revision},"data":${snapshot}}`
      await storage.write(slot, text)
      // A size the platform cannot give falls back to reading the whole slot back.
      const written = storage.size ? await storage.size(slot) : null
      if (typeof written === 'number' ? written !== utf8Bytes(text) : (await storage.read(slot)) !== text)
        throw new Error('Could not finish saving phone data. Try again.')
      last = { slot, revision }
    } catch (error) {
      last = null
      throw error
    }
  }
}
