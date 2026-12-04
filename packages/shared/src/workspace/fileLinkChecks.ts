import type { RamuMethods } from '../api'
import { MAX_FILE_LINK_CHECK } from './fileLinks'

/** One place a link in chat names: a file or folder in a repository, or on the host outside the thread's folders. */
export type FileLinkMatch = ReturnType<RamuMethods['files.resolveLinks']>[number][number]

/**
 * What a check of a path in chat found: the places it names (none, one, or several to choose from), `pending` while the
 * host is asked, and `unchecked` when the host could not say (one older than the check), so the path stays a link.
 */
export type FileLinkCheck = readonly FileLinkMatch[] | 'pending' | 'unchecked'

/** How a checked path reads: plain code until it is known to open, a link to one place, or a link that asks which. */
export function fileLinkLook(check: FileLinkCheck): 'plain' | 'link' | 'choose' {
  if (check === 'pending') return 'plain'
  if (check === 'unchecked') return 'link'
  return check.length === 0 ? 'plain' : check.length === 1 ? 'link' : 'choose'
}

type Resolve = (hrefs: string[]) => Promise<FileLinkMatch[][]>

/**
 * Gathers the paths asked for together (one message drawn, or every link drawn in one pass) into one host call per
 * `MAX_FILE_LINK_CHECK` paths. A call that fails answers `unchecked` for its paths.
 */
export function batchFileLinkChecks(
  resolve: Resolve,
  schedule: (run: () => void) => void = (run) => void setTimeout(run, 0),
): (href: string) => Promise<FileLinkMatch[] | 'unchecked'> {
  let waiting = new Map<string, ((result: FileLinkMatch[] | 'unchecked') => void)[]>()
  const flush = () => {
    const batch = waiting
    waiting = new Map()
    const hrefs = [...batch.keys()]
    for (let start = 0; start < hrefs.length; start += MAX_FILE_LINK_CHECK) {
      const chunk = hrefs.slice(start, start + MAX_FILE_LINK_CHECK)
      const answer = (results: (FileLinkMatch[] | 'unchecked')[]) =>
        chunk.forEach((href, index) => batch.get(href)!.forEach((settle) => settle(results[index] ?? 'unchecked')))
      resolve(chunk).then(
        (results) => answer(Array.isArray(results) ? results : []),
        () => answer([]),
      )
    }
  }
  return (href) =>
    new Promise((settle) => {
      if (!waiting.size) schedule(flush)
      const settlers = waiting.get(href)
      if (settlers) settlers.push(settle)
      else waiting.set(href, [settle])
    })
}

/**
 * The checks of one thread's paths for as long as the app runs, for a client without a query cache (the phone). A file
 * change marks them stale: what is known keeps showing, and a path asked for again is checked again.
 */
export class FileLinkChecks {
  /** Replaced, never changed, on every answer, so a view that follows these checks knows to draw again. */
  private results: ReadonlyMap<string, FileLinkCheck> = new Map()
  private readonly stale = new Set<string>()
  private readonly asking = new Set<string>()
  private readonly listeners = new Set<() => void>()
  private readonly check: ReturnType<typeof batchFileLinkChecks>

  constructor(resolve: Resolve, schedule?: (run: () => void) => void) {
    this.check = batchFileLinkChecks(resolve, schedule)
  }

  /** What is known now: the same map until an answer arrives. Bound, for `useSyncExternalStore`. */
  snapshot = (): ReadonlyMap<string, FileLinkCheck> => this.results

  /** Checks the paths not known yet (or stale), together. */
  request(hrefs: readonly string[]): void {
    for (const href of new Set(hrefs)) {
      if (this.asking.has(href) || (this.results.has(href) && !this.stale.has(href))) continue
      this.asking.add(href)
      void this.check(href).then((result) => {
        this.asking.delete(href)
        this.stale.delete(href)
        this.results = new Map(this.results).set(href, result)
        this.listeners.forEach((listener) => listener())
      })
    }
  }

  invalidate(): void {
    for (const href of this.results.keys()) this.stale.add(href)
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
}
