// Ramu's plugin index: a shallow clone of akalstack/ramu-plugins at its newest commit, read only after that commit is
// checked against the keys this host trusts (indexKeys.ts). Official plugins are folders inside it, pinned by that signed commit; every other
// entry names its own repository, commit and author key.
import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { indexEntry, entryLocation, type IndexEntry } from '@ramu/shared/plugins'
import { git } from '../workspace/git'
import { UNKNOWN_INDEX_KEYS, type IndexKeys } from './indexKeys'
import { fetchGitSource, signingKey, verifyCommit } from './source'

export interface IndexSnapshot {
  url: string
  commit: string
  entries: IndexEntry[]
  /** Each in-index plugin folder's Git tree, so an index commit that changed other plugins is not an update. */
  trees: Record<string, string>
  readAt: number
}

const marketplace = z.object({
  name: z.string().max(100).optional(),
  plugins: z.array(z.unknown()).max(2000),
})

/** Reads the index's `.claude-plugin/marketplace.json`, keeping each entry that parses and skipping the rest. */
export function readMarketplace(text: string): IndexEntry[] {
  const parsed = marketplace.parse(JSON.parse(text))
  const entries: IndexEntry[] = []
  for (const raw of parsed.plugins) {
    const entry = indexEntry.safeParse(raw)
    if (!entry.success) continue
    try {
      entryLocation(entry.data.source)
    } catch {
      continue
    }
    if (!entries.some((existing) => existing.name === entry.data.name)) entries.push(entry.data)
  }
  return entries
}

export class PluginIndex {
  private reading: Promise<IndexSnapshot> | null = null
  private snapshot: IndexSnapshot | null = null

  constructor(
    private readonly options: {
      url: string
      keys: IndexKeys
      /** Where clones of the index are kept; the newest one stays for installing its folders. */
      dir: string
      run?: typeof git
    },
  ) {}

  /** The folder of the newest verified clone, holding the index's own plugin folders. */
  get folder(): string | null {
    return this.snapshot ? join(this.options.dir, `index-${this.snapshot.commit.slice(0, 12)}`) : null
  }

  /** The last snapshot read, without fetching. */
  cached(): IndexSnapshot | null {
    return this.snapshot
  }

  /** The index, read again when `fresh` or older than `maxAge`. One read runs at a time. */
  async read(options: { fresh?: boolean; maxAge?: number } = {}): Promise<IndexSnapshot> {
    const maxAge = options.maxAge ?? 60 * 60_000
    if (this.snapshot && !options.fresh && Date.now() - this.snapshot.readAt < maxAge && this.folderExists())
      return this.snapshot
    this.reading ??= this.fetch().finally(() => (this.reading = null))
    return this.reading
  }

  private folderExists() {
    return !!this.folder && existsSync(this.folder)
  }

  private async fetch(): Promise<IndexSnapshot> {
    const run = this.options.run ?? git
    const fetched = await fetchGitSource(this.options.dir, this.options.url, undefined, run)
    try {
      // The lists come before the commit's own check, since the commit may be signed by a key they bring. Each one
      // proves itself, and is read from Git rather than the checkout, which may convert line ends.
      const before = this.options.keys.version
      try {
        await this.options.keys.follow(async (path, limit) => {
          const object = `${fetched.commit}:${path}`
          const size = await run(fetched.dir, ['cat-file', '-s', object]).catch(() => null)
          if (size === null || Number(size) > limit) return null
          return run(fetched.dir, ['cat-file', 'blob', object]).catch(() => null)
        })
      } catch (error) {
        this.snapshot = null
        throw error
      }
      // What was read before may be signed by a key that is now retired.
      if (this.options.keys.version !== before) this.snapshot = null
      const signers = this.options.keys.signers()
      if (!signers.length) throw new Error(UNKNOWN_INDEX_KEYS)
      let signed = false
      for (const signer of signers) signed ||= await verifyCommit(fetched.dir, fetched.commit, signingKey(signer), run)
      if (!signed) throw new Error('The Ramu plugin index is not signed by Akalstack’s key. Nothing from it was read.')
      const path = join(fetched.dir, '.claude-plugin', 'marketplace.json')
      const entries = readMarketplace(await readFile(path, 'utf8'))
      const trees: Record<string, string> = {}
      for (const entry of entries) {
        const location = entryLocation(entry.source)
        if (location.kind !== 'index') continue
        const tree = await run(fetched.dir, ['rev-parse', `HEAD:${location.path}`]).catch(() => '')
        if (tree.trim()) trees[entry.name] = tree.trim()
      }
      const target = join(this.options.dir, `index-${fetched.commit.slice(0, 12)}`)
      if (fetched.dir !== target) {
        await rm(target, { recursive: true, force: true })
        const { rename } = await import('node:fs/promises')
        await rename(fetched.dir, target)
      }
      // Older clones are no longer needed once the new one is verified.
      for (const name of await readdir(this.options.dir).catch(() => [] as string[]))
        if (name.startsWith('index-') && join(this.options.dir, name) !== target)
          await rm(join(this.options.dir, name), { recursive: true, force: true })
      this.snapshot = { url: this.options.url, commit: fetched.commit, entries, trees, readAt: Date.now() }
      return this.snapshot
    } catch (error) {
      await fetched.cleanup()
      throw error
    }
  }
}
