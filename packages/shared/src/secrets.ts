/**
 * Credential detection for text that is about to be stored in memory or a skill, or sent to a model, and the references
 * a message carries instead of a secret's value. The server refuses or redacts with `findSecret` and `redactSecrets`,
 * which err towards refusing; the composers warn before sending with `findCredentials`, which flags only what is almost
 * certainly a credential, so a person is not stopped by hashes, IDs or code.
 */

/** Token shapes that are credentials by themselves. Each is anchored on a vendor prefix, so a match is rarely an accident. */
const KNOWN_FORMATS: { kind: string; pattern: string }[] = [
  { kind: 'Anthropic or OpenAI key', pattern: 'sk-[A-Za-z0-9_-]{20,}' },
  { kind: 'GitHub token', pattern: 'gh[pousr]_[A-Za-z0-9]{30,}' },
  { kind: 'GitHub token', pattern: 'github_pat_[A-Za-z0-9_]{22,}' },
  { kind: 'GitLab token', pattern: 'glpat-[A-Za-z0-9_-]{20,}' },
  { kind: 'Slack token', pattern: 'xox[abprs]-[A-Za-z0-9-]{10,}' },
  { kind: 'AWS access key', pattern: '(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}' },
  { kind: 'Google API key', pattern: 'AIza[0-9A-Za-z_-]{35}' },
  { kind: 'Stripe key', pattern: '(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}' },
  { kind: 'npm token', pattern: 'npm_[A-Za-z0-9]{36}' },
  { kind: 'SendGrid key', pattern: 'SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}' },
  { kind: 'JSON web token', pattern: 'eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}' },
  { kind: 'Private key', pattern: '-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----' },
  { kind: 'Bearer token', pattern: '\\b[Bb]earer\\s+[A-Za-z0-9._~+/=-]{24,}' },
  // https://user:password@host: a password embedded in a connection string or remote URL.
  { kind: 'Password in a URL', pattern: '[a-z][a-z0-9+.-]*://[^\\s/:@]+:(?![$<{%])[^\\s/@]{3,}@' },
]
// Not inside a longer word: `task-based-…` contains `sk-`.
const anchored = (pattern: string, flags = '') => new RegExp(`(?<![A-Za-z0-9])(?:${pattern})`, flags)
const KNOWN = anchored(KNOWN_FORMATS.map((f) => f.pattern).join('|'))
const KNOWN_GLOBAL = new RegExp(KNOWN.source, 'g')

const NAME = '(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token|token)'
/** `password: hunter2hunter2`, `GITHUB_TOKEN=...`, `"apiKey": "..."`. The name may carry a prefix such as `AWS_SECRET_`. */
const ASSIGNMENT = new RegExp(
  `(?:^|[^A-Za-z0-9])([A-Za-z0-9_.-]{0,40}${NAME})["']?\\s*[:=]\\s*["']?([^\\s"',}\\\\]{8,})`,
  'gi',
)
/** A value that only names where the secret lives, not the secret itself. */
const PLACEHOLDER = /^(?:\$|<|\{|\[|%|process\.env|os\.environ|env\(|import\.meta|your[_-]|xxx|\*{3}|\.{3}|redacted)/i

/** Longest run of characters a secret can be made of; `/` is left out so a path is not one token. */
const TOKEN = /[A-Za-z0-9_+=-]{32,}/g
const HEX_ONLY = /^[0-9a-f]+$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function entropy(text: string): number {
  const counts = new Map<string, number>()
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
  let bits = 0
  for (const count of counts.values()) bits -= (count / text.length) * Math.log2(count / text.length)
  return bits
}

/**
 * A long random-looking token with no vendor prefix. Pure hex (commit SHAs, digests), UUIDs and identifiers made of words
 * (camelCase, kebab-case) are left alone: a credential has digits, mixed case and no repeating structure.
 */
function highEntropy(token: string): boolean {
  if (HEX_ONLY.test(token) || UUID.test(token)) return false
  if (!/[0-9]/.test(token) || !/[a-z]/.test(token) || !/[A-Z]/.test(token)) return false
  return entropy(token) >= 4.2
}

function* assignedSecrets(text: string): Generator<{ index: number; name: string; value: string }> {
  for (const match of text.matchAll(ASSIGNMENT)) {
    const value = match[2]!
    if (!PLACEHOLDER.test(value)) yield { index: match.index + match[0].length - value.length, name: match[1]!, value }
  }
}

function* entropyTokens(text: string): Generator<{ index: number; value: string }> {
  for (const match of text.matchAll(TOKEN)) if (highEntropy(match[0])) yield { index: match.index, value: match[0] }
}

/** What kind of credential the text appears to contain, or null. */
export function findSecret(text: string): string | null {
  const known = KNOWN.exec(text)
  if (known) return KNOWN_FORMATS.find((f) => new RegExp(f.pattern).test(known[0]))?.kind ?? 'credential'
  if (assignedSecrets(text).next().value) return 'credential assignment'
  if (entropyTokens(text).next().value) return 'high-entropy token'
  return null
}

export const containsSecret = (text: string): boolean => findSecret(text) !== null

/** The text with each credential replaced by `[redacted]`, for text that is sent to a model. */
export function redactSecrets(text: string): string {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g,
      '[redacted]',
    )
    .replace(KNOWN_GLOBAL, '[redacted]')
    .replace(ASSIGNMENT, (whole, _name: string, value: string) =>
      PLACEHOLDER.test(value) ? whole : `${whole.slice(0, whole.length - value.length)}[redacted]`,
    )
    .replace(TOKEN, (token) => (highEntropy(token) ? '[redacted]' : token))
}

/** One credential found in a draft: where its value is, what it looks like, and a name to save it under. */
export interface CredentialMatch {
  /** Offsets of the value alone: a bearer token without `Bearer`, a URL's password without its user and host. */
  start: number
  end: number
  /** What it looks like, in English for `t()`: `GitHub token`, `Private key`, `Password`, `Secret value`. */
  kind: string
  /** The name it was assigned to (`DATABASE_PASSWORD`), or else its kind. */
  label: string
}

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]*?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|[\s\S]*$)/g
/** Each vendor format on its own, so a match knows its kind; the private key is the whole block instead of its header. */
const KNOWN_EACH = KNOWN_FORMATS.filter((format) => format.kind !== 'Private key').map((format) => ({
  kind: format.kind,
  pattern: anchored(format.pattern, 'g'),
}))
/** What of a vendor match is the secret: the token after `Bearer`, the password between `user:` and `@`. */
function valueSpan(kind: string, match: string): [number, number] {
  if (kind === 'Bearer token') return [match.search(/\s/) + match.slice(match.search(/\s/)).search(/\S/), match.length]
  if (kind === 'Password in a URL') return [match.indexOf(':', match.indexOf('://') + 3) + 1, match.length - 1]
  return [0, match.length]
}

