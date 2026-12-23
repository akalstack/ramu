import { closeSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { programName, shellCommands, SHELLS, type ShellCommand } from '@ramu/shared/shellLine'
import type { ScriptReader } from '@ramu/shared/heavyCommands'

/** A larger file is not a script someone wrote. */
const LARGEST_FILE = 128 * 1024
/** Files kept read, the longest unused dropped first. */
const KEPT_FILES = 200
/** Files looked at for one command, so a script that calls many others is not followed through all of them. */
const FILES_PER_COMMAND = 12
/** Targets of one Makefile followed from the one that was asked for. */
const LONGEST_CHAIN = 20

interface Kept {
  mtimeMs: number
  size: number
  text: string
}
const kept = new Map<string, Kept>()

/** A small file's text, read again only when it changed; null when it cannot be read or is not a small file. */
function textOf(path: string): string | null {
  const { mtimeMs, size } = statSync(path)
  const known = kept.get(path)
  if (known && known.mtimeMs === mtimeMs && known.size === size) {
    kept.delete(path)
    kept.set(path, known)
    return known.text
  }
  if (size > LARGEST_FILE || !statSync(path).isFile()) return null
  const fd = openSync(path, 'r')
  try {
    const text = readFileSync(fd, 'utf8')
    kept.set(path, { mtimeMs, size, text })
    if (kept.size > KEPT_FILES) kept.delete(kept.keys().next().value!)
    return text
  } finally {
    closeSync(fd)
  }
}

const within = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel))
}

const realFolder = (path: string): string | null => {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/**
 * Reads what a command calls: a make target's recipe, a package script or a shell script, inside `roots` (the project
 * and the thread's scratch folder) only. It reads files and runs nothing; whatever cannot be read, or lies elsewhere,
 * is simply not known.
 */
export function scriptReader(roots: readonly string[]): ScriptReader {
  let allowed: string[] | null = null
  let files = 0
  const read = (path: string): string | null => {
    if (files >= FILES_PER_COMMAND) return null
    files += 1
    try {
      const real = realpathSync(path)
      allowed ??= roots.flatMap((root) => realFolder(root) ?? [])
      return allowed.some((root) => within(root, real)) ? textOf(real) : null
    } catch {
      return null
    }
  }
  return (command) => {
    const { words, cwd } = command
    const name = programName(words[0] ?? '')
    if (name === 'make' || name === 'gmake') return cwd ? makeRecipe(words.slice(1), cwd, read) : null
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) return cwd ? packageScript(words.slice(1), cwd, read) : null
    return shellScript(words, cwd, read)
  }
}

type Read = (path: string) => string | null

