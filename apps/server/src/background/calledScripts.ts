import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ScriptReader } from '@ramu/shared/heavyCommands'
import { programName, shellCommands, SHELLS, type ShellCommand } from '@ramu/shared/shellLine'

/** A larger file is not a script someone wrote. */
const LARGEST_FILE = 128 * 1024
/** Files kept read, the longest unused dropped first. */
const KEPT_FILES = 200
/** Files looked for on behalf of one command, so a script that calls many others is not followed through all of them. */
const FILES_PER_COMMAND = 24
/** Jobs of one file followed from the one that was asked for. */
const LONGEST_CHAIN = 20

const kept = new Map<string, { mtimeMs: number; size: number; text: string }>()

/** A small file's text, read again only when it changed; null when it is not a small file. */
function textOf(path: string): string | null {
  const stat = statSync(path)
  if (!stat.isFile() || stat.size > LARGEST_FILE) return null
  const known = kept.get(path)
  const { mtimeMs, size } = stat
  const entry =
    known?.mtimeMs === mtimeMs && known.size === size ? known : { mtimeMs, size, text: readFileSync(path, 'utf8') }
  kept.delete(path)
  kept.set(path, entry)
  if (kept.size > KEPT_FILES) kept.delete(kept.keys().next().value!)
  return entry.text
}

const within = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel))
}

/** What a command calls: the files that may say it, the first that exists being the one, and what was asked of it. */
interface Call {
  files: string[]
  folder: string
  /** The jobs asked for by name; none means the file's first or only one. */
  jobs: string[]
  format: Format
  settings?: ReadonlyMap<string, string>
}

/** One job of a file: what it runs, and the jobs of the same file it needs first. */
interface Job {
  lines: string[]
  needs?: string[]
}

/** How one kind of file says what its jobs run. A file that is a script as a whole has one job, named ''. */
type Format = (text: string, settings: ReadonlyMap<string, string>) => Map<string, Job> | null

/**
 * Reads what a command calls, inside `roots` (the project and the thread's scratch folder) only: first which file and
 * job a command names, then what that job runs as plain shell lines, whatever the format. Judging those lines is the
 * caller's, as for any other line. It reads files and runs nothing; whatever cannot be read, or lies elsewhere, is
 * simply not known.
 */
export function scriptReader(roots: readonly string[]): ScriptReader {
  let allowed: string[] | null = null
  let files = 0
  const read = (path: string): string | null => {
    if (files >= FILES_PER_COMMAND) return null
    files += 1
    try {
      const real = realpathSync(path)
      allowed ??= roots.flatMap((root) => {
        try {
          return [realpathSync(root)]
        } catch {
          return []
        }
      })
      return allowed.some((root) => within(root, real)) ? textOf(real) : null
    } catch {
      return null
    }
  }
  return (command) => {
    const call = callOf(command)
    if (!call) return null
    for (const file of call.files) {
      const text = read(file)
      if (text === null) continue
      try {
        return commandsOf(call, call.format(text, call.settings ?? new Map()), file)
      } catch {
        // A file that is not what its name says tells nothing.
        return null
      }
    }
    return null
  }
}

function commandsOf(call: Call, jobs: Map<string, Job> | null, file: string): ShellCommand[] | null {
  if (!jobs) return null
  const first = [...jobs.keys()].find((name) => !name.startsWith('.'))
  const wanted = call.jobs.length ? [...call.jobs] : first === undefined ? [] : [first]
  const lines: string[] = []
  for (let index = 0; index < wanted.length && index < LONGEST_CHAIN; index += 1) {
    const job = jobs.get(wanted[index]!)
    if (!job) continue
    for (const need of job.needs ?? []) if (!wanted.includes(need)) wanted.push(need)
    lines.push(...job.lines)
  }
  if (!lines.length) return null
  // A package's scripts run in the folder of its file; a script on its own runs where it was called.
  return shellCommands(lines.join('\n'), jobs.has('') ? call.folder : dirname(file))
}

