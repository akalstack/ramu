// Git conflict markers in a file, read and resolved the same way on the host and in the apps.

/** Which side of a conflict to keep. `both` keeps the current side, then the incoming one, as editors do. */
export type ConflictChoice = 'current' | 'incoming' | 'both'

export interface ConflictHunk {
  index: number
  /** Zero-based line of the `<<<<<<<` marker. */
  line: number
  /** What the branch you are on has: the side above `=======`. */
  current: string[]
  /** The common ancestor, when the repository writes diff3 markers. */
  base: string[] | null
  /** What is being merged or replayed in: the side below `=======`. */
  incoming: string[]
  /** The names after the markers, such as `HEAD` and the other branch. */
  currentLabel: string
  incomingLabel: string
}

/**
 * What the Conflicts group's heading offers, the same on the desktop and the phone. While any file still has markers
 * the group needs the person (its count is the amber badge) and offers a side or an agent for every file. Files with no
 * markers left are one action from staged. Once none has markers only staging is left, because a side or an agent
 * would overwrite the person's own resolution.
 */
export function conflictGroup(total: number, resolved: number) {
  const left = Math.max(0, total - resolved)
  return { left, needsYou: left > 0, resolveAll: left > 0, stageResolved: resolved > 0 }
}

const START = /^<{7}(?: (.*))?$/
const BASE = /^\|{7}(?: .*)?$/
const MIDDLE = /^={7}$/
const END = /^>{7}(?: (.*))?$/

const lines = (text: string) => text.split(/\r?\n/)
const eol = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')

/** The conflict hunks in a file. A start marker without its middle and end is left as text, not a hunk. */
export function parseConflicts(text: string): ConflictHunk[] {
  const all = lines(text)
  const hunks: ConflictHunk[] = []
  for (let i = 0; i < all.length; i++) {
    const start = START.exec(all[i]!)
    if (!start) continue
    let j = i + 1
    const current: string[] = []
    let base: string[] | null = null
    while (j < all.length && !MIDDLE.test(all[j]!) && !BASE.test(all[j]!) && !START.test(all[j]!))
      current.push(all[j++]!)
    if (j < all.length && BASE.test(all[j]!)) {
      base = []
      j++
      while (j < all.length && !MIDDLE.test(all[j]!) && !START.test(all[j]!)) base.push(all[j++]!)
    }
    if (j >= all.length || !MIDDLE.test(all[j]!)) continue
    j++
    const incoming: string[] = []
    while (j < all.length && !END.test(all[j]!) && !START.test(all[j]!)) incoming.push(all[j++]!)
    const end = j < all.length ? END.exec(all[j]!) : null
    if (!end) continue
    hunks.push({
      index: hunks.length,
      line: i,
      current,
      base,
      incoming,
      currentLabel: (start[1] ?? '').trim(),
      incomingLabel: (end[1] ?? '').trim(),
    })
    i = j
  }
  return hunks
}

/**
 * The file with conflicts replaced by the chosen side. `choices` maps a hunk index to its side; a hunk without a
 * choice keeps its markers. Everything outside the hunks, including what Git merged cleanly, is kept as it is.
 */
export function resolveConflicts(text: string, choices: Map<number, ConflictChoice> | ConflictChoice): string {
  const all = lines(text)
  const hunks = parseConflicts(text)
  const out: string[] = []
  let at = 0
  for (const hunk of hunks) {
    const choice = typeof choices === 'string' ? choices : choices.get(hunk.index)
    const length = 1 + hunk.current.length + (hunk.base ? hunk.base.length + 1 : 0) + 1 + hunk.incoming.length + 1
    out.push(...all.slice(at, hunk.line))
    if (!choice) out.push(...all.slice(hunk.line, hunk.line + length))
    else
      out.push(
        ...(choice === 'current'
          ? hunk.current
          : choice === 'incoming'
            ? hunk.incoming
            : [...hunk.current, ...hunk.incoming]),
      )
    at = hunk.line + length
  }
  out.push(...all.slice(at))
  return out.join(eol(text))
}

/**
 * Which of a side's lines the other side does not have, so the eye goes to what actually differs: two sides of a
 * conflict are often the same block with a line or two changed. A line both sides have as often as each other is
 * shared; one this side has more times than the other is its own from the first extra copy on.
 */
export function ownLines(lines: readonly string[], other: readonly string[]): boolean[] {
  const left = new Map<string, number>()
  for (const line of other) left.set(line, (left.get(line) ?? 0) + 1)
  return lines.map((line) => {
    const count = left.get(line) ?? 0
    if (!count) return true
    left.set(line, count - 1)
    return false
  })
}

