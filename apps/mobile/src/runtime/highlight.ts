// Syntax highlighting for chat code, files and diffs. Pure (no React), so it is unit-tested in Node.
import hljs from 'highlight.js/lib/core'
import type { HLJSApi, Language, LanguageFn, Mode } from 'highlight.js'
import { ADDED_LANGUAGES, codeLanguage } from '@ramu/shared/workspace/codeLanguage'
import { MAX_TOOL_COLOR, type CodeSection } from '@ramu/shared/chat/toolLanguage'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import dart from 'highlight.js/lib/languages/dart'
import diff from 'highlight.js/lib/languages/diff'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import elixir from 'highlight.js/lib/languages/elixir'
import go from 'highlight.js/lib/languages/go'
import haskell from 'highlight.js/lib/languages/haskell'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import lua from 'highlight.js/lib/languages/lua'
import markdown from 'highlight.js/lib/languages/markdown'
import odin from 'highlight.js/lib/languages/odin'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scala from 'highlight.js/lib/languages/scala'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

/** The words that make a language readable: enough for highlight.js where neither it nor its authors have a grammar. */
interface Words {
  keyword: string
  type: string
  literal: string
  comment: string
  /** Strings over several lines in three quotes, which some languages have. */
  tripleQuotes?: boolean
  /** Lines that start with this are text of a string over several lines. */
  stringLine?: RegExp
}