/** The folder a tool is told to work in, by its options, and what else it is given. */
function givenTo(words: readonly string[], cwd: string, folderFlag: RegExp, fileFlag: RegExp) {
  let folder = cwd
  let file: string | undefined
  const jobs: string[] = []
  const settings = new Map<string, string>()
  for (let index = 1; index < words.length; index += 1) {
    const word = words[index]!
    const setting = /^(\w+):?=(.*)$/.exec(word)
    if (folderFlag.test(word)) folder = resolve(folder, words[(index += 1)] ?? '')
    else if (fileFlag.test(word)) file = words[(index += 1)]
    else if (setting) settings.set(setting[1]!, setting[2]!)
    else if (!word.startsWith('-')) jobs.push(word)
  }
  return { folder, file, jobs, settings }
}

const upwards = (folder: string, names: readonly string[]): string[] => {
  const paths: string[] = []
  for (let at = folder; paths.length < FILES_PER_COMMAND; at = dirname(at)) {
    paths.push(...names.map((name) => join(at, name)))
    if (dirname(at) === at) break
  }
  return paths
}

/** Task runners by name: the files they read, whether they look in the folders above, and the files' format. */
const TASK_RUNNERS: Record<string, { names: string[]; format: Format; above?: boolean }> = {
  make: { names: ['GNUmakefile', 'makefile', 'Makefile'], format: makefile },
  gmake: { names: ['GNUmakefile', 'makefile', 'Makefile'], format: makefile },
  just: { names: ['justfile', 'Justfile', '.justfile'], format: makefile, above: true },
  task: { names: ['Taskfile.yml', 'Taskfile.yaml', 'taskfile.yml'], format: taskfile, above: true },
}
/** Package managers by name, with the file whose `scripts` or `tasks` they run. */
const SCRIPT_RUNNERS: Record<string, string[]> = {
  npm: ['package.json'],
  pnpm: ['package.json'],
  yarn: ['package.json'],
  bun: ['package.json'],
  composer: ['composer.json'],
  deno: ['deno.json', 'deno.jsonc'],
}
/** Programs that run a file in their own language, in which other programs are called by a string or a list. */
const INTERPRETERS = /^(python[\d.]*|node|tsx|ts-node|bun|deno|ruby|perl|php)$/

function callOf({ words, cwd }: ShellCommand): Call | null {
  const name = programName(words[0] ?? '')
  const runner = Object.hasOwn(TASK_RUNNERS, name) ? TASK_RUNNERS[name] : undefined
  if (runner) {
    if (!cwd) return null
    const { folder, file, jobs, settings } = givenTo(
      words,
      cwd,
      /^(-C|-d|--dir|--directory|--working-directory)$/,
      /^(-f|--file|--justfile|--taskfile)$/,
    )
    const files = file
      ? [resolve(folder, file)]
      : runner.above
        ? upwards(folder, runner.names)
        : runner.names.map((each) => join(folder, each))
    return { files, folder, jobs, settings, format: runner.format }
  }
  if (Object.hasOwn(SCRIPT_RUNNERS, name)) {
    const asked = ['run', 'run-script', 'task'].includes(words[1] ?? '') ? words[2] : words[1]
    // A filter or a folder names another package, which only the package manager can find.
    if (asked && !asked.startsWith('-') && !/[\\/.]/.test(asked))
      return cwd ? { files: upwards(cwd, SCRIPT_RUNNERS[name]!), folder: cwd, jobs: [asked], format: scripts } : null
  }
  return fileCall(words, cwd)
}

