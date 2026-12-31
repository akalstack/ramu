/** A language the editor has no list entry for: its id there and in the grammars, its name, files and comments. */
export interface AddedLanguage {
  id: string
  name: string
  /** Without the dot, the usual one first. */
  extensions: readonly string[]
  /** Files known by name, in their usual case. */
  files?: readonly string[]
  line?: string
  block?: readonly [string, string]
}

/**
 * To colour one more language, add it here: both apps take its name, files and comment marks from this list. The
 * desktop then needs a grammar of that id in Shiki, or a pinned copy named in `editor/shiki.ts`; the phone one in
 * highlight.js, or a few words in `SMALL_GRAMMARS` in `runtime/highlight.ts`. Without a grammar it reads as plain text.
 */
export const ADDED_LANGUAGES: readonly AddedLanguage[] = [
  { id: 'blood', name: 'Blood', extensions: ['blood'], line: '//' },
  { id: 'zig', name: 'Zig', extensions: ['zig', 'zon'], line: '//' },
  { id: 'gleam', name: 'Gleam', extensions: ['gleam'], line: '//' },
  { id: 'mojo', name: 'Mojo', extensions: ['mojo', '🔥'], line: '#' },
  { id: 'moonbit', name: 'MoonBit', extensions: ['mbt', 'mbti'], line: '//' },
  { id: 'odin', name: 'Odin', extensions: ['odin'], line: '//', block: ['/*', '*/'] },
  { id: 'haskell', name: 'Haskell', extensions: ['hs', 'lhs'], line: '--', block: ['{-', '-}'] },
  { id: 'erlang', name: 'Erlang', extensions: ['erl', 'hrl'], line: '%' },
  { id: 'ocaml', name: 'OCaml', extensions: ['ml', 'mli'], block: ['(*', '*)'] },
  { id: 'nix', name: 'Nix', extensions: ['nix'], line: '#', block: ['/*', '*/'] },
  { id: 'toml', name: 'TOML', extensions: ['toml'], line: '#' },
  { id: 'make', name: 'Makefile', extensions: ['mk', 'makefile'], files: ['Makefile', 'GNUmakefile'], line: '#' },
  { id: 'cmake', name: 'CMake', extensions: ['cmake'], files: ['CMakeLists.txt'], line: '#' },
  { id: 'fish', name: 'Fish', extensions: ['fish'], line: '#' },
  { id: 'groovy', name: 'Groovy', extensions: ['groovy', 'gradle'], line: '//', block: ['/*', '*/'] },
  { id: 'prisma', name: 'Prisma', extensions: ['prisma'], line: '//' },
  { id: 'vue', name: 'Vue', extensions: ['vue'], block: ['<!--', '-->'] },
  { id: 'svelte', name: 'Svelte', extensions: ['svelte'], block: ['<!--', '-->'] },
  { id: 'astro', name: 'Astro', extensions: ['astro'], block: ['<!--', '-->'] },
  { id: 'diff', name: 'Diff', extensions: ['diff', 'patch'] },
]

/** A fence may name the language where a file has its extension. */
const addedFences = Object.fromEntries(
  ADDED_LANGUAGES.filter(({ id, extensions }) => !extensions.includes(id)).map(({ id, extensions }) => [
    id,
    id === 'make' ? 'makefile' : extensions[0]!,
  ]),
)
const addedNames = Object.fromEntries(
  ADDED_LANGUAGES.flatMap(({ name, extensions }) => extensions.map((extension) => [extension, name])),
)

const extensions: Record<string, string> = {
  ...Object.fromEntries(
    ADDED_LANGUAGES.flatMap((added) => added.extensions.map((extension) => [extension, extension])),
  ),
  ...addedFences,
  javascript: 'js',
  js: 'js',
  jsx: 'jsx',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  python: 'py',
  py: 'py',
  shell: 'sh',
  bash: 'sh',
  sh: 'sh',
  zsh: 'sh',
  // Terminal sessions are fenced under these names too; they read and highlight as shell.
  console: 'sh',
  terminal: 'sh',
  shellscript: 'sh',
  'shell-session': 'sh',
  json: 'json',
  html: 'html',
  xml: 'xml',
  css: 'css',
  scss: 'scss',
  yaml: 'yaml',
  yml: 'yaml',
  markdown: 'md',
  md: 'md',
  sql: 'sql',
  rust: 'rs',
  rs: 'rs',
  go: 'go',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  csharp: 'cs',
  cs: 'cs',
  ruby: 'rb',
  rb: 'rb',
  php: 'php',
  swift: 'swift',
  kotlin: 'kt',
  kt: 'kt',
  text: 'txt',
  plaintext: 'txt',
  txt: 'txt',
  // Fence names that differ from the file extension, so they get the explorer's icon and a readable name.
  fish: 'fish',
  powershell: 'ps1',
  pwsh: 'ps1',
  batch: 'bat',
  golang: 'go',
  'c++': 'cpp',
  elixir: 'ex',
  clojure: 'clj',
  perl: 'pl',
  objc: 'm',
  'objective-c': 'm',
  docker: 'dockerfile',
  protobuf: 'proto',
  terraform: 'tf',
  dotenv: 'env',
  patch: 'diff',
  nginx: 'conf',
  viml: 'vim',
}