const small =
  ({ keyword, type, literal, comment, tripleQuotes, stringLine }: Words): LanguageFn =>
  (hljs: HLJSApi): Language => {
    const strings: Mode[] = [
      ...(tripleQuotes ? [{ scope: 'string', begin: /"""/, end: /"""/, contains: [hljs.BACKSLASH_ESCAPE] }] : []),
      ...(stringLine ? [{ scope: 'string', begin: stringLine, end: /$/ }] : []),
      hljs.QUOTE_STRING_MODE,
      { scope: 'string', begin: /'(?:\\[^\n]{1,10}?|[^\\'\n])'/ },
    ]
    return {
      keywords: { $pattern: /[A-Za-z_]\w*/, keyword, type, literal },
      contains: [
        hljs.COMMENT(comment, '$'),
        // `r#"…"#`, with as many marks at its end as at its start.
        hljs.END_SAME_AS_BEGIN({ scope: 'string', begin: /\br(#*)"/, end: /"(#*)/ }),
        ...strings,
        { scope: 'meta', begin: /@#?[A-Za-z_][\w.]*/ },
        {
          scope: 'number',
          begin:
            /\b0(?:[xX][\da-fA-F_]+|[oO][0-7_]+|[bB][01_]+)(?:[uif]\d+)?\b|\b\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?(?:_?[uif]\d+)?\b/,
        },
        { scope: 'type', begin: /\b[A-Z]\w*/, keywords: { literal } },
        { scope: 'title.function', begin: /\b[a-z_]\w*(?=\s*\()/, keywords: { keyword, type } },
      ],
    }
  }

/** By the language's id in `ADDED_LANGUAGES`. */
export const SMALL_GRAMMARS: Record<string, LanguageFn> = {
  blood: small({
    keyword:
      'fn struct enum trait impl service layer bundle type test prop namespace pub priv mut move view linear shareable ' +
      'extern default dyn if else match loop while for in continue return break try catch defer errdefer provide scope ' +
      'with_timeout fork all race_ok race let const requires ensures needs fails where from is assert fail quote self Self',
    type: 'bool str u8 u16 u32 u64 i8 i16 i32 i64 f16 f32 f64 simd buf',
    literal: 'true false',
    comment: '//',
    tripleQuotes: true,
  }),
  zig: small({
    keyword:
      'const var fn while for extern packed export pub noalias inline comptime volatile align linksection threadlocal ' +
      'allowzero noinline callconv struct enum union opaque asm unreachable break return continue defer errdefer resume ' +
      'suspend nosuspend try catch if else switch orelse test and or error usingnamespace',
    type:
      'bool void noreturn type anyerror anyframe anytype anyopaque u8 u16 u32 u64 u128 i8 i16 i32 i64 i128 isize usize ' +
      'f16 f32 f64 f80 f128 comptime_int comptime_float',
    literal: 'true false null undefined',
    comment: '//',
    stringLine: /\\\\/,
  }),
  gleam: small({
    keyword: 'as use case if fn import let assert pub type opaque const todo panic else echo external',
    type: '',
    literal: 'True False Nil',
    comment: '//',
  }),
  mojo: small({
    keyword:
      'fn def struct trait class alias comptime var let imm mut out ref owned borrowed inout if elif else for while in is ' +
      'not and or break continue return pass raise raises try except finally with as import from lambda yield async await ' +
      'assert del global nonlocal capturing escaping',
    type: 'int float bool str bytes list dict set tuple object',
    literal: 'True False None',
    comment: '#',
    tripleQuotes: true,
  }),
  moonbit: small({
    keyword:
      'fn fnalias let const struct enum trait impl type typealias suberror test package import derive with guard if while ' +
      'break continue return try catch raise noraise match lexmatch using else as in is loop for async defer errdefer mut ' +
      'pub priv readonly extern self Self',
    type: '',
    literal: 'true false',
    comment: '//',
    stringLine: /[#$]\|/,
  }),
}

// The desktop colours code with Monaco, which needs a DOM; highlight.js is the pure-JS equivalent, with a VS Code palette.
const grammars = {
  bash,
  c,
  cpp,
  csharp,
  css,
  dart,
  diff,
  dockerfile,
  elixir,
  go,
  haskell,
  ini,
  java,
  javascript,
  json,
  kotlin,
  lua,
  markdown,
  odin,
  php,
  python,
  ruby,
  rust,
  scala,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml,
  ...SMALL_GRAMMARS,
}
for (const [name, grammar] of Object.entries(grammars)) hljs.registerLanguage(name, grammar)

/** `codeLanguage` names (a fence label or a file extension) to highlight.js grammars. */
const GRAMMAR: Record<string, string> = {
  ...Object.fromEntries(
    ADDED_LANGUAGES.filter(({ id }) => Object.hasOwn(grammars, id)).flatMap(({ id, extensions }) =>
      extensions.map((extension) => [extension, id]),
    ),
  ),
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  py: 'python',
  sh: 'bash',
  zsh: 'bash',
  bash: 'bash',
  json: 'json',
  jsonc: 'json',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  vue: 'xml',
  css: 'css',
  scss: 'scss',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  sql: 'sql',
  rs: 'rust',
  go: 'go',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  diff: 'diff',
  patch: 'diff',
  toml: 'ini',
  ini: 'ini',
  env: 'ini',
  dockerfile: 'dockerfile',
}
/** Above this, code stays plain so a huge log or file never stalls the phone. */
const MAX_HIGHLIGHT = 100_000

/** `mark` is set on words a find is on: every match, and the one being shown. */
export type Token = { text: string; scope?: string; mark?: 'match' | 'current' }

/** The grammar for a fenced block (`hint` is its label) or a file (`hint` is its path). */
export function grammarFor(source: string, hint?: string): string | undefined {
  const fromPath = hint && /[./]/.test(hint) ? hint.split('/').at(-1)!.toLowerCase() : undefined
  if (fromPath === 'dockerfile') return 'dockerfile'
  const language = codeLanguage(source, fromPath ? fromPath.split('.').at(-1) : hint)
  return GRAMMAR[language] ?? (hljs.getLanguage(language) ? language : undefined)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" }
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, name: string) => ENTITIES[name]!)

/** Highlighted source split into lines of tokens; `null` when it should stay plain (no grammar, or too large). */
export function highlightLines(source: string, grammar: string | undefined): Token[][] | null {
  if (!grammar || source.length > MAX_HIGHLIGHT || !hljs.getLanguage(grammar)) return null
  let html: string
  try {
    html = hljs.highlight(source, { language: grammar, ignoreIllegals: true }).value
  } catch {
    return null
  }
  const lines: Token[][] = [[]]
  const scopes: string[] = []
  for (const match of html.matchAll(/<span class="([^"]+)">|<\/span>|([^<]+)/g)) {
    if (match[1]) {
      scopes.push(match[1])
      continue
    }
    if (!match[2]) {
      scopes.pop()
      continue
    }
    const scope = scopes.at(-1)
    decode(match[2])
      .split('\n')
      .forEach((text, index) => {
        if (index) lines.push([])
        if (text) lines.at(-1)!.push({ text, scope })
      })
  }
  return lines
}

const plainLines = (text: string): Token[][] => text.split('\n').map((line) => (line ? [{ text: line }] : []))

/** A tool's text by its sections, each in its own language, as lines of tokens; `null` when all of it stays plain. */
export function highlightSections(sections: readonly CodeSection[]): Token[][] | null {
  if (sections.reduce((length, { text }) => length + text.length, 0) > MAX_TOOL_COLOR) return null
  let colored = false
  const lines = sections.flatMap(({ text, language }) => {
    const found = language ? highlightLines(text, grammarFor(text, language)) : null
    colored ||= !!found
    return found ?? plainLines(text)
  })
  return colored ? lines : null
}

/** The number and mark before each line of a file as agents read it ("12→"). */
const READ_LINE = /^(\s*\d+(?:→|\t|\| ))([^]*)$/

/** A file as an agent read it, coloured by the file's language with its line numbers left as they are. */
export function highlightRead(text: string, language: string): Token[][] | null {
  const lines = text.split('\n').map((line) => READ_LINE.exec(line) ?? [line, '', line])
  const colored = highlightSections([{ text: lines.map((line) => line[2]!).join('\n'), language }])
  return (
    colored && colored.map((tokens, index) => (lines[index]![1] ? [{ text: lines[index]![1]! }, ...tokens] : tokens))
  )
}
