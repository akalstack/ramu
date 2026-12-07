/** How many paths or globs a thread may declare as its scope. */
export const SCOPE_MAX = 50
/** How many overlapping files a warning names; the rest are counted. */
const OVERLAP_SHOWN = 10

const WILDCARD = /[*?[{]/

const clean = (path: string) => path.trim().replace(/^\.\//, '').replace(/\/+$/, '')

/** A scope's entries, cleaned, without blanks or repeats. */
export function normalizeScope(scope: readonly string[]): string[] {
  return [...new Set(scope.map(clean).filter(Boolean))].slice(0, SCOPE_MAX)
}

/** A glob as a pattern over whole paths: `**` crosses folders, `*` and `?` stay in one, `{a,b}` is either. */
function globPattern(glob: string): RegExp {
  let out = ''
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!
    if (char === '*' && glob[index + 1] === '*') {
      // `**/` matches no folder too, so `src/**/a.ts` covers `src/a.ts`.
      out += glob[index + 2] === '/' ? '(?:.*/)?' : '.*'
      index += glob[index + 2] === '/' ? 2 : 1
    } else if (char === '*') out += '[^/]*'
    else if (char === '?') out += '[^/]'
    else if (char === '{') {
      const end = glob.indexOf('}', index)
      if (end < 0) out += '\\{'
      else {
        out += `(?:${glob
          .slice(index + 1, end)
          .split(',')
          .map((part) => part.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
          .join('|')})`
        index = end
      }
    } else out += char.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`)
}

/** Whether a scope entry covers a file: a glob that matches it, the file itself, or a folder holding it. */
function covers(entry: string, file: string): boolean {
  if (WILDCARD.test(entry)) return globPattern(entry).test(file)
  return file === entry || file.startsWith(`${entry}/`)
}

/** Whether any of a scope's entries (paths, folders or globs) covers a file. */
export function inScope(file: string, entries: readonly string[]): boolean {
  const path = clean(file)
  return normalizeScope(entries).some((entry) => covers(entry, path))
}

/** The part of an entry before its first wildcard: the folder it can reach at most. */
const fixedPart = (entry: string) => {
  const at = entry.search(WILDCARD)
  return at < 0 ? entry : entry.slice(0, at)
}

/** Whether two scope entries can name the same file, judged by the folders their fixed parts reach. */
function entriesMeet(a: string, b: string): boolean {
  const wildA = WILDCARD.test(a)
  const wildB = WILDCARD.test(b)
  if (!wildA && !wildB) return covers(a, b) || covers(b, a)
  if (!wildA) return covers(b, a) || fixedPart(b).startsWith(`${a}/`)
  if (!wildB) return covers(a, b) || fixedPart(a).startsWith(`${b}/`)
  const [x, y] = [fixedPart(a), fixedPart(b)]
  return x.startsWith(y) || y.startsWith(x)
}

/** Another thread's declared scope and the files it changed. */
export interface ScopeHolder {
  scope: readonly string[]
  files: readonly string[]
}

/**
 * What a new thread's declared scope shares with a running thread: the files that thread changed which the scope
 * covers, and the entries of either scope that can name the same files. Empty when they cannot touch the same file, so
 * similar titles or briefs alone never warn. At most {@link OVERLAP_SHOWN} entries, with `more` counting the rest.
 */
export function scopeOverlap(scope: readonly string[], other: ScopeHolder): { files: string[]; more: number } {
  const mine = normalizeScope(scope)
  if (!mine.length) return { files: [], more: 0 }
  const theirs = normalizeScope(other.scope)
  const found = new Set<string>()
  for (const file of other.files.map(clean)) if (file && mine.some((entry) => covers(entry, file))) found.add(file)
  for (const entry of mine)
    for (const their of theirs)
      if (entriesMeet(entry, their)) found.add(fixedPart(their).length > fixedPart(entry).length ? their : entry)
  const files = [...found]
  return { files: files.slice(0, OVERLAP_SHOWN), more: Math.max(0, files.length - OVERLAP_SHOWN) }
}