/** A script called by its own name, or handed to the program that runs it. */
function fileCall(words: readonly string[], cwd: string | undefined): Call | null {
  const name = programName(words[0] ?? '')
  const handed = SHELLS.has(name) || ['.', 'source'].includes(words[0]!) || INTERPRETERS.test(name)
  const called = handed
    ? words.slice(1).find((word) => !word.startsWith('-') && word !== 'run')
    : /[\\/]/.test(words[0]!)
      ? words[0]
      : undefined
  // `bash -n` reads the script for mistakes and runs none of it.
  if (!called || (SHELLS.has(name) && words[1] === '-n') || /[$*]/.test(called)) return null
  const path = called.replace(/^~(?=\/)/, homedir())
  if (!isAbsolute(path) && !cwd) return null
  const file = isAbsolute(path) ? path : join(cwd!, path)
  const shell = SHELLS.has(name) || words[0] === '.' || words[0] === 'source' || /\.(sh|bash|zsh)$/.test(called)
  const code = INTERPRETERS.test(name) || /\.(py|[cm]?[jt]s|rb|pl|php)$/.test(called)
  return {
    files: [file],
    folder: cwd ?? dirname(file),
    jobs: [],
    format: (text) => {
      const by = /^#!.*?(\w[\w.]*)\s*$/m.exec(text.slice(0, 100).split('\n')[0] ?? '')?.[1] ?? ''
      if (shell || SHELLS.has(by)) return shellScript(text)
      return code || INTERPRETERS.test(by) ? program(text) : null
    },
  }
}

// Which branch of a `case` runs depends on what the script is given, so what is in them says nothing.
const shellScript = (text: string) => new Map([['', { lines: [text.replace(/^[ \t]*case\b[\s\S]*?\besac\b/gm, '')] }]])

const STRING = String.raw`(?:[rbf]?"(?:[^"\\\n]|\\.)*"|[rbf]?'(?:[^'\\\n]|\\.)*'|` + '`(?:[^`\\\\$]|\\\\.)*`)'
/** `run(["make", "all"])`, `spawnSync('make', ['all'])`, `os.system("make all")`, `exec('make all', …)`. */
const CALLS = new RegExp(
  String.raw`\b(?:run|call|check_call|check_output|Popen|system|exec\w*|spawn\w*|execa\w*|shell_exec|passthru|proc_open)\s*\(\s*(\[[^\]]{0,2000}\]|${STRING}(?:\s*,\s*\[[^\]]{0,2000}\])?)`,
  'g',
)