function shellScript(words: string[], cwd: string | undefined, read: Read): ShellCommand[] | null {
  const called = ['.', 'source'].includes(words[0]!)
    ? words[1]
    : SHELLS.has(programName(words[0]!))
      ? words.slice(1).find((word) => !word.startsWith('-'))
      : words[0]!.includes('/')
        ? words[0]
        : undefined
  // `bash -n` reads the script for mistakes and runs none of it.
  if (!called || words[1] === '-n' || /[$*]/.test(called)) return null
  const path = called.replace(/^~(?=\/)/, homedir())
  if (!isAbsolute(path) && !cwd) return null
  const named = SHELLS.has(programName(words[0]!)) || /\.(sh|bash|zsh)$/.test(called)
  const text = read(isAbsolute(path) ? path : join(cwd!, path))
  if (text === null || (!named && !/^#!.*\b(ba|z|da|k)?sh\b/.test(text.slice(0, 100)))) return null
  // Which branch of a `case` runs depends on what the script is given, so what is in them says nothing.
  return shellCommands(text.replace(/^[ \t]*case\b[\s\S]*?\besac\b/gm, ''), cwd)
}

/** The script `pnpm run name` runs, from the nearest package.json. */
function packageScript(args: string[], cwd: string, read: Read): ShellCommand[] | null {
  // A filter or a folder names another package, which only the package manager can find.
  if (args[0]?.startsWith('-')) return null
  const name = args[0] === 'run' || args[0] === 'run-script' ? args[1] : args[0]
  if (!name) return null
  for (let folder = cwd; ; folder = dirname(folder)) {
    const text = read(join(folder, 'package.json'))
    if (text !== null) {
      try {
        const script = (JSON.parse(text) as { scripts?: Record<string, unknown> }).scripts?.[name]
        return typeof script === 'string' ? shellCommands(script, folder) : null
      } catch {
        return null
      }
    }
    if (dirname(folder) === folder) return null
  }
}

/** What the asked targets of a Makefile run, with the targets they need first. */
function makeRecipe(args: string[], cwd: string, read: Read): ShellCommand[] | null {
  let folder = cwd
  let file: string | undefined
  const targets: string[] = []
  const given = new Map<string, string>()
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    const setting = /^(\w+):?=(.*)$/.exec(arg)
    if (arg === '-C' || arg === '--directory') folder = resolve(folder, args[(index += 1)] ?? '')
    else if (arg === '-f' || arg === '--file') file = args[(index += 1)]
    else if (setting) given.set(setting[1]!, setting[2]!)
    else if (!arg.startsWith('-')) targets.push(arg)
  }
  const text = (file ? [file] : ['GNUmakefile', 'makefile', 'Makefile'])
    .map((name) => read(resolve(folder, name)))
    .find((found) => found !== null)
  if (!text) return null
  const rules = new Map<string, { needs: string[]; recipe: string[] }>()
  const values = new Map<string, string>()
  let current: string[] = []
  for (const line of text.replace(/\\\n/g, ' ').split('\n')) {
    if (line.startsWith('\t')) {
      for (const target of current) rules.get(target)!.recipe.push(line.slice(1))
      continue
    }
    const value = /^(?:export\s+)?(\w+)\s*[:?]?=\s*(.*)$/.exec(line)
    const rule = value ? null : /^([^\s#:][^:#=]*):(?!=)([^#;]*)/.exec(line)
    if (value) values.set(value[1]!, value[2]!)
    if (value || !rule) {
      if (line.trim() && !line.startsWith('#')) current = []
      continue
    }
    current = rule[1]!.trim().split(/\s+/)
    for (const target of current) {
      const known = rules.get(target) ?? { needs: [], recipe: [] }
      known.needs.push(...rule[2]!.trim().split(/\s+/).filter(Boolean))
      rules.set(target, known)
    }
  }
  for (const [name, value] of given) values.set(name, value)
  const wanted = targets.length ? targets : [...rules.keys()].filter((name) => !name.startsWith('.')).slice(0, 1)
  const lines: string[] = []
  for (let index = 0; index < wanted.length && index < LONGEST_CHAIN; index += 1) {
    const rule = rules.get(wanted[index]!)
    if (!rule) continue
    for (const need of rule.needs) if (!wanted.includes(need)) wanted.push(need)
    lines.push(...rule.recipe.map((line) => makeLine(line, values)))
  }
  return shellCommands(lines.join('\n'), folder)
}

/** A recipe's line as the shell gets it: make's own marks gone, its variables filled in and its functions left out. */
function makeLine(line: string, values: ReadonlyMap<string, string>): string {
  let text = line.replace(/^\s*[@+-]+\s*/, '')
  // A variable's value may name another one.
  for (let round = 0; round < 3; round += 1)
    text = text.replace(/(?<!\$)\$[({](\w+)[)}]/g, (_whole, name: string) =>
      name === 'MAKE' ? 'make' : (values.get(name) ?? '').slice(0, 1000),
    )
  // Innermost first, since functions stand in each other: `$(if $(X),--fast)`.
  for (let round = 0; round < 5; round += 1) text = text.replace(/(?<!\$)\$\([^()]*\)/g, '')
  return text.replace(/\$\$/g, '$').slice(0, 4000)
}
