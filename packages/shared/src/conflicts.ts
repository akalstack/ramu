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

/**
 * A file of one-line `key: value,` entries (a translation catalog) with its conflicts merged by key: each hunk keeps
 * the current side's entries, then the incoming side's entries for keys the current side lacks. Null when a hunk holds
 * anything else, or when both sides give one key different values, which only a person or the thread can settle.
 */
export function mergeKeyedConflicts(text: string): string | null {
  const hunks = parseConflicts(text)
  if (!hunks.length) return null
  const merged = new Map<number, string[]>()
  for (const hunk of hunks) {
    const entries = new Map<string, string>()
    const out: string[] = []
    for (const line of [...hunk.current, ...hunk.incoming]) {
      if (!line.trim()) continue
      const match = KEYED_ENTRY.exec(line)
      if (!match) return null
      const key = match[1] ?? match[2] ?? match[3]!
      const known = entries.get(key)
      if (known === undefined) {
        entries.set(key, line.trim())
        out.push(line)
      } else if (known !== line.trim()) return null
    }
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
  return result.join(eol(text))
}