/** What a program in another language calls, as far as it says so in plain strings. */
function program(text: string): Map<string, Job> | null {
  const code = text.replace(/^\s*(#|\/\/).*$/gm, '')
  const lines = [...code.matchAll(CALLS)].flatMap(([, given]) => {
    const strings = [...given!.matchAll(new RegExp(STRING, 'g'))].map(([word]) => word.replace(/^[rbf]?.|.$/g, ''))
    const listed = given!.includes('[')
    if (!strings.length) return []
    return [listed ? strings.map((word) => `'${word.replace(/'/g, '')}'`).join(' ') : strings[0]!]
  })
  return lines.length ? new Map([['', { lines }]]) : null
}

/** The `scripts` or `tasks` of a package.json, composer.json or deno.json. */
function scripts(text: string): Map<string, Job> {
  const parsed = JSON.parse(text) as { scripts?: Record<string, unknown>; tasks?: Record<string, unknown> }
  const jobs = new Map<string, Job>()
  for (const [name, value] of Object.entries(parsed.scripts ?? parsed.tasks ?? {})) {
    const command = value && typeof value === 'object' && 'command' in value ? value.command : value
    const lines = (Array.isArray(command) ? command : [command]).filter((line) => typeof line === 'string')
    // Composer names another script with an `@`.
    jobs.set(name, {
      lines: lines.filter((line) => !line.startsWith('@')),
      needs: lines.filter((line) => line.startsWith('@')).map((line) => line.slice(1)),
    })
  }
  return jobs
}

/** The tasks of a Taskfile: their `cmds`, a `cmd`, or the line itself, and their `deps`. */
function taskfile(text: string): Map<string, Job> {
  const jobs = new Map<string, Job>()
  const tasks = text
    .slice(text.search(/^tasks:\s*$/m))
    .split('\n')
    .slice(1)
  const depth = /^(\s+)\S/.exec(tasks.find((line) => /^\s+[^\s#]/.test(line)) ?? '')?.[1]
  if (!depth) return jobs
  let job: Required<Job> | null = null
  let list: 'lines' | 'needs' | null = null
  const plain = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2')
  for (const line of tasks) {
    if (/^\S/.test(line) && !line.startsWith('#')) break
    const head = new RegExp(`^${depth}(["']?)([^\\s"'#][^"']*?)\\1:(?:\\s+(.*))?$`).exec(line)
    if (head) {
      job = { lines: head[3] && !/^[|>{[]/.test(head[3]) ? [plain(head[3])] : [], needs: [] }
      jobs.set(head[2]!, job)
      list = null
      continue
    }
    if (!job) continue
    const key = /^\s+(\w+):\s*(.*)$/.exec(line)
    const item = /^\s*-\s+(?:cmd:\s*)?(.*)$/.exec(line)
    const inner = /^\s*-\s+task:\s*(\S+)/.exec(line)
    if (inner) job.needs.push(inner[1]!)
    else if (item && list) {
      if (!/^[|>]/.test(item[1]!)) job[list].push(plain(item[1]!))
    } else if (key) {
      list = key[1] === 'cmds' || key[1] === 'cmd' ? 'lines' : key[1] === 'deps' ? 'needs' : null
      const listed = /^\[(.*)\]$/.exec(key[2]!)?.[1]
      if (list && listed) job[list].push(...listed.split(',').map(plain))
      else if (key[1] === 'cmd' && key[2]) job.lines.push(plain(key[2]))
    } else if (list === 'lines' && line.trim()) job.lines.push(line.trim())
  }
  for (const each of jobs.values()) each.lines = each.lines.map((line) => line.replace(/\{\{.*?\}\}/g, ''))
  return jobs
}

/** The targets of a Makefile or the recipes of a justfile, with the variables both let a line name. */
function makefile(text: string, settings: ReadonlyMap<string, string>): Map<string, Job> {
  const rules = new Map<string, Required<Job>>()
  const values = new Map<string, string>()
  let current: string[] = []
  for (const line of text.replace(/\\\n/g, ' ').split('\n')) {
    if (/^(\t| {2,})\S/.test(line) && current.length) {
      for (const target of current) rules.get(target)!.lines.push(line.trim())
      continue
    }
    const value = /^(?:export\s+)?(\w+)\s*[:?]?=\s*(.*)$/.exec(line)
    const rule = value ? null : /^([^\s#:][^:#=]*?)(?:\s+[^:]*=[^:]*)?:(?!=)([^#;]*)/.exec(line)
    if (value) values.set(value[1]!, value[2]!.replace(/^(["'])(.*)\1$/, '$2'))
    if (value || !rule) {
      if (line.trim() && !line.startsWith('#')) current = []
      continue
    }
    current = rule[1]!.trim().split(/\s+/)
    for (const target of current) {
      const known = rules.get(target) ?? { needs: [], lines: [] }
      known.needs.push(...rule[2]!.trim().split(/\s+/).filter(Boolean))
      rules.set(target, known)
    }
  }
  for (const [name, value] of settings) values.set(name, value)
  for (const rule of rules.values()) rule.lines = rule.lines.map((line) => recipeLine(line, values))
  return rules
}

/** A recipe's line as the shell gets it: its marks gone, its variables filled in and its functions left out. */
function recipeLine(line: string, values: ReadonlyMap<string, string>): string {
  let text = line.replace(/^[@+-]+\s*/, '')
  // A variable's value may name another one.
  for (let round = 0; round < 3; round += 1)
    text = text.replace(/(?<!\$)\$[({](\w+)[)}]|\{\{\s*(\w+)\s*\}\}/g, (_whole, make?: string, just?: string) =>
      make === 'MAKE' ? 'make' : (values.get(make ?? just ?? '') ?? '').slice(0, 1000),
    )
  // Innermost first, since functions stand in each other: `$(if $(X),--fast)`.
  for (let round = 0; round < 5; round += 1) text = text.replace(/(?<!\$)\$\([^()]*\)/g, '')
  return text.replace(/\$\$/g, '$').slice(0, 4000)
}