/** Prefer the fence's language; infer only recognizable syntax in unlabeled blocks. */
export function codeLanguage(source: string, hint?: string): string {
  if (hint) {
    const name = hint.toLowerCase().trim()
    const extension = name.split(/[./\\]/).at(-1)!
    return extensions[name] ?? extensions[extension] ?? name
  }
  const text = source.trim()
  if (!text) return 'txt'
  try {
    const value: unknown = JSON.parse(text)
    if (value !== null && typeof value === 'object') return 'json'
  } catch {
    /* Other code. */
  }
  const typed = /\b(?:interface|type)\s+\w+\s*(?:[={<])|\b(?:const|let|function)\s+\w+[^\n]*:\s*\w+/.test(text)
  const jsx = /<\/?[A-Z][\w.]*(?:\s|>|\/)|\bclassName\s*=|\{[^\n]*\}\s*<\//.test(text)
  if (jsx) return typed ? 'tsx' : 'jsx'
  if (typed) return 'ts'
  if (/^\s*(?:from\s+\w[\w.]*\s+import\s|def\s+\w+\(|class\s+\w+.*:|import\s+\w[\w.]*\s*$)/m.test(text)) return 'py'
  if (/^#!.*\b(?:bash|sh|zsh)\b|^\s*(?:npm|pnpm|yarn|git|curl|sudo|echo|export)\s+/m.test(text)) return 'sh'
  if (/\b(?:const|let|var)\s+\w+\s*=|\b(?:function\s+\w+|console\.log)\s*\(|=>/.test(text)) return 'js'
  if (/<!doctype\s+html|<\/?(?:html|div|body|head|p|span)\b/i.test(text)) return 'html'
  if (/^[.#]?[\w\s.:#>,-]+\{\s*[\w-]+\s*:/m.test(text)) return 'css'
  if (/\b(?:SELECT\s+.+\s+FROM|CREATE\s+TABLE|INSERT\s+INTO|UPDATE\s+\w+\s+SET)\b/i.test(text)) return 'sql'
  if (/^\s*(?:pub\s+)?fn\s+\w+\s*\(|\b(?:impl|use)\s+\w+::/m.test(text)) return 'rs'
  if (/^package\s+\w+|^func\s+\w+\(/m.test(text)) return 'go'
  return 'txt'
}

const LANGUAGE_NAMES: Record<string, string> = {
  ...addedNames,
  ts: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  jsx: 'JSX',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  json: 'JSON',
  jsonc: 'JSON',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  sql: 'SQL',
  rs: 'Rust',
  go: 'Go',
  md: 'Markdown',
  yaml: 'YAML',
  yml: 'YAML',
  txt: 'Text',
  swift: 'Swift',
  kt: 'Kotlin',
  java: 'Java',
  rb: 'Ruby',
  c: 'C',
  cpp: 'C++',
  cs: 'C#',
  php: 'PHP',
  xml: 'XML',
  dockerfile: 'Dockerfile',
  ps1: 'PowerShell',
  bat: 'Batch',
  cmd: 'Batch',
  json5: 'JSON5',
  sass: 'Sass',
  less: 'Less',
  ini: 'INI',
  env: '.env',
  conf: 'Config',
  mdx: 'MDX',
  dart: 'Dart',
  lua: 'Lua',
  r: 'R',
  scala: 'Scala',
  ex: 'Elixir',
  exs: 'Elixir',
  clj: 'Clojure',
  pl: 'Perl',
  m: 'Objective-C',
  graphql: 'GraphQL',
  gql: 'GraphQL',
  proto: 'Protocol Buffers',
  tf: 'Terraform',
  hcl: 'HCL',
  gradle: 'Gradle',
  vim: 'Vim script',
  log: 'Log',
  csv: 'CSV',
  http: 'HTTP',
  mermaid: 'Mermaid',
  regex: 'Regex',
}

/** "TypeScript" for `ts`; an unknown extension reads as itself in capitals. */
export const languageName = (extension: string) => LANGUAGE_NAMES[extension.toLowerCase()] ?? extension.toUpperCase()

/** Languages whose files go by a name, not an extension, so the icon matches the explorer's for that file. */
const NAMED_FILES: Record<string, string> = { dockerfile: 'Dockerfile', makefile: 'Makefile' }

const PATH = /^(?:~|\.{1,2}|[A-Za-z]:)?[\\/]?(?:[\w.@+~-]+[\\/])+[\w.@+~-]*$/

/**
 * What a code block's header says: the file it names (` ```src/app.ts `), "Path" for a lone file path, or the language.
 * `icon` is a file name whose extension picks the file icon.
 */
export function codeBlockLabel(source: string, hint?: string): { label: string; icon: string; title?: string } {
  const named = hint?.trim()
  if (named && /[./\\]/.test(named) && /\.\w+$/.test(named)) {
    return { label: named.split(/[\\/]/).at(-1)!, icon: named, title: named }
  }
  const text = source.trim()
  if (!text.includes('\n') && !/\s/.test(text) && PATH.test(text))
    return { label: 'Path', icon: text.split(/[\\/]/).at(-1) || 'folder' }
  const extension = codeLanguage(source, hint)
  // Files known by name rather than extension take the explorer's icon for that name.
  const byName = NAMED_FILES[extension]
  return { label: languageName(extension), icon: byName ?? `file.${extension}` }
}

/** Drops the indentation every line shares, and blank lines at either end, as a list item's fenced block carries. */
export function dedentCode(source: string): string {
  const lines = source.split('\n')
  while (lines.length && !lines[0]!.trim()) lines.shift()
  while (lines.length && !lines.at(-1)!.trim()) lines.pop()
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length))
  return Number.isFinite(indent) && indent > 0 ? lines.map((line) => line.slice(indent)).join('\n') : lines.join('\n')
}