/** One `key: value,` entry of an object literal on a line of its own, with its key. */
const KEYED_ENTRY = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$]*))\s*:\s*\S.*,\s*$/

const keyOf = (line: string): string | null => {
  const match = KEYED_ENTRY.exec(line)
  return match ? (match[1] ?? match[2] ?? match[3]!) : null
}

/** Which side of a merge is the default branch, whose value wins when both sides give one key different values. */
export type KeyedMain = 'current' | 'incoming'

/**
 * A file of one-line `key: value,` entries (a translation catalog) with its conflicts merged by key: each hunk keeps
 * the current side's entries, then the incoming side's entries for keys the current side lacks. When both sides give a
 * key different values the default branch's (`main`) is kept, and `kept` counts those keys. Null when a hunk holds
 * anything else, which only a person or the thread can settle.
 */
export function mergeKeyedConflicts(text: string, main: KeyedMain): { text: string; kept: number } | null {
  const hunks = parseConflicts(text)
  if (!hunks.length) return null
  const merged = new Map<number, string[]>()
  let kept = 0
  for (const hunk of hunks) {
    const mainSide = new Map<string, string>()
    for (const line of main === 'current' ? hunk.current : hunk.incoming) {
      const key = line.trim() ? keyOf(line) : null
      if (key !== null && !mainSide.has(key)) mainSide.set(key, line)
    }
    const values = new Map<string, Set<string>>()
    const out: string[] = []
    for (const line of [...hunk.current, ...hunk.incoming]) {
      if (!line.trim()) continue
      const key = keyOf(line)
      if (key === null) return null
      const known = values.get(key)
      if (known) known.add(line.trim())
      else {
        values.set(key, new Set([line.trim()]))
        out.push(mainSide.get(key) ?? line)
      }
    }
    for (const known of values.values()) if (known.size > 1) kept += 1
    merged.set(hunk.index, out)
  }
  const all = lines(text)
  const result: string[] = []
  let at = 0
  for (const hunk of hunks) {
    const length = 1 + hunk.current.length + (hunk.base ? hunk.base.length + 1 : 0) + 1 + hunk.incoming.length + 1
    result.push(...all.slice(at, hunk.line), ...merged.get(hunk.index)!)
    at = hunk.line + length
  }
  result.push(...all.slice(at))
  return { text: result.join(eol(text)), kept }
}

/** A key given more than once in one object of a keyed file, with the zero-based lines that give it. */
export interface DuplicateKey {
  key: string
  lines: number[]
}

/**
 * Keys a keyed file gives more than once in the same object literal, which TypeScript refuses (TS1117). A merge that
 * Git calls clean leaves one when both sides added the same key in different places. Objects are told apart by the
 * lines that open (`{` at the end) and close (`}` at the start) them.
 */
export function duplicateKeys(text: string): DuplicateKey[] {
  const seen = new Map<string, number[]>()
  const scopes: number[] = [0]
  let next = 1
  for (const [index, line] of lines(text).entries()) {
    const trimmed = line.trim()
    if (trimmed.startsWith('}') && scopes.length > 1) scopes.pop()
    const key = keyOf(line)
    if (key !== null) {
      const id = `${scopes.at(-1)}\0${key}`
      seen.set(id, [...(seen.get(id) ?? []), index])
    }
    if (trimmed.endsWith('{')) scopes.push(next++)
  }
  return [...seen.entries()]
    .filter(([, at]) => at.length > 1)
    .map(([id, at]) => ({ key: id.slice(id.indexOf('\0') + 1), lines: at }))
}

/**
 * A keyed file with every duplicate key given once: the default branch's entry when `main` (its copy of the file) has
 * the key, else the first. `kept` counts the keys whose entries differed, where main's value was kept or, when main
 * lacks the key, the first one.
 */
export function dedupeKeys(text: string, main: string | null): { text: string; removed: number; kept: number } {
  const duplicates = duplicateKeys(text)
  if (!duplicates.length) return { text, removed: 0, kept: 0 }
  const mainLines = new Map<string, string>()
  for (const line of main === null ? [] : lines(main)) {
    const key = keyOf(line)
    if (key !== null && !mainLines.has(key)) mainLines.set(key, line.trim())
  }
  const all = lines(text)
  const drop = new Set<number>()
  let kept = 0
  for (const { key, lines: at } of duplicates) {
    const want = mainLines.get(key)
    const keep = at.find((index) => all[index]!.trim() === want) ?? at[0]!
    if (new Set(at.map((index) => all[index]!.trim())).size > 1) kept += 1
    for (const index of at) if (index !== keep) drop.add(index)
  }
  return { text: all.filter((_, index) => !drop.has(index)).join(eol(text)), removed: drop.size, kept }
}
