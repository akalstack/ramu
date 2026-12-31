import type { HLJSApi, Language, LanguageFn, Mode } from 'highlight.js'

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
          begin: /\b0(?:[xX][\da-fA-F_]+|[oO][0-7_]+|[bB][01_]+)(?:[uif]\d+)?\b|\b\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?(?:_?[uif]\d+)?\b/,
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
