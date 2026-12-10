import { findSecret } from './secrets'

/**
 * Which values are worth redacting as secrets wherever they appear: credential-shaped values, and random-looking values
 * under a credential's name. Pure and deterministic; the server keeps the known values. See docs/security-model.md.
 */

// ——— Variables ———

/** Names that hold a credential by convention: `GITHUB_TOKEN`, `STRIPE_SECRET_KEY`, `PGPASSWORD`, `AWS_*`, `DATABASE_URL`. */
const SECRET_NAME =
  /(?:^|_)(?:TOKEN|TOKENS|SECRET|SECRETS|PASSWORD|PASSWD|PASSPHRASE|PWD|CREDENTIAL|CREDENTIALS|APIKEY|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH|PAT|COOKIE|SESSION_KEY|SIGNING_KEY|ENCRYPTION_KEY|MASTER_KEY|CLIENT_SECRET|WEBHOOK_SECRET|DSN)(?:_|$)|_KEY$|^AWS_|^PGPASSWORD$|(?:^|_)(?:DATABASE|DB|REDIS|MONGO|MONGODB|POSTGRES|MYSQL|AMQP|RABBITMQ)_(?:URL|URI)$|^(?:DATABASE|REDIS|MONGO|MONGODB)_?URL$/
/** Names that match the pattern but carry no secret, and that toolchains need. */
const NOT_SECRET = new Set([
  'PWD',
  'OLDPWD',
  'AWS_REGION',
  'AWS_DEFAULT_REGION',
  'SSH_AUTH_SOCK',
  'GPG_TTY',
  'TOKENIZERS_PARALLELISM',
  'KEYTIMEOUT',
])

/** Whether an environment variable's name says it holds a credential. */
export function secretEnvironmentName(name: string): boolean {
  const upper = name.toUpperCase()
  return !NOT_SECRET.has(upper) && SECRET_NAME.test(upper)
}

/** Whether a value is a credential by its own shape (`ghp_…`, `sk-…`, `AKIA…`, a private key), whatever its name. */
function secretEnvironmentValue(value: string): boolean {
  const kind = findSecret(value)
  return kind !== null && kind !== 'credential assignment' && kind !== 'high-entropy token'
}

/**
 * Whether a variable's value is worth redacting wherever it appears: a credential by its shape, or a random-looking
 * value under a credential's name. Words, paths and plain addresses (`AWS_PROFILE=production`) are left alone, so
 * redaction never blanks ordinary output.
 */
export function redactableValue(name: string, value: string): boolean {
  if (secretEnvironmentValue(value)) return true
  if (!secretEnvironmentName(name) || value.length < MIN_REDACTED_VALUE) return false
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i.test(value)
  return !/^(?:[A-Za-z]+(?:[-_. ][A-Za-z]+)*|[~./][^\s]*|\d+)$/.test(value)
}

// ——— Known values ———

/** Shorter values are too likely to occur by chance (`true`, a port number) to redact. */
export const MIN_REDACTED_VALUE = 8

/** The text with every occurrence of the given secret values replaced by `[redacted]`, longest first. */
export function redactValues(text: string, values: Iterable<string>): string {
  let out = text
  const sorted = [...new Set(values)]
    .filter((value) => value.length >= MIN_REDACTED_VALUE)
    .sort((a, b) => b.length - a.length)
  for (const value of sorted) if (out.includes(value)) out = out.split(value).join('[redacted]')
  return out
}