/** Code, a path or a word in a value is what a program or a sentence says, not a secret typed in. */
const CODE_VALUE = /[()[\]{}<>$`]/
const WORDS_VALUE = /^[A-Za-z_-]+(?:\.[A-Za-z_-]+)*$/
const PATH_VALUE = /^(?:~?\/|\.{1,2}\/|[a-z][a-z0-9+.-]*:\/\/)/i
/** A quoted value is a string literal even when it is words (`"correct-horse-battery"`), unless it is an identifier. */
const literalSecret = (value: string, quoted: boolean) =>
  !CODE_VALUE.test(value) &&
  !(quoted ? /^[A-Za-z_]+(?:\.[A-Za-z_]+)+$/ : WORDS_VALUE).test(value) &&
  !PATH_VALUE.test(value) &&
  /[A-Za-z]/.test(value)

/**
 * The credentials a person is about to send, with their positions, so a composer can offer to store each one and put a
 * reference in its place. Only confident matches: vendor formats, private keys, bearer tokens, and literal values given
 * to a secret-named key (`API_KEY=…`, `"password": "…"`). Bare random-looking tokens are left alone, since commit SHAs,
 * hashes, UUIDs and IDs look the same. Secret references already in the text are skipped.
 */
export function findCredentials(text: string): CredentialMatch[] {
  const found: CredentialMatch[] = []
  for (const match of text.matchAll(PRIVATE_KEY_BLOCK))
    found.push({
      start: match.index,
      end: match.index + match[0].trimEnd().length,
      kind: 'Private key',
      label: 'Private key',
    })
  for (const { kind, pattern } of KNOWN_EACH)
    for (const match of text.matchAll(pattern)) {
      const [from, to] = valueSpan(kind, match[0])
      found.push({ start: match.index + from, end: match.index + to, kind, label: kind })
    }
  for (const assigned of assignedSecrets(text)) {
    // A query string or a list of settings goes on after the value: `token=…&page=2`.
    const value = assigned.value.split(/[&;]/)[0]!
    const { index, name } = assigned
    if (value.length < 8 || !literalSecret(value, /["']/.test(text[index - 1] ?? ''))) continue
    const kind = /pass|pwd/i.test(name) ? 'Password' : 'Secret value'
    found.push({ start: index, end: index + value.length, kind, label: name })
  }
  const references = [...text.matchAll(SECRET_REFERENCE)].map((match) => [match.index, match.index + match[0].length])
  // The earliest, then the longest, wins where two overlap: a JWT given as a bearer token is one credential.
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const kept: CredentialMatch[] = []
  for (const match of found) {
    if (kept.some((other) => match.start < other.end && other.start < match.end)) continue
    if (references.some(([start, end]) => match.start < end! && start! < match.end)) continue
    kept.push(match)
  }
  return kept
}

/** A saved secret as the message names it: where the agent reads it, and the variable it was kept as for new threads. */
export interface SecretReference {
  label: string
  file: string
  savedAs?: string
}

const REFERENCE_NOTE = 'read it inside the command that needs it, never print it'
/** A reference in a draft or sent message; its parts are the label, the file and the variable. */
export const SECRET_REFERENCE = new RegExp(
  `\\[secret "([^"\\n[\\]]{1,100})" in \`([^\`\\n]{1,1000})\`(?:, also ([A-Za-z_][A-Za-z0-9_]{0,127}) in new threads)?: ${REFERENCE_NOTE}\\]`,
  'g',
)

/** The text a message carries instead of a secret: the agent learns where the value is, never the value. */
export function secretReference({ label, file, savedAs }: SecretReference): string {
  const name =
    label
      .replace(/["[\]\s]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Secret'
  return `[secret "${name}" in \`${file}\`${savedAs ? `, also ${savedAs} in new threads` : ''}: ${REFERENCE_NOTE}]`
}

/** The draft with each credential replaced by the reference to where it was saved. */
export function replaceCredentials(text: string, saved: { match: CredentialMatch; reference: string }[]): string {
  let next = text
  for (const { match, reference } of [...saved].sort((a, b) => b.match.start - a.match.start))
    next = next.slice(0, match.start) + reference + next.slice(match.end)
  return next
}
