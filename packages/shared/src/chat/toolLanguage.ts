// Which language each part of a tool call is in, so both apps colour the same parts. Only what the tool, a field's name
// or a file name says, or what parses as JSON, is ever coloured: a guess would paint plain words as code.

import { ADDED_LANGUAGES } from '@ramu/shared/workspace/codeLanguage'

/** Text of one language, or of none, on whole lines. */
export interface CodeSection {
  text: string
  language?: string
}

/** Longer text stays plain: colouring it would hold up the row it opens in. */
export const MAX_TOOL_COLOR = 10_000
/** Longer text is not even read for whether it is JSON. */
const MAX_TOOL_PARSED = 200_000

/** The languages a file's extension stands for here. Prose (.md, .txt) reads better plain. */
const EXTENSIONS: Record<string, string> = Object.fromEntries(
  (
    'js jsx mjs cjs ts tsx mts cts py rb rs go java c h cpp cc hpp cs php swift kt kts sql css scss html xml svg ' +
    'json jsonc yaml yml ini sh bash zsh lua dart ex exs scala'
  )
    .split(' ')
    .concat(ADDED_LANGUAGES.flatMap(({ extensions }) => extensions))
    .map((extension) => [extension, extension]),
)

/** The language a file's name says, or none. */
export function fileLanguage(path: string): string | undefined {
  const name = path.trim().split(/[\\/]/).at(-1)!.toLowerCase()
  if (name === 'dockerfile') return 'dockerfile'
  return name.includes('.') ? EXTENSIONS[name.split('.').at(-1)!] : undefined
}

const INTERPRETERS: Record<string, string> = {
  python: 'py',
  node: 'js',
  bun: 'js',
  deno: 'ts',
  tsx: 'ts',
  ruby: 'rb',
  php: 'php',
  psql: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  duckdb: 'sql',
}

/** The language a program runs, by its name ("python3"). */
function programLanguage(name: string): string | undefined {
  for (const word of name.toLowerCase().split(/[^a-z]+/))
    if (Object.hasOwn(INTERPRETERS, word)) return INTERPRETERS[word]
  return undefined
}

/**
 * A command in sections: shell, and each script fed to it (`python3 - <<'E'`, `cat > app.ts <<'E'`) in the language of
 * the program that runs it or the file it is written to. The sections joined by line breaks are the command.
 */
export function commandSections(command: string): CodeSection[] {
  const sections: CodeSection[] = []
  let shell: string[] = []
  const flush = () => {
    if (shell.length) sections.push({ text: shell.join('\n'), language: 'sh' })
    shell = []
  }
  const lines = command.split('\n')
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    shell.push(line)
    const start = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1/.exec(line)
    if (!start) continue
    // The start of a long command may be cut before the script ends.
    let end = at + 1
    while (end < lines.length && lines[end]!.trim() !== start[2]) end++
    const written = /(?:>>?|\btee(?:\s+-a)?)\s*(['"]?)([\w@~./+-]+)\1/.exec(line.replace(start[0], ''))
    // The program the script goes to is the last one before it: `cd app && python3 -`.
    const program = line
      .slice(0, start.index)
      .split(/&&|\|\||[;|(]/)
      .at(-1)!
      .trim()
    const words = program
      .split(/\s+/)
      .filter((word) => !/^\w+=/.test(word) && !/^(?:sudo|env|uv|run|npx|pnpm|exec)$/.test(word))
    const language = (written && fileLanguage(written[2]!)) ?? programLanguage(words[0]?.split('/').at(-1) ?? '')
    if (language && end > at + 1) {
      flush()
      sections.push({ text: lines.slice(at + 1, end).join('\n'), language })
      at = end - 1
    } else {
      shell.push(...lines.slice(at + 1, end))
      at = end - 1
    }
  }
  flush()
  return sections
}

/** The object or list a text is, or none: a number or a quoted word alone reads as text. */
export function jsonValue(text: string): object | undefined {
  if (!/^\s*[[{]/.test(text)) return undefined
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' ? value : undefined
  } catch {
    return undefined
  }
}

/** Names as they compare: "old_string", "oldString" and "Old string" are one. */
const plainName = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')

const PATH = /^(?:(?:absolute|notebook)?(?:file)?path|filename|targetfile)$/
/** Fields that hold a file's own words, so its name says their language. */
const CONTENT = /^(?:contents?|text|code|source|(?:old|new)(?:string|str|source|text)|filetext|inserttext)$/
const CODE = /^(?:code|script|source|snippet|program|content|function|expression)$/
/** Fields named after the language they hold. */
const NAMED: Record<string, string> = {
  sql: 'sql',
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  html: 'html',
  css: 'css',
  yaml: 'yaml',
  patch: 'diff',
  diff: 'diff',
  bash: 'sh',
  command: 'sh',
  cmd: 'sh',
}

/** The language of the code a tool takes, where its name says so. The browser tools named here run it in the page. */
function toolLanguage(tool: string): string | undefined {
  if (/(?:^|[^a-z])sql(?:$|[^a-z])/i.test(tool)) return 'sql'
  if (/python/i.test(tool)) return 'py'
  return /javascript|js_repl|evaluate_script|browser_(?:run_code|evaluate)/i.test(tool) ? 'js' : undefined
}

/** The language of one field of a tool's input, by its value, its name, the fields beside it or its tool. */
export function fieldLanguage(
  { name, value }: { name: string; value: string },
  fields: readonly { name: string; value: string }[],
  tool: string,
  /** The file the call names, where its field is not among these. */
  path = fields.find((field) => PATH.test(plainName(field.name)))?.value,
): string | undefined {
  if (value.length > MAX_TOOL_COLOR) return undefined
  if (jsonValue(value)) return 'json'
  const named = plainName(name)
  if (path && CONTENT.test(named)) return fileLanguage(path)
  if (CODE.test(named)) {
    const said = fields.find((field) => /^lang(?:uage)?$/.test(plainName(field.name)))?.value.toLowerCase()
    return said === undefined ? toolLanguage(tool) : (EXTENSIONS[said] ?? NAMED[said] ?? programLanguage(said))
  }
  // One word is as likely the name of an action as a command that runs.
  if (named === 'command' && !/\s/.test(value.trim())) return undefined
  if (Object.hasOwn(NAMED, named)) return NAMED[named]
  return /^(?:query|statement)$/.test(named) && toolLanguage(tool) === 'sql' ? 'sql' : undefined
}

/** The language of an input or an output that came as one text: JSON by its form, else what its tool takes. */
export function textLanguage(text: string, tool = ''): string | undefined {
  if (text.length > MAX_TOOL_PARSED) return undefined
  if (jsonValue(text)) return 'json'
  if (/patch/i.test(tool) && /^\*\*\* Begin Patch|^@@ |^diff --git /m.test(text)) return 'diff'
  return tool ? toolLanguage(tool) : undefined
}

/** The whole input of a call, as text laid out to read, in sections to colour. */
export function inputSections(text: string, command: string | undefined, tool?: string): CodeSection[] {
  if (command !== undefined && text.startsWith(command)) {
    const rest = text.slice(command.length)
    return [...commandSections(command), ...(rest ? [{ text: rest.replace(/^\n/, '') }] : [])]
  }
  return [{ text, language: textLanguage(text, tool) }]
}
