/**
 * Reads a shell command line into the plain commands it runs, without running anything: enough of the shell's grammar
 * to see past quotes, redirections, variables, loops, conditions, groups and substitutions. It is a reader for
 * deciding what a line does, never for building one.
 */

/** One plain command of a line. */
export interface ShellCommand {
  /** Its words without quotes, redirections and leading assignments: `FOO=1 "make" test > log` gives make, test. */
  words: string[]
  /** `FOO=1` written before the command. */
  assignments: string[]
  /** The file it is given to read: `mysql app < dump.sql`. */
  input?: string
  /** Where it runs: the folder given for the line, followed through each `cd`; undefined when that is not known. */
  cwd?: string
}

/** What stands in a word where a substitution's output goes, since that is only known once it runs. */
export const SUBSTITUTED = '$()'

/** A longer line is read up to here: it is a script written to a file, not one to run. */
const LONGEST_LINE = 64 * 1024
/** Lines handed to a shell inside a line handed to a shell are followed this deep. */
const DEEPEST = 4
const LONGEST_VALUE = 2000

export const SHELLS: ReadonlySet<string> = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])
const HEREDOC = /^<<-?[ \t]*\\?(['"]?)([A-Za-z_][\w-]*)\1/
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/
/** Words of the shell's own that come before a command. */
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', '(', ')'])

export const programName = (word: string): string => word.split('/').at(-1) ?? word

interface Part {
  text: string
  /** The subshell or substitution it belongs to, since a `cd` inside one does not move what follows it. */
  scope: number
}

/**
 * The line cut at `&&`, `||`, `;`, `|`, `&`, new lines, groups and substitutions. Quoted text stays whole, comments and
 * the text a heredoc writes are left out, and a heredoc that a shell reads is cut like the rest.
 */
function split(line: string): { parts: Part[]; parents: number[] } {
  const parts: Part[] = []
  const parents = [-1]
  let scope = 0
  let part = ''
  /** What is open, innermost last. `(` is a group or a subshell; the others are a substitution inside a word. */
  const open: { char: '"' | '(' | '$(' | '`'; outer: string; scope: number }[] = []
  let heredocs: { end: string; script: boolean }[] = []
  const flush = () => {
    if (part.trim()) parts.push({ text: part, scope })
    part = ''
  }
  const enter = (char: '(' | '$(' | '`') => {
    open.push({ char, outer: part, scope })
    part = ''
    parents.push(scope)
    scope = parents.length - 1
  }
  const leave = () => {
    const closed = open.pop()!
    flush()
    scope = closed.scope
    part = closed.outer + (closed.char === '(' ? ' ' : SUBSTITUTED)
  }
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!
    const next = line[index + 1]
    const inside = open.at(-1)?.char
    if (char === '\\') {
      // A line carried over to the next one is one line.
      part += next === '\n' ? ' ' : char + (next ?? '')
      index += 1
    } else if (char === '$' && next === '(') {
      enter('$(')
      index += 1
    } else if (char === '`') {
      if (inside === '`') leave()
      else enter('`')
    } else if (inside === '"') {
      if (char === '"') open.pop()
      part += char
    } else if (char === '"') {
      open.push({ char, outer: '', scope })
      part += char
    } else if (char === "'") {
      const end = line.indexOf("'", index + 1)
      part += line.slice(index, end < 0 ? line.length : end + 1)
      index = end < 0 ? line.length : end
    } else if (char === '(') {
      const before = line[index - 1]
      enter(before === '<' || before === '>' || before === '=' ? '$(' : '(')
    } else if (char === ')') {
      if (inside === '(' || inside === '$(') leave()
      // The end of a pattern in `case`.
      else part = ''
    } else if (char === '#' && (index === 0 || /[\s;&|(]/.test(line[index - 1]!))) {
      const end = line.indexOf('\n', index)
      index = (end < 0 ? line.length : end) - 1
    } else if (char === '<' && next === '<' && line[index + 2] !== '<' && line[index - 1] !== '<') {
      const heredoc = HEREDOC.exec(line.slice(index, index + 200))
      if (heredoc) heredocs.push({ end: heredoc[2]!, script: SHELLS.has(programName(plainWords(part).words[0] ?? '')) })
      part += heredoc?.[0] ?? char
      index += (heredoc?.[0].length ?? 1) - 1
    } else if (char === '\n') {
      flush()
      for (const { end, script } of heredocs) {
        const body: string[] = []
        while (index < line.length - 1) {
          const stop = line.indexOf('\n', index + 1)
          const text = line.slice(index + 1, stop < 0 ? line.length : stop)
          index = stop < 0 ? line.length - 1 : stop
          if (text.trim() === end) break
          body.push(text)
        }
        if (script) for (const { text } of split(body.join('\n')).parts) parts.push({ text, scope })
      }
      heredocs = []
    } else if (char === ';' || char === '|') flush()
    // `2>&1`, `<&3` and `&> log` say where output goes; any other `&` ends a command.
    else if (char === '&' && next !== '>' && line[index - 1] !== '>' && line[index - 1] !== '<') flush()
    else part += char
  }
  while (open.length) {
    const left = open.at(-1)!
    if (left.char === '"') open.pop()
    else leave()
  }
  flush()
  return { parts, parents }
}

/** The part's words without quotes, and without where its input and output go. */
function tokens(text: string): { words: string[]; input?: string } {
  const found: string[] = []
  let input: string | undefined
  let word = ''
  /** A word has begun, which quotes alone do too: `""` is an empty word. */
  let begun = false
  /** The next word names a redirection's file, which the command reads or writes. */
  let target: '' | 'read' | 'write' = ''
  const end = () => {
    if (begun && target === 'read') input = word
    if (begun && !target) found.push(word)
    if (begun) target = ''
    word = ''
    begun = false
  }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!
    if (/\s/.test(char)) end()
    else if (char === "'" || char === '"') {
      begun = true
      for (index += 1; index < text.length && text[index] !== char; index += 1) {
        if (char === '"' && text[index] === '\\' && /["\\$`]/.test(text[index + 1] ?? '')) index += 1
        word += text[index]
      }
    } else if (char === '\\') {
      begun = true
      index += 1
      word += text[index] ?? ''
    } else if (char === '<' || char === '>' || (char === '&' && text[index + 1] === '>')) {
      // The digits before it are the stream it moves, not a word: `2>&1`.
      if (/^\d+$/.test(word)) {
        word = ''
        begun = false
      }
      end()
      const from = index
      while (/[<>&|-]/.test(text[index + 1] ?? '')) index += 1
      target = char === '<' && index === from ? 'read' : 'write'
    } else {
      begun = true
      word += char
    }
  }
  end()
  return { words: found, ...(input === undefined ? {} : { input }) }
}

/** A part's command, past the shell's own words and the assignments before it. */
function plainWords(text: string): Pick<ShellCommand, 'words' | 'assignments' | 'input'> {
  const { words, input } = tokens(text)
  let all = words
  while (all.length && KEYWORDS.has(all[0]!)) all = all.slice(1)
  // A function written on one line runs what is in it once it is called: `check() { make test; }`.
  if (all[1] === '{') all = all.slice(2)
  const assignments: string[] = []
  while (all.length && ASSIGNMENT.test(all[0]!)) assignments.push(all.shift()!)
  return { words: all, assignments, ...(input === undefined ? {} : { input }) }
}

/** `$NAME` and `${NAME}` where the line itself said what they are; any other stays as written. */
function expand(text: string, values: ReadonlyMap<string, string>): string {
  if (!values.size || !text.includes('$')) return text
  return text.replace(/'[^']*'|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (whole, braced?: string, bare?: string) => {
    const name = braced ?? bare
    return name === undefined ? whole : (values.get(name) ?? whole)
  })
}

/** `path` seen from `base`, with `.` and `..` worked out; undefined when part of it is only known once the line runs. */
export function pathFrom(base: string | undefined, path: string): string | undefined {
  if (/[$*?`]|^~/.test(path)) return undefined
  const windows = /^[A-Za-z]:[\\/]/.test(path)
  if (!windows && !path.startsWith('/') && base === undefined) return undefined
  const parts: string[] = []
  for (const part of (windows || path.startsWith('/') ? path : `${base}/${path}`).split(/[\\/]/)) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `${/^[A-Za-z]:$/.test(parts[0] ?? '') ? '' : '/'}${parts.join('/')}`
}

/** The plain commands a line runs, in order, with a line handed to a shell (`bash -c "…"`) or `eval` read like the rest. */
export function shellCommands(line: string, cwd?: string): ShellCommand[] {
  return read(line.slice(0, LONGEST_LINE), cwd, new Map(), 0)
}

function read(line: string, cwd: string | undefined, values: Map<string, string>, depth: number): ShellCommand[] {
  const { parts, parents } = split(line)
  const folders = new Map<number, string | undefined>([[0, cwd]])
  const folderOf = (scope: number): string | undefined => {
    if (!folders.has(scope)) folders.set(scope, folderOf(parents[scope] ?? 0))
    return folders.get(scope)
  }
  const found: ShellCommand[] = []
  for (const { text, scope } of parts) {
    const { words, assignments, input } = plainWords(expand(text, values))
    const said = words.length ? (words[0] === 'export' ? words.slice(1) : []) : assignments
    for (const entry of said) {
      const [, name, value] = ASSIGNMENT.exec(entry) ?? []
      if (name && value !== undefined && !value.includes(SUBSTITUTED) && value.length <= LONGEST_VALUE)
        values.set(name, value)
      else if (name) values.delete(name)
    }
    if (!words.length) continue
    const here = folderOf(scope)
    if (words[0] === 'cd') folders.set(scope, words[1] === undefined ? undefined : pathFrom(here, words[1]))
    const inner = depth < DEEPEST ? handedLine(words) : null
    if (inner !== null) found.push(...read(inner, here, new Map(values), depth + 1))
    else
      found.push({
        words,
        assignments,
        ...(input === undefined ? {} : { input }),
        ...(here === undefined ? {} : { cwd: here }),
      })
  }
  return found
}

/** The line a command hands to a shell: `bash -lc "make test"`, `env CI=1 sh -c '…'`, `eval "…"`. */
function handedLine(words: string[]): string | null {
  if (words[0] === 'eval') return words.slice(1).join(' ') || null
  const shell = words.findIndex((word) => SHELLS.has(programName(word)))
  // Only wrappers come before it: `ssh host bash -c "…"` runs on another machine, `echo bash -c x` runs nothing.
  if (shell < 0 || (shell > 0 && !WRAPS_SHELL.has(programName(words[0]!)))) return null
  for (let index = shell + 1; index < words.length; index += 1) {
    const word = words[index]!
    if (/^-[a-z]*c$/.test(word)) return words[index + 1] ?? null
    if (!word.startsWith('-')) return null
  }
  return null
}
const WRAPS_SHELL = new Set([
  'env',
  'time',
  'nice',
  'nohup',
  'caffeinate',
  'command',
  'exec',
  'sudo',
  'arch',
  'timeout',
])
